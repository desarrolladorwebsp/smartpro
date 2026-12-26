import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { prisma } from "../db";
import { readPlan, readTaskEntries, writePlan } from "./repository";
import { projectForSale } from "./sale";

test("Plan aislado por cliente, permisos, horas, entregas y repetición", {
  skip: process.env.TEST_LOCAL_PLAN !== "1" || !/^mysql:\/\/[^@]+@127\.0\.0\.1:/.test(process.env.DATABASE_URL ?? "") || Boolean(process.env.DB_HOST),
}, async () => {
  if (!prisma) throw new Error("Falta la conexión local de prueba");
  const db = prisma;
  const uid = randomUUID();
  const key = "person:" + uid;
  const admin = { role: "ADMIN" as const, id: uid };
  const exec = { role: "EXECUTIVE" as const, id: uid + "2" };
  const outsider = { role: "EXECUTIVE" as const, id: uid + "3" };
  const area = await db.trackingArea.findFirstOrThrow();
  try {
    await db.client.create({ data: { id: uid, companyName: "", contactFirstName: "Test", contactLastName: "Local" } });
    await db.user.createMany({ data: [admin,exec,outsider].map(u => ({ ...u, firstName: "Test", email: u.id+"@example.test" })) });
    const number = "T-" + uid;
    const sale = await db.sale.create({ data: {
      clientId: uid, number, createdByEmail: uid+"@example.test", subtotal: 1, tax: 0, total: 1, trackingProject: projectForSale(number, uid),
    } });
    assert.equal(await db.trackingProject.count({ where: { saleId: sale.id, clientKey: key } }), 1);
    const project = { kind: "project", name: "Trabajo de prueba" };
    await assert.rejects(writePlan(db, key, exec, project));
    const { projectId } = await writePlan(db, key, admin, project);
    const row = { title: "Video", due: "2027-01-31", hours: "5", areaId: area.id, owners: [admin.id, exec.id] };
    const create = { kind: "create", projectId, rows: [row, { ...row, title: "Pieza", owners: [admin.id] }], months: 3 };
    await assert.rejects(writePlan(db, key, exec, create));
    await writePlan(db, key, admin, create);
    assert.equal((await readPlan(db, key, admin)).tasks.length, 6);
    assert.equal((await readPlan(db, key, outsider)).projects.length, 0);
    const own = await readPlan(db, key, exec);
    assert.equal(own.tasks.length, 3);
    assert.equal(own.tasks[0].owners.length, 2);
    const id = own.tasks[0].id;
    const log = { kind: "log", id, version: 0, hours: "3,5", date: "2025-01-01", description: "Avance" };
    await assert.rejects(writePlan(db, key, outsider, log));
    await assert.rejects(writePlan(db, key, exec, { kind: "edit", id, version: 0, projectId, row }));
    await writePlan(db, key, exec, log);
    await assert.rejects(writePlan(db, key, exec, log));
    await writePlan(db, key, admin, { ...log, version: 1 });
    const current = (await readPlan(db, key, exec)).tasks.find(t => t.id === id)!;
    assert.equal(current.loggedMinutes, 420);
    assert.equal(current.entryCount, 2);
    assert.equal((await readTaskEntries(db,key,exec,id))?.length, 2);
    assert.equal(await readTaskEntries(db,key,outsider,id), null);
    assert.equal(await readTaskEntries(db,"person:otra",admin,id), null);
    const finish = { kind: "state", id, version: 2, status: "DONE", deliveryUrl: "https://example.test/entrega" };
    await assert.rejects(writePlan(db, key, exec, { ...finish, deliveryUrl: "javascript:alert(1)" }));
    await writePlan(db, key, exec, finish);
    const result = await readPlan(db, key, exec);
    assert.ok(result.tasks.find(t => t.id === id)?.delivered);
    assert.equal(result.projects[0].totals[0].count, 2);
    await writePlan(db, key, admin, { kind: "edit", id, version: 3, projectId, row: { ...row, owners: [admin.id] } });
    assert.equal((await readPlan(db, key, exec)).tasks.length, 2);
  } finally {
    await db.clientAction.deleteMany({where:{clientKey:key}});
    await db.trackingTask.deleteMany({ where: { project: { clientKey: key } } });
    await db.trackingProject.deleteMany({ where: { clientKey: key } });
    await db.client.deleteMany({ where: { id: uid } });
    await db.user.deleteMany({ where: { id: { in: [admin.id,exec.id,outsider.id] } } });
    await db.$disconnect();
  }
});
