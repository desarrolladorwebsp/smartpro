import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { prisma } from "../db";
import { readMaterials, readMaterialFile, writeMaterial, MaterialError } from "./material-repository";

test("Material por cliente, proyecto y tarea, control de acceso, reemplazo y archivo", {
  skip: process.env.TEST_LOCAL_PLAN !== "1" || !/^mysql:\/\/[^@]+@127\.0\.0\.1:/.test(process.env.DATABASE_URL ?? "") || Boolean(process.env.DB_HOST),
}, async () => {
  if (!prisma) throw new Error("Falta la base local");
  const db = prisma;
  const id = randomUUID();
  const key = "person:" + id;
  const admin = { id, role: "ADMIN" as const };
  const author = { id: id + "1", role: "EXECUTIVE" as const };
  const peer = { id: id + "2", role: "EXECUTIVE" as const };
  const other = { id: id + "3", role: "EXECUTIVE" as const };
  const staff = [admin, author, peer, other];
  const area = await db.trackingArea.findFirstOrThrow();
  const url = "https://example.test/archivo";
  const categoryId = id + "cat";
  try {
    await db.client.create({ data: { id, companyName: "", contactFirstName: "Test", contactLastName: "Local" } });
    await db.user.createMany({ data: staff.map(u => ({ ...u, firstName: "Test", email: u.id + "@example.test" })) });
    await db.materialCategory.create({ data: { id: categoryId, name: id } });
    const project = async (members: typeof staff) => db.trackingProject.create({ data: { clientKey: key, name: randomUUID(),
      tasks: { create: { areaId: area.id, dueDate: new Date(), estimatedMinutes: 60,
        assignments: { create: members.map(u => ({ userId: u.id })) } } } }, include: { tasks: true } });
    const a = await project([author, peer]);
    const b = await project([other]);
    const write = (cmd: object, file?: File) => writeMaterial(db, key, author, cmd, file);
    const create = { kind: "create", title: "Guion", projectId: "", taskId: "", areaId: area.id, categoryId, url };
    await assert.rejects(write({ ...create, url: "javascript:alert(1)" }), MaterialError);
    await assert.rejects(write({ ...create, projectId: b.id }), MaterialError);
    await assert.rejects(write({ ...create, projectId: a.id, taskId: b.tasks[0].id }), MaterialError);
    await assert.rejects(write({ kind: "category", id: categoryId, name: "Acceso", active: false }), MaterialError);
    await assert.rejects(write({ ...create, url: "" }, new File(["Texto"], "x.pdf", { type: "application/pdf" })), MaterialError);
    await assert.rejects(write({ ...create, url: "" }, new File([new Uint8Array(4194305)], "x.png", { type: "image/png" })), MaterialError);
    await write(create);
    await write({ ...create, projectId: a.id });
    const attachment = { ...create, url: "", projectId: a.id, taskId: a.tasks[0].id };
    await write(attachment, new File(["%PDF-1.4\n%%EOF"], "A.pdf", { type: "application/pdf" }));
    const library = await readMaterials(db, key, peer);
    assert.equal(library.items.length, 3);
    assert.equal(library.items.some(m => m.editable), false);
    const item = library.items.find(m => m.taskId)!;
    assert.equal((await readMaterials(db, key, other)).items.length, 1);
    assert.equal((await readMaterialFile(db, key, peer, item.id))?.fileName, "A.pdf");
    assert.equal(await readMaterialFile(db, key, other, item.id), null);
    assert.equal((await readMaterials(db, key, admin)).items.every(m => m.editable), true);
    const version = { kind: "version", id: item.id, revision: 0, url };
    await assert.rejects(writeMaterial(db, key, peer, version), MaterialError);
    await write(version);
    await assert.rejects(write(version), MaterialError);
    const updated = await db.workMaterial.findUniqueOrThrow({ where: { id: item.id } });
    assert.equal(updated.version, 2);
    assert.equal(updated.bytes, null);
    assert.equal(updated.url, url);
    const archive = { kind: "archive", id: item.id, revision: 1, archived: true };
    await writeMaterial(db, key, admin, archive);
    await assert.rejects(write({ ...version, revision: 2 }), MaterialError);
    await write({ ...archive, archived: false, revision: 2 });
    await write({ ...attachment, kind: "edit", id: item.id, revision: 3, url, title: "Final" });
    const folder = { kind: "folder", url, projectId: a.id };
    await assert.rejects(write(folder), MaterialError);
    await writeMaterial(db, key, admin, folder);
    await writeMaterial(db, key, admin, { ...folder, projectId: "" });
    const refreshed = await readMaterials(db, key, peer);
    assert.equal(refreshed.folder, url);
    assert.equal(refreshed.projects[0].folderUrl, url);
    assert.equal(refreshed.items.find(m => m.id === item.id)?.title, "Final");
    await db.trackingAssignment.deleteMany({ where: { userId: peer.id } });
    await assert.rejects(readMaterials(db, key, peer), MaterialError);
  } finally {
    await db.clientAction.deleteMany({where:{clientKey:key}});
    await db.workMaterial.deleteMany({ where: { clientKey: key } });
    await db.materialClientFolder.deleteMany({ where: { clientKey: key } });
    await db.materialCategory.deleteMany({ where: { id: categoryId } });
    await db.trackingTask.deleteMany({ where: { project: { clientKey: key } } });
    await db.trackingProject.deleteMany({ where: { clientKey: key } });
    await db.client.deleteMany({ where: { id } });
    await db.user.deleteMany({ where: { id: { in: staff.map(u => u.id) } } });
    await db.$disconnect();
  }
});
