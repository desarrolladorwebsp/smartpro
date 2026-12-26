import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { prisma } from "../db";
import { listWorkActivityEvents } from "../work-activities/repository";
import { readPlan } from "./repository";
import { readBriefs, readBriefFile, saveBrief, BriefError } from "./briefing-repository";

test("Briefings y calendario comparten reuniones, permisos y tareas sin duplicar Zoom", {
  skip: process.env.TEST_LOCAL_PLAN !== "1" || !/^mysql:\/\/[^@]+@127\.0\.0\.1:/.test(process.env.DATABASE_URL ?? "") || Boolean(process.env.DB_HOST),
}, async () => {
  if (!prisma) throw new Error("Sin base local");
  const db = prisma;
  const id = randomUUID();
  const key = "person:" + id;
  const user = (suffix: string, role: "ADMIN" | "EXECUTIVE") => ({ id: id + suffix, email: id + suffix + "@example.test", role });
  const admin = user("a","ADMIN"), author = user("b","EXECUTIVE"), peer = user("c","EXECUTIVE"), outsider = user("d","EXECUTIVE");
  const users = [admin,author,peer,outsider];
  const areaId = (await db.trackingArea.findFirstOrThrow()).id;
  const from = new Date("2030-01-10"), to = new Date("2030-01-12");
  const events = async (actor = admin) => (await listWorkActivityEvents(from,to,actor)).filter(e => e.clientKey === key);
  try {
    await db.client.create({ data: { id, companyName: "", contactFirstName: "Test", contactLastName: "Local" } });
    await db.user.createMany({ data: users.map(u => ({ ...u, firstName: "Test" })) });
    const { id: projectId, tasks } = await db.trackingProject.create({ data: { clientKey: key, name: "Sitio",
      tasks: { create: { areaId, estimatedMinutes: 60, dueDate: from, assignments: { create: [author,peer].map(u => ({ userId: u.id })) } } } }, include: { tasks: true } });
    const meeting = await db.calendarZoomMeeting.create({ data: {
      ownerEmail: admin.email, host: id, clientKey: key, date: from, time: "14:00", duration: 30, title: "Zoom de prueba",
      joinUrl: "https://example.test/local", slotReservation: null,
    } });
    const commitment = { id: randomUUID(), action: "Actualizar", owner: "Test", due: "2030-01-11", done: false, taskId: "" };
    const input = {
      id: randomUUID(), revision: -1, staffIds: [author.id], title: "Reunión", projectId, areaId, date: "2030-01-10",
      time: "10:00", duration: 30, status: "scheduled", modality: "Presencial", zoomVersion: "", meetingId: "",
      minutes: { objective: "", summary: "", agreements: "", requirements: "", pending: "", contacts: [id], guests: "Test",
        recording: "https://example.test/recording", commitments: [commitment] },
      materialIds: [], taskIds: [tasks[0].id], confirmTasks: false, newTasks: [] as object[],
    };
    const task = { projectId, title: "Actualizar", areaId, hours: "1,5", due: commitment.due, owners: [author.id], commitmentId: commitment.id };
    await assert.rejects(saveBrief(db,key,author,{ ...input, newTasks:[task], confirmTasks:true }), BriefError);
    await assert.rejects(saveBrief(db,key,admin,{ ...input, taskIds:["inexistente"] }), BriefError);
    await saveBrief(db,key,author,input,[new File(["%PDF-1.4\n%%EOF"],"minuta.pdf",{type:"application/pdf"})]);
    const library = await readBriefs(db,key,peer);
    assert.equal(library.zoom.length,0);
    const b = library.briefs[0];
    assert.equal(b.editable,false);
    assert.equal((await readBriefFile(db,key,peer,b.files[0].id))?.fileName,"minuta.pdf");
    await assert.rejects(readBriefs(db,key,outsider));
    await assert.rejects(readBriefFile(db,key,outsider,b.files[0].id));
    await assert.rejects(saveBrief(db,key,peer,{ ...input,revision:0 }),BriefError);
    assert.equal((await events(peer)).length,1);
    assert.equal((await events(outsider)).length,0);
    const edit = { ...input,revision:0,time:"12:00",status:"rescheduled",newTasks:[task] };
    await assert.rejects(saveBrief(db,key,admin,edit),BriefError);
    await saveBrief(db,key,admin,{ ...edit, confirmTasks:true });
    await assert.rejects(saveBrief(db,key,admin,{ ...edit, confirmTasks:true }),BriefError);
    const updated = (await readBriefs(db,key,admin)).briefs[0];
    assert.equal(updated.taskIds.length,2);
    assert.equal((await events()).find(e => e.id===b.id)?.start,"2030-01-10T12:00");
    const plan = await readPlan(db,key,admin);
    assert.equal(plan.tasks.find(t=>t.id===updated.minutes.commitments[0].taskId)?.estimatedMinutes,90);
    const zoom = { ...input,id:randomUUID(),meetingId:meeting.id,zoomVersion:"initial",newTasks:[{ ...task, commitmentId:"" }],confirmTasks:true };
    await saveBrief(db,key,admin,zoom);
    await assert.rejects(saveBrief(db,key,admin,{ ...zoom,id:randomUUID() }),BriefError);
    assert.equal((await events()).length,2);
    const shared = (await events(peer)).find(e => e.id === meeting.id);
    assert.ok(shared && shared.briefing?.href.includes(zoom.id));
    assert.equal(shared.meeting,undefined);
    assert.equal(shared.version,undefined);
    assert.equal((await events(outsider)).length,0);
    await assert.rejects(saveBrief(db,key,author,{ ...updated, taskIds:[tasks[0].id], newTasks:[], confirmTasks:false }),BriefError);
    assert.equal((await readPlan(db,key,admin)).tasks.length,3);
    await db.calendarZoomMeeting.update({ where:{ id:meeting.id },data:{ time:"15:00",status:"completed" } });
    const refreshed = await readBriefs(db,key,admin);
    assert.equal(refreshed.zoom.length,0);
    assert.equal(refreshed.briefs[0].time,"15:00");
    assert.equal(refreshed.briefs[0].status,"completed");
  } finally {
    await db.clientAction.deleteMany({where:{clientKey:key}});
    await db.briefing.deleteMany({ where:{clientKey:key} });
    await db.calendarZoomMeeting.deleteMany({ where:{clientKey:key} });
    await db.trackingTask.deleteMany({ where:{project:{clientKey:key}} });
    await db.trackingProject.deleteMany({ where:{clientKey:key} });
    await db.client.deleteMany({ where:{id} });
    await db.user.deleteMany({ where:{id:{in:users.map(u=>u.id)}} });
    await db.$disconnect();
  }
});
