import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { prisma } from "../db";
import { readPlan, writePlan } from "./repository";
import { listPublications, publicationOptions, PublicationError, savePublication } from "./publication-repository";

test("Tareas, ficha y calendario comparten las publicaciones con permisos y estados independientes", {
  skip: process.env.TEST_LOCAL_PUBLICATIONS !== "1" || Boolean(process.env.DB_HOST) ||
    !/^mysql:\/\/[^@]+@127\.0\.0\.1:\d+\/agenda_local$/.test(process.env.DATABASE_URL ?? ""),
}, async () => {
  if (!prisma) throw new Error("Falta la conexión local de prueba");
  const db = prisma;
  const id = randomUUID();
  const clientKey = "person:" + id;
  const admin = { id, role: "ADMIN" as const };
  const owner = { id: id+"-a", role: "EXECUTIVE" as const };
  const other = { id: id+"-b", role: "EXECUTIVE" as const };
  const users = [admin,owner,other];
  const area = await db.trackingArea.findFirstOrThrow();
  try {
    await db.client.create({ data: { id, companyName: "", contactFirstName: "Test", contactLastName: "Local" } });
    await db.user.createMany({ data: users.map(u => ({ ...u, firstName: "Test", email: u.id+"@example.test" })) });
    const { projectId } = await writePlan(db, clientKey, admin, { kind: "project", name: "Campaña de prueba" });
    const second = await writePlan(db, clientKey, admin, { kind: "project", name: "Otra campaña" });
    await writePlan(db, clientKey, admin, { kind: "create", projectId, months: 1, rows: [
      { areaId: area.id, title: "Reel", hours: "1", due: "2026-12-29", owners: [owner.id] },
    ] });
    const [task] = (await readPlan(db,clientKey,owner)).tasks;
    const create = { kind: "create", requestId: randomUUID(), clientKey, projectId, taskId: task.id,
      title: task.title, ownerId: owner.id, date: task.due, time: "10:15", format: "Reel", networks: ["Instagram","Facebook"],
      status: "PENDING", until: "2026-12-31", weekdays: [2,4], publicUrl: "", materialUrl: "" };
    assert.equal((await publicationOptions(db,other,clientKey)).projects.length,0);
    await assert.rejects(savePublication(db, other, { ...create, ownerId: other.id }), PublicationError);
    await assert.rejects(savePublication(db, owner, { ...create, ownerId: other.id }), PublicationError);
    await assert.rejects(savePublication(db, admin, { ...create, projectId: second.projectId }), PublicationError);
    await assert.rejects(savePublication(db, admin, { ...create, publicUrl: "javascript:alert(1)" }), PublicationError);
    assert.equal((await savePublication(db, owner, create)).count,4);
    assert.equal((await savePublication(db, owner, create)).count,0);
    const list = () => listPublications(db,admin,"2026-12-01","2027-01-01",clientKey);
    const rows = await list();
    assert.equal(rows.length,4);
    assert.deepEqual((await listPublications(db,owner,"2026-12-28","2027-01-04","")), rows);
    assert.equal((await listPublications(db,other,"2026-12-28","2027-01-04","")).length,0);
    assert.ok(rows.every(r => r.taskId === task.id && r.time === "10:15" && r.campaign === "Campaña de prueba"));
    const change = { kind: "status", id: rows[0].id, version: rows[0].version, status: "CREATED" };
    await assert.rejects(savePublication(db,other,change), PublicationError);
    await savePublication(db,owner,change);
    await assert.rejects(savePublication(db,admin,change), PublicationError);
    assert.deepEqual((await list()).map(r => r.status), ["CREATED","PENDING","PENDING","PENDING"]);
    await savePublication(db,admin,{ ...create, kind:"edit", id:change.id, version:1, network:"Facebook",
      status:"PUBLISHED", date:"2026-12-30", time:"23:59" });
    assert.deepEqual((await list()).map(r => r.time), ["10:15","23:59","10:15","10:15"]);
    await savePublication(db,admin,{kind:"delete",id:change.id,version:2});
    assert.equal((await list()).length,3);
    assert.equal((await readPlan(db,clientKey,owner)).tasks[0].status,task.status);
    assert.equal(await db.clientAction.count({ where: {clientKey,source:"Publicaciones"} }),7);
  } finally {
    await db.socialPublication.deleteMany({ where: { project: {clientKey} } });
    await db.clientAction.deleteMany({ where: {clientKey} });
    await db.trackingTask.deleteMany({ where: { project: {clientKey} } });
    await db.trackingProject.deleteMany({ where: {clientKey} });
    await db.client.deleteMany({ where: {id} });
    await db.user.deleteMany({ where: {id: {in: users.map(u => u.id)}} });
    await db.$disconnect();
  }
});
