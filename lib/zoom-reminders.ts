import { createHash, createHmac, randomUUID } from "node:crypto";
import type { CalendarZoomMeeting, Prisma } from "@prisma/client";
import { prisma } from "./db";
import { getAppUrl } from "./app-url";
import { calendarMinuteInChile } from "./calendar-slots";
import { readCalendarNotificationTargets } from "./calendar-notification-targets";
import { parseCommercialClientId } from "./clients/commercial-clients";
import { corporateEmailAgencyBrand } from "./email/brand";
import { renderCorporateEmail } from "./email/template";
import { sendEmail } from "./email/resend";

const brand = corporateEmailAgencyBrand({ id: "smartpro", brandName: "SmartPro", logoUrl: "" });
const digest = (token: string) => createHash("sha256").update(token).digest("hex");
const minute = 60_000;

function db() {
  if (!prisma) throw new Error("Base de datos no disponible");
  return prisma;
}

function signature(m: CalendarZoomMeeting, email: string) {
  const secret = process.env.CRON_SECRET;
  if (!secret) throw new Error("Falta configurar el programador");
  return createHmac("sha256", secret).update(JSON.stringify([
    "zoom-rsvp-v1", m.id, m.agendaVersion, m.date, m.time, m.duration, m.joinUrl,
    m.contactId, m.clientKey, email,
  ])).digest("hex");
}

async function recipient(tx: Prisma.TransactionClient, m: CalendarZoomMeeting) {
  const link = m.clientKey && parseCommercialClientId(m.clientKey);
  const id = m.contactId || (link && link.kind === "person" ? link.id : null);
  const contact = id ? await tx.client.findUnique({
    where: { id, deletedAt: null }, select: { email: true, contactFirstName: true },
  }) : null;
  if (id && !contact) return null;
  const targets = readCalendarNotificationTargets(m.notificationTargets, m.clientInvitationEmail);
  const email = (targets.clientEmail || contact?.email || "").trim().toLowerCase();
  if (!/^[^\s@,<>;]+@[^\s@,<>;]+\.[^\s@,<>;]+$/.test(email)) return null;
  return { email, name: contact?.contactFirstName.trim() };
}

function whatsapp(phone?: string | null) {
  if (!phone || !/^\+?[\d\s()-]+$/.test(phone.trim())) return;
  const digits = phone.replace(/\D/g, "");
  if (/^9\d{8}$/.test(digits)) return "https://wa.me/56" + digits;
  if (/^[1-9]\d{9,14}$/.test(digits)) return "https://wa.me/" + digits;
}

async function staff(m: CalendarZoomMeeting) {
  const { participantIds } = readCalendarNotificationTargets(m.notificationTargets);
  return db().user.findMany({
    where: { deletedAt: null, status: "ACTIVE", role: { in: ["EXECUTIVE", "ADMIN"] },
      OR: [{ email: m.ownerEmail }, { id: { in: participantIds } }] },
    select: { email: true, firstName: true, lastName: true, phone: true },
    orderBy: { id: "asc" },
  });
}

function details(m: CalendarZoomMeeting) {
  return [
    { label: "Fecha", value: m.date.toLocaleDateString("es-CL", { dateStyle: "full", timeZone: "UTC" }) },
    { label: "Hora de Santiago", value: m.time },
  ];
}

