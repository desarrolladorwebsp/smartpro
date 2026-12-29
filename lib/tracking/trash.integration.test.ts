import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { prisma } from "../db";
import { readDashboardTasks, readDashboardTrash } from "./dashboard";
import { chileDate } from "./plan";
import { publicationOptions, savePublication } from "./publication-repository";
import { readPlan, readTaskEntries, writePlan } from "./repository";
import { readWorkload } from "./workload-repository";

test("Papelera reversible por cliente, conserva horas, historial, entrega y publicaciones", {
  skip: process.env.TEST_LOCAL_PLAN !== "1" || !/^mysql:\/\/[^@]+@127\.0\.0\.1:\d+\/\w+_test$/.test(process.env.DATABASE_URL ?? "") || Boolean(process.env.DB_HOST),
}, async () => {
  if (!prisma) throw new Error("Sin base de prueba");
  const db = prisma, id = randomUUID(), key = "person:" + id;
  const admin = { role: "ADMIN" as const, id, email: id + "@example.test" };
  const member = { role: "EXECUTIVE" as const, id: id + "m", email: id + "m@example.test" };
  const areaId = (await db.trackingArea.findFirstOrThrow()).id;
  const date = chileDate(new Date());
  const row = { title: "Pieza", areaId, hours: "3", due: date, owners: [member.id, admin.id] };
  try {
    await db.client.createMany({ data: [id, id+"2"].map(id => ({ id, companyName: "", contactFirstName: "Test", contactLastName: "Local" })) });
    await db.user.createMany({ data: [admin, member].map(u => ({ ...u, firstName: "Demo" })) });
    const { projectId } = await writePlan(db, key, admin, { kind: "project", name: "Proyecto" });
    assert.ok(projectId);
    await writePlan(db, key, admin, { kind: "create", projectId, rows: [row], months: 1 });
    const taskId = (await readPlan(db,key,member)).tasks[0].id;
    const write = (kind:string, version:number, extra = {}, actor: typeof admin | typeof member = admin) =>
      writePlan(db, key, actor, { id: taskId, kind, version, ...extra });
    const log = { date, hours: "0,5", description: "Boceto" };
    await write("log", 0, log, member);
    const publication = { kind: "create", requestId: randomUUID(), clientKey: key, projectId, taskId,
      title: row.title, ownerId: member.id, date, time: "10:15", format: "Reel", networks: ["Instagram"],
      status: "PENDING", until: "", weekdays: [], publicUrl: "", materialUrl: "" };
    await savePublication(db, admin, publication);
    const entries = await readTaskEntries(db,key,member,taskId);
    const before = (await readPlan(db,key,admin)).tasks[0];
    const counts = (await readDashboardTasks(db,admin)).counts;
    await assert.rejects(write("trash",1,{},member), /administración/);
    await assert.rejects(writePlan(db,key+"2",admin,{kind:"trash",id:taskId,version:1}));
    await write("trash",1);
    await assert.rejects(write("trash",1));
    await assert.rejects(write("trash",2));
    await assert.rejects(write("restore",2,{},member), /administración/);
    await assert.rejects(write("edit",2,{projectId,row}));
    await assert.rejects(write("state",2,{status:"DONE",deliveryUrl:""}));
    await assert.rejects(write("log",2,log));
    await assert.rejects(write("note",2,{description:"Nota"}));
    const plan = await readPlan(db,key,admin);
    assert.equal(plan.tasks.length,0);
    assert.equal(plan.trash[0].id,taskId);
    assert.equal((await readPlan(db,key,member)).trash.length,0);
    assert.equal((await readDashboardTasks(db,admin)).counts.open,counts.open-1);
    assert.equal((await readDashboardTasks(db,member)).counts.open,0);
    assert.equal((await readDashboardTrash(db,admin)).filter(t=>t.id===taskId).length,1);
    assert.deepEqual(await readDashboardTrash(db,member),[]);
    assert.equal(await readTaskEntries(db,key,member,taskId),null);
    assert.deepEqual(await readTaskEntries(db,key,admin,taskId),entries);
    const load = await readWorkload(db,key,admin,{date,period:"Mes",projectId,areaId});
    assert.equal(load.rows.flatMap(r=>r.days).reduce((n,d)=>n+d.own,0),30);
    assert.equal((await publicationOptions(db,admin,key)).projects[0].tasks.length,0);
    await assert.rejects(savePublication(db,admin,{...publication,requestId:randomUUID()}));
    assert.equal(await db.socialPublication.count({where:{taskId}}),1);
    await write("restore",2);
    await assert.rejects(write("restore",2));
    await assert.rejects(write("restore",3));
    assert.deepEqual((await readDashboardTasks(db,admin)).counts,counts);
    assert.deepEqual((await readPlan(db,key,admin)).tasks[0],{...before,version:3});
    assert.deepEqual(await readTaskEntries(db,key,member,taskId),entries);
    await write("state",3,{status:"DONE",deliveryUrl:"https://example.invalid/entrega"});
    const done=await db.trackingTask.findUniqueOrThrow({where:{id:taskId}});
    await write("trash",4);
    await write("restore",5);
    assert.deepEqual(await db.trackingTask.findUnique({where:{id:taskId}}),{...done,version:6});
    assert.equal((await readDashboardTasks(db,member)).counts.open,0);
    const history=await db.clientAction.findMany({where:{taskId,source:"Tareas"}});
    assert.equal(history.filter(a=>a.summary.includes("papelera")).length,2);
    assert.equal(history.filter(a=>a.summary.includes("Restauró")).length,2);
    assert.ok(history.some(a=>a.summary.includes("Creó la tarea")));
  } finally {
    await db.clientAction.deleteMany({where:{clientKey:key}});
    await db.socialPublication.deleteMany({where:{project:{clientKey:key}}});
    await db.trackingTask.deleteMany({where:{project:{clientKey:key}}});
    await db.trackingProject.deleteMany({where:{clientKey:key}});
    await db.client.deleteMany({where:{id:{in:[id,id+"2"]}}});
    await db.user.deleteMany({where:{id:{in:[admin.id,member.id]}}});
    await db.$disconnect();
  }
});
