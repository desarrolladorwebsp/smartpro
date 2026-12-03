import assert from "node:assert/strict";
import test from "node:test";

import { hostingRemindersForUser } from "../hosting/reminders";
import {
  clientCreatedNotification,
  orderPaidNotification,
  paymentReceivedNotification,
  quoteAcceptedNotification,
  quoteCreatedNotification,
  quoteRejectedNotification,
  quoteSentNotification,
  saleRegisteredNotification,
} from "./copy";
import { isMissingAdminNotificationTableError } from "./schema";
import { collectionAlertDates, collectionAlertsForUser } from "../sales/collection-alerts";

test("los avisos de cobro corresponden a hoy y mañana en Chile, con saldo vigente y por responsable", () => {
  const now = new Date("2026-11-25T01:00:00.000Z");
  assert.deepEqual(collectionAlertDates(now), { today: "2026-11-24", tomorrow: "2026-11-25" });
  const due = { saleId: "s-1", saleNumber: "VEN-1", clientName: "Prueba", remaining: 60000 };
  const dues = [
    { ...due, id: "hoy", dueOn: "2026-11-24", executiveId: "owner" },
    { ...due, id: "mañana", dueOn: "2026-11-25", executiveId: "owner" },
    { ...due, id: "otro", dueOn: "2026-11-24", executiveId: "other" },
    { ...due, id: "pagado", dueOn: "2026-11-24", remaining: 0, executiveId: "owner" },
    { ...due, id: "vencido", dueOn: "2026-11-23", executiveId: "owner" },
    { ...due, id: "sin-asignar", dueOn: "2026-11-25", executiveId: null },
  ];
  const executive = { email: "responsable@example.test", role: "EXECUTIVE" as const };
  const reminders = collectionAlertsForUser(dues, executive, "owner", now);
  assert.deepEqual(reminders.map(({ title }) => title), ["Cobro que vence hoy", "Cobro que vence mañana"]);
  assert.match(reminders[0].body, /60\.000/);
  assert.equal(reminders[0].href, "/dashboard/ventas/s-1");
  assert.deepEqual(collectionAlertsForUser(dues, executive, "unknown", now), []);
  assert.equal(collectionAlertsForUser(dues, { email: "admin@example.test", role: "ADMIN" }, "admin", now).length, 1);
  assert.deepEqual(collectionAlertsForUser(dues, executive, "owner", new Date("2026-11-25T02:00:00.000Z")).map(({ id }) => id), reminders.map(({ id }) => id));
  const nextDay = collectionAlertsForUser(dues, executive, "owner", new Date("2026-11-25T15:00:00.000Z"));
  assert.equal(nextDay[0].title, "Cobro que vence hoy");
  assert.notEqual(nextDay[0].id, reminders[1].id);
});

const hosting = {
  id: "hosting/id",
  clientName: "Cliente de prueba",
  siteUrl: "https://example.test/",
  responsibleId: "ejecutivo",
  endsOn: new Date("2027-01-01T00:00:00Z"),
};

test("los avisos de hosting cambian a los 30 y 7 días y el día de vencimiento en Chile", () => {
  const session = { id: "ejecutivo", role: "EXECUTIVE" as const };
  const reminders = (time: string, endsOn = hosting.endsOn) =>
    hostingRemindersForUser([{ ...hosting, endsOn }], session, new Date(time));

  assert.deepEqual(reminders("2026-12-02T02:59:59Z"), []);
  const [at30] = reminders("2026-12-02T03:00:00Z");
  const [at8] = reminders("2026-12-24T03:00:00Z");
  const [at7] = reminders("2026-12-25T03:00:00Z");
  const [at1] = reminders("2027-01-01T02:59:59Z");
  const [atDue] = reminders("2027-01-01T03:00:00Z");
  assert.deepEqual([at30.title, at7.title, at1.title, atDue.title], [
    "Hosting vence en 30 días", "Hosting vence en 7 días", "Hosting vence mañana", "Hosting vence hoy",
  ]);
  assert.equal(at30.id, at8.id);
  assert.equal(at7.id, at1.id);
  assert.equal(new Set([at30.id, at7.id, atDue.id]).size, 3);
  assert.equal(at30.href, "/dashboard/hosting?hosting=hosting%2Fid");
  assert.deepEqual(reminders("2027-01-02T03:00:00Z"), []);

  const [renewed] = reminders("2026-12-25T03:00:00Z", new Date("2027-01-08T00:00:00Z"));
  assert.equal(renewed.title, "Hosting vence en 14 días");
  assert.notEqual(renewed.id, at7.id);
  assert.deepEqual(reminders("2026-12-25T03:00:00Z", new Date("2028-01-01T00:00:00Z")), []);
});