async function remind(m: CalendarZoomMeeting, send: typeof sendEmail) {
  const client = await recipient(db(), m);
  if (!client || !m.joinUrl || !/^https:\/\//i.test(m.joinUrl)) return "missingContact";
  const token = signature(m, client.email);
  const id = digest(token);
  const owner = (await staff(m)).find(u => u.email.toLowerCase() === m.ownerEmail.toLowerCase());
  const chat = whatsapp(owner?.phone);
  const appUrl = getAppUrl();
  const subject = "Recordatorio de tu reunión con SmartPro · " + m.time;
  const content = renderCorporateEmail({
    ...brand, appUrl, title: subject, preheader: "Tu reunión de Zoom comienza pronto. Confirma tu asistencia.",
    heading: "Tu reunión comienza pronto", greeting: client.name ? "Hola, " + client.name + "." : "Hola.",
    intro: "Te esperamos en Zoom para tu reunión con SmartPro.",
    details: [...details(m), ...(owner ? [{ label: "Organiza", value: [owner.firstName, owner.lastName].filter(Boolean).join(" ") }] : [])],
    actionText: "Puedes confirmar tu asistencia hasta el inicio de la reunión.",
    cta: { tone: "green", label: "Confirmar asistencia", href: appUrl + "/confirmar-reunion#" + token },
    additionalButtons: [
      { tone: "blue", label: "Ingresar a Zoom", href: m.joinUrl },
      ...(chat ? [{ tone: "red" as const, label: "No podré asistir", href: chat }] : []),
    ],
    notices: [chat ? "Si no puedes asistir, el último botón abre WhatsApp para hablar con quien organizó la reunión. La reserva seguirá vigente hasta que la gestione el equipo." :
      "Si no puedes asistir, comunícate con tu ejecutivo para coordinar otro horario."],
  });
  const record = await db().zoomReminder.upsert({ where: { id }, create: { id, meetingId: m.id }, update: {} });
  if (record.sentAt) return "duplicate";
  const current = await db().calendarZoomMeeting.findUnique({ where: { id: m.id, deletedAt: null, status: "pending" } });
  if (!current || signature(current, client.email) !== token) return "changed";
  const result = await send({ ...content, subject, to: client.email, idempotencyKey: "zoom-reminder-" + id });
  if (!result.delivered) return "failed";
  await db().zoomReminder.update({ where: { id }, data: { sentAt: new Date() } });
  return chat ? "sent" : "sentWithoutWhatsApp";
}

async function notify(id: string, send: typeof sendEmail) {
  const record = await db().zoomReminder.findUnique({ where: { id, notifiedAt: null } });
  if (!record?.confirmationVersion) return;
  const meeting = await db().calendarZoomMeeting.findUnique({
    where: { id: record.meetingId, deletedAt: null, status: "confirmed", agendaVersion: record.confirmationVersion },
  });
  if (meeting) {
    const team = await staff(meeting);
    const subject = "Asistencia confirmada · " + meeting.time;
    const appUrl = getAppUrl();
    const body = renderCorporateEmail({
      ...brand, appUrl, title: subject, heading: "El cliente confirmó su asistencia",
      intro: meeting.title, details: details(meeting),
      cta: { label: "Abrir calendario", href: appUrl + "/dashboard/calendario" },
    });
    const to = "contacto@smartpro.cl";
    const cc = "cgallo@smartpro.cl";
    const executives = new Set(team.map(user => user.email.trim().toLowerCase()));
    executives.delete(to);
    executives.delete(cc);
    const recipients = [{ to, cc }, ...Array.from(executives, email => ({ to: email }))];
    const deliveries = await Promise.allSettled(recipients.map(async recipient => {
      const result = await send({ ...body, ...recipient, subject, idempotencyKey: "zoom-rsvp-" + id + "-" + digest(recipient.to) });
      if (!result.delivered) throw new Error("Aviso pendiente");
    }));
    if (deliveries.some(result => result.status === "rejected")) throw new Error("Avisos pendientes");
  }
  await db().zoomReminder.update({ where: { id }, data: { notifiedAt: new Date() } });
}

export async function dispatchZoomReminders(now = new Date(), send = sendEmail) {
  // Convert after adding elapsed minutes so Chilean clock changes are respected.
  const due = new Date(calendarMinuteInChile(new Date(now.getTime() + 15 * minute))).toISOString();
  const meetings = await db().calendarZoomMeeting.findMany({ where: {
    date: new Date(due.slice(0, 10)), time: due.slice(11, 16), status: "pending", deletedAt: null, joinUrl: { not: null },
  } });
  const counts: Record<string, number> = {};
  for (const meeting of meetings) {
    const outcome = await remind(meeting, send).catch(() => "failed");
    counts[outcome] = (counts[outcome] ?? 0) + 1;
  }
  const pending = await db().zoomReminder.findMany({ where: {
    notifiedAt: null, confirmedAt: { gte: new Date(now.getTime() - 23 * 3600_000) },
  }, select: { id: true }, take: 50 });
  for (const { id } of pending) {
    await notify(id, send).catch(() => { counts.failed = (counts.failed ?? 0) + 1; });
  }
  return counts;
}

export async function confirmAttendance(token: string, now = new Date(), send = sendEmail) {
  if (!/^[a-f0-9]{64}$/.test(token)) return false;
  const id = digest(token);
  const accepted = await db().$transaction(async tx => {
    const record = await tx.zoomReminder.findUnique({ where: { id } });
    if (!record || record.confirmedAt) return false;
    const m = await tx.calendarZoomMeeting.findUnique({ where: { id: record.meetingId, deletedAt: null, status: "pending" } });
    if (!m?.joinUrl) return false;
    const start = Date.parse(m.date.toISOString().slice(0, 10) + "T" + m.time + ":00Z");
    const remaining = start - calendarMinuteInChile(now);
    if (!(remaining > 0 && remaining <= 15 * minute)) return false;
    const client = await recipient(tx, m);
    if (!client || signature(m, client.email) !== token) return false;
    const requestId = randomUUID();
    const updated = await tx.calendarZoomMeeting.updateMany({
      where: { id: m.id, status: "pending", deletedAt: null, agendaVersion: m.agendaVersion, date: m.date, time: m.time },
      data: { status: "confirmed", agendaVersion: requestId },
    });
    if (!updated.count) return false;
    await tx.calendarZoomMeetingChange.create({ data: {
      meetingId: m.id, requestId, authorName: client.name || "Cliente",
      content: "Asistencia confirmada desde el recordatorio por correo. Estado de Por confirmar a Confirmada.",
    } });
    await tx.zoomReminder.update({ where: { id }, data: { confirmedAt: now, confirmationVersion: requestId } });
    return true;
  });
  if (accepted) await notify(id, send).catch(() => console.warn("[zoom] Aviso pendiente de reintento"));
  return accepted;
}
