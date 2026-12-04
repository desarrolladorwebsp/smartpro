import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

import type { SendEmailInput } from "../email/resend";
import { collectionAlertDates } from "./collection-alerts";
import { buildSaleCollectionReminderEmail, dispatchSaleCollectionReminders, isSaleCollectionReminderRecipient } from "./collection-reminder-delivery";

test("usa la fecha de Chile al seleccionar los vencimientos de mañana", () => {
  assert.equal(collectionAlertDates(new Date("2026-12-05T02:59:59Z")).tomorrow, "2026-12-05");
  assert.equal(collectionAlertDates(new Date("2026-12-05T03:00:00Z")).tomorrow, "2026-12-06");
});

test("el recordatorio de SmartPro informa la fecha y el saldo sin crear un cobro", () => {
  const email = buildSaleCollectionReminderEmail({
    saleNumber: "QA-001", clientName: "Hogar & Familia", dueOn: new Date("2026-12-05T00:00:00Z"), amount: 25_000,
  }, "https://smartpro.cl");
  assert.match(email.text, /5 de diciembre de 2026/);
  assert.match(email.text, /Monto pendiente de la cuota.*\$25\.000/);
  assert.match(email.text, /Hogar & Familia/);
  assert.match(email.html, /Hogar &amp; Familia/);
  assert.match(email.html, /logo-smartpro/);
  assert.match(email.html, /Instagram/);
  assert.doesNotMatch(email.html, /\/pagar\//);
  assert.equal(isSaleCollectionReminderRecipient("persona+cuotas@example.test"), true);
  assert.equal(isSaleCollectionReminderRecipient("persona@example.test,otra@example.test"), false);
});

test("un recordatorio pendiente se reintenta con la misma clave y solo se acepta una vez", {
  skip: process.env.SMARTPRO_COLLECTION_REMINDER_TEST_DB !== "1" && "Requiere un esquema MySQL local de prueba con la migración aplicada",
}, async () => {
  const dbUrl = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(dbUrl.hostname, "127.0.0.1");
  assert.equal(dbUrl.pathname, "/smartpro_collection_reminder_test");
  assert.equal(process.env.DB_HOST, undefined);
  const { prisma } = await import("../db");
  assert.ok(prisma);

  const now = new Date("2026-12-05T02:00:00Z");
  const client = await prisma.client.create({ data: {
    companyName: "Prueba local", contactFirstName: "Contacto", contactLastName: "Prueba",
  } });
  try {
    const sale = await prisma.sale.create({ data: {
      number: randomUUID(), clientId: client.id, createdByEmail: "interno@example.test", subtotal: 84_034, tax: 15_966, total: 100_000,
      collectionDues: { create: [
        { sequence: 1, dueOn: new Date("2026-12-05T00:00:00Z"), amount: 50_000 },
        { sequence: 2, dueOn: new Date("2027-01-05T00:00:00Z"), amount: 50_000 },
      ] },
      payments: { create: { amount: 25_000, method: "transfer", createdByEmail: "interno@example.test" } },
    } });

    const sent: SendEmailInput[] = [];
    const send = async (input: SendEmailInput) => {
      sent.push(input);
      return sent.length === 1
        ? { delivered: false as const, provider: "resend" as const, uncertain: true }
        : { delivered: true as const, provider: "resend" as const, id: "email-local-123" };
    };
    const options = { saleId: sale.id, now, send };

    assert.deepEqual(await dispatchSaleCollectionReminders(options), { sent: 0, skipped: 0, failed: 0 });
    await prisma.saleCollectionEmailPreference.create({ data: {
      saleId: sale.id, recipient: "pagos@example.test", recipientManuallyConfirmed: false,
    } });
    assert.deepEqual(await dispatchSaleCollectionReminders(options), { sent: 0, skipped: 1, failed: 0 });
    await prisma.saleCollectionEmailPreference.update({
      where: { saleId: sale.id }, data: { recipientManuallyConfirmed: true },
    });
    await prisma.client.update({ where: { id: client.id }, data: { email: "otro@example.test" } });
    assert.deepEqual(await dispatchSaleCollectionReminders(options), { sent: 0, skipped: 1, failed: 0 });
    await prisma.client.update({ where: { id: client.id }, data: { email: "" } });

    assert.deepEqual(await dispatchSaleCollectionReminders(options), { sent: 0, skipped: 0, failed: 1 });
    assert.deepEqual(await dispatchSaleCollectionReminders(options), { sent: 0, skipped: 1, failed: 0 });

    const retry = { ...options, now: new Date("2026-12-05T02:15:00Z") };
    const attempts = await Promise.all([dispatchSaleCollectionReminders(retry), dispatchSaleCollectionReminders(retry)]);
    assert.equal(attempts.reduce((count, attempt) => count + attempt.sent, 0), 1);
    assert.equal(attempts.reduce((count, attempt) => count + attempt.failed, 0), 0);
    assert.equal(sent.length, 2);
    assert.equal(sent[0].to, "pagos@example.test");
    assert.ok(sent[0].idempotencyKey);
    assert.equal(sent[0].idempotencyKey, sent[1].idempotencyKey);
    assert.match(sent[1].text, /\$25\.000/);

    const rows = await prisma.saleCollectionEmailDelivery.findMany({ where: { saleId: sale.id } });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].dueOn.toISOString(), "2026-12-05T00:00:00.000Z");
    assert.equal(rows[0].providerMessageId, "email-local-123");
    assert.equal(rows[0].lastError, "");
    assert.deepEqual(await dispatchSaleCollectionReminders(retry), { sent: 0, skipped: 1, failed: 0 });

    await prisma.salePayment.create({ data: {
      saleId: sale.id, amount: 75_000, method: "transfer", createdByEmail: "interno@example.test",
    } });
    const nextReminder = { ...options, now: new Date("2027-01-04T12:00:00Z") };
    assert.deepEqual(await dispatchSaleCollectionReminders(nextReminder), { sent: 0, skipped: 0, failed: 0 });
    assert.equal(sent.length, 2);
  } finally {
    await prisma.client.delete({ where: { id: client.id } });
    await prisma.$disconnect();
  }
});
