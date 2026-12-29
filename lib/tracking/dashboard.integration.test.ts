import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { prisma } from "../db";
import { readDashboardTasks } from "./dashboard";
import { readPlan, writePlan } from "./repository";

test("Resumen usa el plan de Clientes, limita responsables y deduplica tareas compartidas", {
  skip: process.env.TEST_LOCAL_PLAN !== "1" || !/^mysql:\/\/[^@]+@127\.0\.0\.1:\d+\/\w+_test$/.test(process.env.DATABASE_URL ?? "") || Boolean(process.env.DB_HOST),
}, async () => {
  if (!prisma) throw new Error("Sin base de prueba");
  const db = prisma;
  const id = randomUUID(), key = "person:" + id;
  const admin = { role: "ADMIN" as const, id };
  const member = { role: "EXECUTIVE" as const, id: id + "m" };
  const peer = { role: "EXECUTIVE" as const, id: id + "p" };
  const users = [admin, member, peer];
  const areaId = (await db.trackingArea.findFirstOrThrow()).id;
  // Santiago is still on the previous calendar day.
  const now = new Date("2027-01-01T01:00:00Z");
  const read = (actor: typeof member | typeof admin) => readDashboardTasks(db, actor, now);
  const base = (await read(admin)).counts;
  try {
    await db.client.create({ data: { id, companyName: "", contactFirstName: "Demo", contactLastName: "Prueba" } });
    await db.user.createMany({ data: users.map(u => ({ ...u, firstName: "Demo", email: u.id + "@example.invalid" })) });
    const { projectId } = await writePlan(db, key, admin, { kind: "project", name: "Demo" });
    assert.ok(projectId);
    const row = { areaId, hours: "2", owners: [member.id] };
    await writePlan(db, key, admin, { kind: "create", projectId, months: 1, rows: [
      { ...row, title: "Compartida", due: "2026-12-30", owners: [member.id, peer.id] },
      { ...row, title: "Individual", due: "2026-12-31" },
      { ...row, title: "Futura", due: "2027-01-08" },
      { ...row, title: "Próxima", due: "2027-01-07" },
    ] });
    for (const status of ["REVIEW", "CANCELLED", "DONE"] as const) {
      await db.trackingTask.create({ data: { projectId, areaId, estimatedMinutes: 30, status, dueDate: now } });
    }
    const overview = await read(admin);
    assert.deepEqual(overview.counts, { open: base.open + 5, today: base.today + 1, late: base.late + 1, unassigned: base.unassigned + 1 });
    const mine = await read(member);
    assert.equal(mine.groups.length, 1);
    assert.deepEqual(mine.groups[0].tasks.map(t => t.priority), ["late", "today", "soon", "later"]);
    assert.ok(!JSON.stringify(mine).includes(peer.id));
    assert.equal((await read(peer)).counts.open, 1);
    const task = mine.groups[0].tasks[1];
    const note = { kind: "note", id: task.id, version: 0, description: "Validar contenido" };
    await assert.rejects(writePlan(db, key, peer, note));
    await writePlan(db, key, member, note);
    await assert.rejects(writePlan(db, key, member, note));
    assert.equal(await db.clientAction.count({ where: { clientKey: key, source: "Manual", taskId: task.id } }), 1);
    const after = (await readPlan(db, key, member)).tasks.find(t => t.id === task.id)!;
    assert.equal(after.loggedMinutes, 0);
    assert.equal(after.status, "PENDING");
    await writePlan(db, key, member, { kind: "state", id: task.id, version: after.version, status: "DONE", deliveryUrl: "" });
    assert.equal((await read(member)).counts.open, 3);
    await db.client.update({ where: { id }, data: { deletedAt: new Date() } });
    assert.deepEqual((await read(admin)).counts, base);
  } finally {
    await db.clientAction.deleteMany({ where: { clientKey: key } });
    await db.trackingTask.deleteMany({ where: { project: { clientKey: key } } });
    await db.trackingProject.deleteMany({ where: { clientKey: key } });
    await db.client.deleteMany({ where: { id } });
    await db.user.deleteMany({ where: { id: { in: users.map(u => u.id) } } });
    await db.$disconnect();
  }
});
