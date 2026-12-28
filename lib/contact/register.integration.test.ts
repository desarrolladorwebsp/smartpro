import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { promisify } from "node:util";

test("contacto web guarda una ficha y conserva cada consulta una sola vez", async (t) => {
  const connection = process.env.CONTACT_TEST_DATABASE_URL;
  assert.ok(connection, "Se requiere CONTACT_TEST_DATABASE_URL de prueba.");
  const url = new URL(connection);
  assert.equal(url.hostname, "127.0.0.1");
  assert.match(url.pathname, /_test$/);
  process.env.DB_HOST = "";
  process.env.DATABASE_URL = connection;

  process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "qa";
  process.env.TURNSTILE_SECRET_KEY = "qa";
  const verified = { success: true, action: "contact", hostname: "smartpro.cl" };
  t.mock.method(globalThis, "fetch", async () => Response.json(verified));
  const { prisma: db } = await import("../db");
  const { POST } = await import("../../app/api/contact/route");
  const { listClientNotes } = await import("../clients/repository");
  assert.ok(db);
  const { allowContact } = await import("./protection");
  const ip = randomUUID();
  const now = Date.now() + 60000;
  const counterWorker = `
    const { allowContact } = require("./lib/contact/protection");
    const { prisma } = require("./lib/db");
    Promise.all(Array.from({ length: 6 }, () => allowContact(process.argv[1], Number(process.argv[2]))))
      .then(values => console.log(values.filter(Boolean).length))
      .finally(() => prisma.$disconnect());
  `;
  const counts = await Promise.all([1, 2].map(() => promisify(execFile)(
    process.execPath, ["--import", "tsx", "-e", counterWorker, ip, String(now)],
  )));
  assert.equal(counts.reduce((sum, result) => sum + Number(result.stdout.trim()), 0), 10);
  assert.equal(await allowContact(ip, now), false);
  assert.equal(await allowContact(ip, now + 60000), true);
  const email = randomUUID() + "@example.test";
  const input = {
    turnstile: "test", name: "Ana Prueba", phone: "+56 9 1234 5678", email, company: "Empresa de prueba",
    message: "Quiero cotizar el plan de desarrollo web.",
  };
  t.after(async () => {
    await db.contactReview.deleteMany({ where: { email } });
    const rows = await db.client.findMany({ where: { email }, include: { commercialContact: true } });
    for (const row of rows) {
      await db.adminNotification.deleteMany({ where: { entityId: row.id } });
      await db.client.delete({ where: { id: row.id } });
      if (row.commercialContact) await db.contact.delete({ where: { id: row.commercialContact.contactId } });
      if (row.businessId) await db.business.delete({ where: { id: row.businessId } });
    }
    await db.$disconnect();
  });
  function submit(id: string, data = input) {
    return POST(new Request("http://localhost/api/contact", {
      method: "POST", headers: { "Content-Type": "application/json", "x-vercel-forwarded-for": email, "Idempotency-Key": id },
      body: JSON.stringify(data),
    }));
  }
  const { reviewContact } = await import("./register");
  const suspect = { ...input, name: "QjAsDrTvQwErTyAz", message: "pQrStUvWxYzBcDfGhK" };
  const reviewKey = randomUUID();
  for (let i = 0; i < 2; i++) {
    const response = await submit(reviewKey, suspect);
    assert.equal(response.status, 202);
    assert.deepEqual(await response.json(), { ok: true, delivered: false, review: true });
  }
  const queue = await db.contactReview.findMany({ where: { email } });
  assert.equal(queue.length, 1);
  assert.equal(await reviewContact(queue[0].id, "PENDING", "qa@example.test", false), "spam");
  assert.equal(await reviewContact(queue[0].id, "PENDING", "qa@example.test", true), "conflict");
  const key = randomUUID();
  assert.equal((await submit(key, { ...input, message: "" })).status, 400);
  assert.equal(await db.client.count({ where: { email } }), 0);
  // La conexión de Prisma tiene un solo slot. Usar procesos independientes para
  // reproducir el acceso simultáneo de dos instancias a un correo todavía nuevo.
  const worker = `
    globalThis.fetch = async () => Response.json({ success: true, action: "contact", hostname: "smartpro.cl" });
    const { POST } = require("./app/api/contact/route");
    const { prisma } = require("./lib/db");
    POST(new Request("http://localhost/api/contact", {
      method: "POST", headers: { "Content-Type": "application/json", "x-vercel-forwarded-for": JSON.parse(process.argv[2]).email, "Idempotency-Key": process.argv[1] },
      body: process.argv[2]
    })).then(response => { if (response.status !== 200) process.exitCode = 1; })
       .finally(() => prisma.$disconnect());
  `;
  await Promise.all([key, key].map(id => promisify(execFile)(
    process.execPath, ["--import", "tsx", "-e", worker, id, JSON.stringify(input)],
  )));
  const replies = await Promise.all([submit(key), submit(key)]);
  for (const response of replies) assert.deepEqual(await response.json(), { ok: true, delivered: true, duplicate: true });
  const rows = await db.client.findMany({
    where: { email }, include: { business: true, commercialContact: { include: { contact: true } } },
  });
  assert.equal(rows.length, 1);
  const client = rows[0];
  assert.equal(client.commercialContact?.contact.email, email);
  assert.equal(client.commercialStatus, "PROSPECTO");
  assert.equal(client.business?.origin, "CAMPAIGN_WEB");
  assert.equal(client.business.status, "POTENCIAL");
  assert.equal(client.business.crmStage, "NEW");
  assert.equal((await listClientNotes("", client.business.id)).length, 1);

  await db.business.update({ where: { id: client.business.id }, data: { crmStage: "QUOTED", origin: "REFERRAL" } });
  const followUp = { ...input, email: email.toUpperCase(), name: "Otro Nombre", message: "¿Me pueden llamar mañana?" };
  assert.deepEqual(await (await submit(randomUUID(), followUp)).json(), { ok: true, delivered: true, duplicate: false });
  assert.equal(await db.client.count({ where: { email } }), 1);
  const account = await db.business.findUniqueOrThrow({ where: { id: client.business.id } });
  assert.equal(account.crmStage, "QUOTED");
  assert.equal(account.origin, "REFERRAL");
  assert.equal((await db.client.findUniqueOrThrow({ where: { id: client.id } })).contactFirstName, "Ana");
  const notes = await listClientNotes("", account.id);
  assert.equal(notes.length, 2);
  assert.ok(notes.some(row => row.content.includes(followUp.message)));
  assert.ok(notes.some(row => row.content.includes(input.message)));
  const release = () => reviewContact(queue[0].id, "SPAM", "qa@example.test", true);
  assert.deepEqual((await Promise.all([release(), release()])).sort(), ["conflict", "saved"]);
  assert.equal(await db.clientNote.count({ where: { clientId: client.id } }), 3);
  assert.equal((await submit(randomUUID(), { ...input, turnstile: "" })).status, 202);
  assert.equal(await db.adminNotification.count({ where: { entityId: client.id } }), 1);
});
