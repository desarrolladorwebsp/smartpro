import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "../db";
import { createAccountNote, editAccountNote } from "../clients/repository";
import { commercialFilters, commercialPage } from "../clients/commercial-page";
import { readHistory } from "./history-repository";
import { projectForSale } from "./sale";

test("Ficha comercial: versiones, paginación, saldos y acceso al proyecto de la venta", {
  skip: process.env.TEST_LOCAL_PLAN !== "1" || !/^mysql:\/\/[^@]+@127\.0\.0\.1:/.test(process.env.DATABASE_URL ?? "") || Boolean(process.env.DB_HOST || process.env.DB_CONNECTION_URL),
}, async () => {
  if (!prisma) throw new Error("Sin base local");
  const db = prisma, id = randomUUID(), key = "business:" + id;
  const admin = { id, role: "ADMIN" as const }, peer = { id: id + "p", role: "EXECUTIVE" as const };
  const email = id + "@example.test";
  const input = commercialFilters.parse({ section: "ventas" });
  try {
    await db.business.create({ data: { id, name: "Prueba local" } });
    await db.client.create({ data: { id, businessId: id, companyName: "", contactFirstName: "José", contactLastName: "Ríos" } });
    await db.user.create({ data: { ...peer, email, firstName: "Prueba" } });
    const note = await createAccountNote(id, { title: "Título", content: "Uno" }, email);
    assert.equal(await editAccountNote(id, note.id, { content: "Otro" }, "other@example.test"), false);
    for (const content of ["Dos", "Dos", "Tres"]) {
      assert.ok(await editAccountNote(id, note.id, { title: "Título", content }, email));
    }
    const legacy = await db.clientNote.create({ data: { accountId: id, executiveEmail: email, content: "Original" } });
    assert.ok(await editAccountNote(id, legacy.id, { content: "Actual" }, email));
    const sale = await db.sale.create({ data: {
      clientId: id, businessId: id, number: id, subtotal: 100, tax: 19, total: 119, createdByEmail: email,
      trackingProject: projectForSale(id,id,id),
      payments: { create: { amount: 50, method: "transfer", createdByEmail: email } },
    }, include: { trackingProject: true } });
    const projectId = sale.trackingProject!.id;
    const first = await commercialPage(db,id,admin,{ ...input, query: "jose rios", status: "PARTIAL" });
    assert.equal(first.total,1);
    assert.equal(first.cards.PARTIAL,119);
    assert.equal(first.records[0].balance,69);
    assert.equal(first.records[0].projectId,projectId);
    assert.equal((await commercialPage(db,id,peer,input)).records[0].projectId,undefined);
    await db.trackingTask.create({ data: {
      projectId, areaId: (await db.trackingArea.findFirstOrThrow()).id, dueDate: new Date(), estimatedMinutes: 90,
      assignments: { create: { userId: peer.id } },
    } });
    assert.equal((await commercialPage(db,id,peer,input)).records[0].projectId,projectId);
    const history = (await readHistory(db,key,admin)).actions;
    const legacyVersions = history.filter(a => a.sourceId === legacy.id);
    assert.equal(legacyVersions.length,2);
    assert.equal(legacyVersions.find(a => !a.previousId)?.details.body,"Original");
    assert.equal(legacyVersions.find(a => a.previousId)?.details.body,"Actual");
    const versions = history.filter(a => a.sourceId === note.id);
    assert.equal(versions.length,3);
    const original = versions.find(a => !a.previousId)!;
    assert.equal(original.details.body,"Uno");
    const second = versions.find(a => a.previousId === original.id)!;
    assert.equal(second.details.body,"Dos");
    assert.equal(second.details.changes?.[0].after,"Dos");
    assert.equal(versions.find(a => a.previousId === second.id)?.details.changes?.[0].after,"Tres");
    for (const source of ["Ventas", "Proyectos", "Abonos"]) {
      assert.equal(history.filter(a => a.source === source && a.projectId === projectId).length,1);
    }
    const limited = (await readHistory(db,key,peer)).actions;
    assert.ok(!limited.some(a => ["Abonos","Ventas","General"].includes(a.source)));
    assert.ok(limited.some(a => a.source === "Proyectos" && !a.details.link));
    await db.quote.createMany({ data: Array.from({ length: 12 }, (_,i) => ({
      businessId: id, clientId: id, number: id + "-" + i, createdByEmail: email,
      subtotal: 100, tax: 19, total: 119, createdAt: new Date("2026-12-23T02:30:00Z"),
    })) });
    const quotes = await commercialPage(db,id,admin,{ ...input, section: "cotizaciones", page: 2, until: "2026-12-22" });
    assert.equal(quotes.total,12);
    assert.equal(quotes.records.length,2);
    assert.equal(quotes.records[0].date,"2026-12-22");
    assert.equal((await commercialPage(db,id,admin,{ ...input, section: "cotizaciones", from: "2026-12-23" })).total,0);
  } finally {
    await db.clientAction.deleteMany({ where: { clientKey: key } });
    await db.trackingTask.deleteMany({ where: { project: { clientKey: key } } });
    await db.trackingProject.deleteMany({ where: { clientKey: key } });
    await db.sale.deleteMany({ where: { businessId: id } });
    await db.quote.deleteMany({ where: { businessId: id } });
    await db.client.deleteMany({ where: { id } });
    await db.business.deleteMany({ where: { id } });
    await db.user.deleteMany({ where: { id: peer.id } });
    await db.$disconnect();
  }
});
