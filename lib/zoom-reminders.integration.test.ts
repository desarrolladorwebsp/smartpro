import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { SendEmailInput } from "./email/resend";

test("Zoom pendiente, confirmación única e historial con avisos al equipo", async () => {
  const url = new URL(process.env.ZOOM_TEST_DATABASE_URL || "about:blank");
  assert.ok(url.hostname === "127.0.0.1" && /(_test|_qa|\/spqa)$/.test(url.pathname));
  process.env.DATABASE_URL = url.href;
  process.env.DB_HOST = "";
  process.env.APP_URL = "https://example.invalid";
  process.env.CRON_SECRET = randomUUID();
  const { prisma: db } = await import("./db");
  assert.ok(db);
  const { dispatchZoomReminders, confirmAttendance } = await import("./zoom-reminders");
  const now = new Date("2030-01-01T02:50:00Z"); // 23:50 en Santiago
  const id = randomUUID();
  const ownerEmail = id + "@example.invalid";
  const other = randomUUID();
  const messages: SendEmailInput[] = [];
  const send = async (input: SendEmailInput) => {
    messages.push(input);
    return { delivered: true, provider: "resend" } as const;
  };
  const base = { ownerEmail, date: new Date("2030-01-01"), time: "00:05", duration: 30, title: "QA",
    joinUrl: "https://zoom.us/j/123", notificationTargets: { clientEmail: "qa@example.invalid", participantIds: [other] } };
  try {
    await db.client.create({ data: { id, companyName: "QA", contactFirstName: "Andrea", contactLastName: "QA", email: "qa@example.invalid" } });
    await db.user.createMany({ data: [
      { id, email: ownerEmail, role: "ADMIN", firstName: "Ana", phone: "+56 9 1234 5678" },
      { id: other, email: other + "@example.invalid", role: "EXECUTIVE", firstName: "Luis" },
    ] });
    await db.calendarZoomMeeting.createMany({ data: [
      { ...base, id, host: id, status: "pending", contactId: id, notificationTargets: { participantIds: [other] } },
      { ...base, host: randomUUID(), status: "confirmed" },
      { ...base, host: randomUUID(), status: "completed" },
      { ...base, host: randomUUID(), status: "cancelled" },
      { ...base, host: randomUUID(), status: "pending", deletedAt: now },
    ] });
    await dispatchZoomReminders(new Date(+now - 60000), send);
    assert.equal(messages.length, 0);
    assert.deepEqual(await dispatchZoomReminders(now, send), { sent: 1 });
    await dispatchZoomReminders(now, send);
    assert.equal(messages.length, 1);
    const mail = messages[0];
    assert.match(mail.text, /Hola, Andrea/);
    assert.equal(mail.cc, undefined);
    assert.equal(mail.to, "qa@example.invalid");
    assert.match(mail.text, /https:\/\/wa.me\/56912345678(\s|$)/);
    assert.ok(mail.html?.includes("Ingresar a Zoom") && mail.html.includes("No podré asistir") && mail.html.includes("logo-smartpro"));
    const token = mail.text.match(/confirmar-reunion#([a-f0-9]{64})/)![1];
    assert.equal(await confirmAttendance(token, new Date(+now + 900000), send), false);
    assert.equal(await confirmAttendance("a".repeat(64), now, send), false);
    const pair = await Promise.all([confirmAttendance(token, now, send), confirmAttendance(token, now, send)]);
    assert.equal(pair.filter(Boolean).length, 1);
    const row = await db.calendarZoomMeeting.findUniqueOrThrow({ where: { id }, include: { agendaChanges: true } });
    assert.equal(row.status, "confirmed");
    assert.equal(row.agendaChanges.length, 1);
    assert.deepEqual(messages.slice(1).map(m => m.to).sort(), [ownerEmail, other + "@example.invalid", "contacto@smartpro.cl"].sort());
    assert.deepEqual(messages.filter(m => m.cc).map(m => [m.to, m.cc]), [["contacto@smartpro.cl", "cgallo@smartpro.cl"]]);
    await db.user.update({ where: { id: other }, data: { email: "CGallo@smartpro.cl" } });
    await db.calendarZoomMeeting.update({ where: { id }, data: { status: "pending", agendaVersion: randomUUID() } });
    await dispatchZoomReminders(now, send);
    const fresh = messages.at(-1)!.text.match(/confirmar-reunion#([a-f0-9]{64})/)![1];
    await db.calendarZoomMeeting.update({ where: { id }, data: { time: "10:30" } });
    assert.equal(await confirmAttendance(fresh, now, send), false);
    await db.calendarZoomMeeting.update({ where: { id }, data: { time: "00:05", agendaVersion: randomUUID() } });
    await db.user.update({ where: { id }, data: { phone: null } });
    assert.deepEqual(await dispatchZoomReminders(now, send), { sentWithoutWhatsApp: 1 });
    const last = messages.at(-1)!.text;
    assert.doesNotMatch(last, /wa.me\//);
    const finalToken = last.match(/confirmar-reunion#([a-f0-9]{64})/)![1];
    assert.equal(await confirmAttendance(finalToken, now, async () => ({ delivered: false, provider: "resend" })), true);
    const before = messages.length;
    await dispatchZoomReminders(new Date(+now + 60000), send);
    await dispatchZoomReminders(new Date(+now + 120000), send);
    assert.equal(messages.length, before + 2);
    assert.deepEqual(messages.slice(before).map(m => [m.to, m.cc]), [
      ["contacto@smartpro.cl", "cgallo@smartpro.cl"], [ownerEmail, undefined],
    ]);
  } finally {
    await db.zoomReminder.deleteMany({ where: { meetingId: id } });
    await db.calendarZoomMeeting.deleteMany({ where: { ownerEmail } });
    await db.client.deleteMany({ where: { id } });
    await db.user.deleteMany({ where: { id: { in: [id, other] } } });
    await db.$disconnect();
  }
});