test("cada aviso de hosting pertenece al ejecutivo asignado o a un administrador si está sin asignar", () => {
  const now = new Date("2026-12-26T15:00:00Z");
  const unassigned = { ...hosting, id: "hosting-sin-asignar", responsibleId: null };
  const expirations = [hosting, unassigned];
  const responsible = { id: "ejecutivo", role: "EXECUTIVE" as const };
  const admin = { id: "admin", role: "ADMIN" as const };
  const [assigned] = hostingRemindersForUser(expirations, responsible, now);
  const [adminReminder] = hostingRemindersForUser(expirations, admin, now);
  const [otherAdminReminder] = hostingRemindersForUser(expirations, { ...admin, id: "admin-2" }, now);

  assert.equal(hostingRemindersForUser(expirations, responsible, now).length, 1);
  assert.equal(assigned.entityId, hosting.id);
  assert.equal(hostingRemindersForUser(expirations, admin, now).length, 1);
  assert.equal(adminReminder.entityId, unassigned.id);
  assert.notEqual(adminReminder.id, otherAdminReminder.id);
  assert.deepEqual(hostingRemindersForUser(expirations, { ...responsible, id: "otro" }, now), []);
});

test("arma avisos de cliente, cotización, pago y venta con enlace al dashboard", () => {
  const client = clientCreatedNotification({
    id: "cli_1",
    companyName: "Óptica & Cristal",
    contactFirstName: "Ana",
    contactLastName: "Soto",
  });
  assert.equal(client.type, "CLIENT_CREATED");
  assert.equal(client.href, "/dashboard/clientes/cli_1");
  assert.equal(client.dedupeKey, "CLIENT_CREATED:cli_1");

  const quote = quoteCreatedNotification({
    id: "q1",
    number: "COT-2026-0001",
    clientCompany: "Óptica & Cristal",
    total: 119000,
  });
  assert.match(quote.title, /COT-2026-0001/);
  assert.equal(quote.href, "/dashboard/cotizaciones/q1");

  const sent = quoteSentNotification({
    id: "q1",
    number: "COT-2026-0001",
    clientCompany: "Óptica & Cristal",
    clientEmail: "ana@example.com",
  });
  assert.match(sent.body, /ana@example.com/);

  const accepted = quoteAcceptedNotification({
    id: "q1",
    number: "COT-2026-0001",
    clientCompany: "Óptica & Cristal",
  });
  assert.equal(accepted.type, "QUOTE_ACCEPTED");

  const rejected = quoteRejectedNotification({
    id: "q1",
    number: "COT-2026-0001",
    clientCompany: "Óptica & Cristal",
  });
  assert.equal(rejected.type, "QUOTE_REJECTED");

  const paid = orderPaidNotification({
    id: "ord_1",
    customer: { name: "Ana Soto", company: "Óptica & Cristal" },
    total: 50000,
  });
  assert.equal(paid.href, "/dashboard/compras/ord_1");

  const sale = saleRegisteredNotification({
    id: "sale_1",
    number: "VEN-2026-0001",
    clientId: "cli_1",
    clientCompany: "Óptica & Cristal",
    total: 119000,
  });
  assert.equal(sale.href, "/dashboard/ventas?clientId=cli_1");

  const payment = paymentReceivedNotification({
    id: "pay_1",
    saleId: "sale_1",
    saleNumber: "VEN-2026-0001",
    clientId: "cli_1",
    clientCompany: "Óptica & Cristal",
    amount: 50000,
  });
  assert.equal(payment.dedupeKey, "PAYMENT_RECEIVED:pay_1");
});

test("detecta tabla AdminNotification ausente", () => {
  assert.equal(
    isMissingAdminNotificationTableError({
      code: "P2021",
      message: "The table `AdminNotification` does not exist in the current database.",
    }),
    true,
  );
  assert.equal(isMissingAdminNotificationTableError(new Error("No hay conexión a la base de datos.")), false);
});
