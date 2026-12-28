"use server";

import { recordActions } from "@/lib/tracking/audit";
import { revalidatePath } from "next/cache";
import { getCurrentAdminSession } from "@/lib/auth";
import { parseCommercialClientId, personName } from "@/lib/clients/commercial-clients";
import { moveCrmStage, recordCalendarArchive } from "@/lib/clients/crm-history";
import { activityNoteAuthorName } from "@/lib/work-activities/repository";
import {
  CALENDAR_MEETING_REASON_MAX_LENGTH, type CalendarActivity, type CalendarLink, type CalendarReminder, type CalendarZoomMeeting,
} from "@/components/admin/calendar-types";
import { Prisma, type CalendarReminder as ReminderRow, type CalendarZoomMeeting as MeetingRow } from "@prisma/client";
import { createCalendarMeeting, deleteCalendarMeeting, updateCalendarMeeting, existingMeetingCalendarConfig, meetingCalendarConfig } from "@/lib/meeting-calendar";
import { meetingPlatformLabel } from "@/lib/meeting-platform";
import { prisma } from "@/lib/db";
import { buildZoomInvitationEmail } from "@/lib/email/zoom-invitation";
import { ZOOM_INVITATION_TAG, sendTrackedZoomInvitation } from "@/lib/email/zoom-delivery";

import { parseCalendarDate } from "@/lib/calendar-slots";
import { readCalendarNotificationTargets } from "@/lib/calendar-notification-targets";
import {
  CalendarInputError, notifyCalendarActivity, planCalendarNotifications, sendInternalCalendarEmails,
  type ActivityNotices, type NotificationPlan, type NotificationStatus,
} from "@/lib/calendar-activity-notifications";

type ZoomBookingResult =
  | { meeting: CalendarZoomMeeting; internalInvitation?: NotificationStatus; existing?: boolean; accessNotice?: string }
  | { meeting?: never; error: string };

const validTime = /^(09|1[0-9]):(00|30)$/;
const chileClock = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/Santiago", dateStyle: "short", timeStyle: "short", hourCycle: "h23",
});

function isFuture(date: string, time: string) {
  return date + "T" + time > chileClock.format(new Date()).replace(" ", "T");
}

function readMeetingReason(form: FormData) {
  const raw = form.get("reason");
  if (raw === null) return undefined;
  const reason = typeof raw === "string" ? raw.trim() : null;
  if (reason === null || reason.length > CALENDAR_MEETING_REASON_MAX_LENGTH) {
    throw new CalendarInputError("El motivo interno admite hasta 1.000 caracteres.");
  }
  return reason || null;
}

function readMeetingAgencies(form: FormData) {
  const entries = [...new Set(form.getAll("agencyIds"))];
  if (!form.has("agencySelection") && !entries.length) return undefined;
  if (entries.some((value) => typeof value !== "string" || !value || value.length > 64)) {
    throw new CalendarInputError("Revisa las agencias seleccionadas.");
  }
  return (entries as string[]).sort();
}

async function checkMeetingAgencies(db: Pick<Prisma.TransactionClient, "agency">, ids: string[]) {
  if (ids.length && await db.agency.count({ where: { id: { in: ids }, active: true } }) !== ids.length) {
    throw new CalendarInputError("Selecciona agencias activas.");
  }
}

const meetingAgencies = { select: { agencyId: true } } as const;

function validActivityId(id: string) {
  return typeof id === "string" && Boolean(id.trim()) && id.length <= 191;
}

function calendarError(error: unknown, fallback: string) {
  if (error instanceof CalendarInputError) return { error: error.message };
  console.error("[smartpro:calendario]", error);
  return { error: fallback };
}

function reminderView(row: Pick<ReminderRow,
  "id" | "date" | "time" | "note" | "clientKey" | "contactId" | "notificationTargets">): CalendarReminder {
  const { id, date, time, note, clientKey, contactId, notificationTargets } = row;
  return { id, date: date.toISOString().slice(0, 10), time, note, clientKey, contactId,
    notificationTargets: readCalendarNotificationTargets(notificationTargets) };
}

function meetingView(row: Pick<MeetingRow,
  "id" | "date" | "time" | "title" | "reason" | "duration" | "clientKey" | "contactId" | "notificationTargets" |
  "clientInvitationEmail" | "clientInvitationStatus" | "clientInvitationFailure"> & { agencies?: { agencyId: string }[] },
  joinUrl: string): CalendarZoomMeeting {
  const { id, date, time, title, reason, duration, clientKey, contactId, clientInvitationStatus, clientInvitationFailure } = row;
  return { id, date: date.toISOString().slice(0, 10), time, title, reason, duration, clientKey, contactId, joinUrl,
    clientInvitationStatus, clientInvitationFailure, agencyIds: row.agencies?.map(({ agencyId }) => agencyId),
    notificationTargets: readCalendarNotificationTargets(row.notificationTargets, row.clientInvitationEmail) };
}

export async function deleteCalendarActivity(
  id: string, kind: "reminder" | "zoom", form = new FormData(),
): Promise<{ error?: string; notices?: ActivityNotices }> {
  const session = await getCurrentAdminSession();
  if (!session) return { error: "Inicia sesión para eliminar actividades." };
  if (!prisma) return { error: "Base de datos no disponible." };
  if (!validActivityId(id) || (kind !== "reminder" && kind !== "zoom")) {
    return { error: "La actividad seleccionada no es válida." };
  }

  const where = { id, ownerEmail: session.email.toLowerCase() };
  try {
    let activity: CalendarActivity;
    let plan: NotificationPlan;
    if (kind === "reminder") {
      const reminder = await prisma.calendarReminder.findFirst({ where });
      if (!reminder) return {};
      activity = reminderView(reminder);
      plan = await planCalendarNotifications(prisma, form, activity, false, activity.notificationTargets?.clientEmail);
      if (!(await prisma.calendarReminder.deleteMany({ where })).count) return {};
    } else {
      const meeting = await prisma.calendarZoomMeeting.findFirst({ where });
      if (!meeting?.joinUrl || meeting.deletedAt) return {};
      if (!meeting.zoomId) return { error: "La reunión no tiene un identificador registrado en el proveedor." };
      activity = meetingView(meeting, meeting.joinUrl);
      plan = await planCalendarNotifications(prisma, form, activity, true, activity.notificationTargets?.clientEmail);
      const removed = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM CalendarZoomMeeting WHERE id = ${id} AND ownerEmail = ${where.ownerEmail} FOR UPDATE`;
        const current = await tx.calendarZoomMeeting.findFirst({ where });
        if (!current?.joinUrl || !current.zoomId || current.deletedAt) return null;
        const config = existingMeetingCalendarConfig(current.host);
        if (!config) throw new CalendarInputError("Conecta la cuenta anfitriona para eliminar esta reunión.");
        const requestId = crypto.randomUUID();
        const authorName = await activityNoteAuthorName(tx, session.id);
        await tx.calendarZoomMeeting.update({ where, data: {
          deletedAt: new Date(), status: "cancelled", zoomId: null, joinUrl: null, slotReservation: null, agendaVersion: requestId,
        } });
        await tx.calendarZoomMeetingChange.create({ data: {
          meetingId: id, requestId, authorName, content: "Reunión cancelada y movida a la papelera.",
        } });
        await recordCalendarArchive(tx, {
          clientKey: current.clientKey, kind: "meeting", title: current.title,
          start: current.date.toISOString().slice(0, 10) + "T" + current.time,
          archived: true, actorEmail: session.email,
        });
        const result = await deleteCalendarMeeting(config, current.zoomId, current.joinUrl);
        if (result.error) throw new CalendarInputError(result.error);
        return meetingView(current, current.joinUrl);
      }, { timeout: 30_000 });
      if (!removed) return {};
      activity = removed;
    }
    const notices = await notifyCalendarActivity(activity, "deleted", plan);
    return notices.client || notices.internal ? { notices } : {};
  } catch (error) {
    return calendarError(error, "No se pudo eliminar la actividad. Vuelve a intentarlo.");
  }
}

async function inviteZoomMeetingAttendees(
  db: NonNullable<typeof prisma>,
  meeting: CalendarZoomMeeting,
  plan: NotificationPlan,
) {
  const { recipient } = plan;
  try {
    const email = buildZoomInvitationEmail(meeting);
    const [invitation, internal] = await Promise.all([
      recipient ? sendTrackedZoomInvitation(db, meeting.id, {
        ...email, to: recipient, tags: [{ name: ZOOM_INVITATION_TAG, value: meeting.id }],
      }) : undefined,
      sendInternalCalendarEmails(plan, (reason) => reason ? buildZoomInvitationEmail(meeting, undefined, false, reason) : email,
        meeting.reason),
    ]);
    const internalDelivery = internal.clientAlsoInternal && invitation?.delivery.clientInvitationStatus === "FAILED"
      ? "failed" as const
      : internal.status ?? (internal.clientAlsoInternal && invitation?.accepted ? "sent" as const : undefined);
    return { ...invitation?.delivery, internalInvitation: internalDelivery };
  } catch {
    const invitation = recipient ? await sendTrackedZoomInvitation(db, meeting.id, null) : undefined;
    return { ...invitation?.delivery, internalInvitation: "failed" as const };
  }
}

async function resolveCalendarLink(form: FormData, db: Pick<Prisma.TransactionClient, "business" | "client"> | null = prisma): Promise<CalendarLink | null> {
  const clientKey = form.get("clientKey") || null;
  const contactId = form.get("contactId") || null;
  if (!clientKey) return contactId ? null : { clientKey: null, contactId: null };
  if (!db || typeof clientKey !== "string" || clientKey.length > 191 ||
      (contactId !== null && (typeof contactId !== "string" || contactId.length > 191))) return null;
  const client = parseCommercialClientId(clientKey);
  if (!client) return null;

  if (client.kind === "business") {
    const account = await db.business.findUnique({ where: { id: client.id, deletedAt: null }, select: { id: true } });
    if (!account) return null;
    if (contactId && !await db.client.findFirst({ where: { id: contactId, businessId: account.id, deletedAt: null }, select: { id: true } })) return null;
  } else {
    if (contactId && contactId !== client.id) return null;
    if (!await db.client.findFirst({ where: { id: client.id, businessId: null, deletedAt: null }, select: { id: true } })) return null;
  }
  return { clientKey, contactId };
}

const clearClientInvitation = {
  clientInvitationEmail: null, clientInvitationStatus: null, clientInvitationResendId: null,
  clientInvitationEventAt: null, clientInvitationFailure: null,
};

function sameCalendarLink(before: CalendarLink, after: CalendarLink) {
  return before.clientKey === after.clientKey && before.contactId === after.contactId;
}

async function meetingLinkHistory(tx: Prisma.TransactionClient, before: CalendarLink, after: CalendarLink) {
  async function contactName(id: string | null) {
    if (!id) return "Sin contacto";
    const contact = await tx.client.findUnique({
      where: { id }, select: { contactFirstName: true, contactLastName: true },
    });
    return (contact && personName(contact)) || "Contacto no disponible";
  }

  async function clientName(key: string | null) {
    if (!key) return "Sin cliente asociado";
    const client = parseCommercialClientId(key);
    if (client?.kind === "person") return contactName(client.id);
    const business = client && await tx.business.findUnique({ where: { id: client.id }, select: { name: true } });
    return business?.name || "Cliente no disponible";
  }

  const lines: string[] = [];
  if (before.clientKey !== after.clientKey) {
    const [oldName, newName] = await Promise.all([clientName(before.clientKey), clientName(after.clientKey)]);
    lines.push(`Cliente: ${oldName} → ${newName}.`);
  }
  if (before.contactId !== after.contactId) {
    const [oldName, newName] = await Promise.all([contactName(before.contactId), contactName(after.contactId)]);
    lines.push(`Contacto: ${oldName} → ${newName}.`);
  }
  return lines;
}

export async function updateCalendarZoomMeetingClient(id: string, version: string, form: FormData) {
  const session = await getCurrentAdminSession();
  if (!session) return { error: "Inicia sesión para cambiar el cliente de la reunión." };
  if (!prisma || !validActivityId(id) || !form.has("clientKey")) return { error: "Revisa la reunión y el cliente seleccionado." };
  const where = { id, deletedAt: null, ...(session.role !== "ADMIN" && { ownerEmail: session.email.toLowerCase() }) };
  try {
    return await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM CalendarZoomMeeting WHERE id = ${id} FOR UPDATE`;
      const current = await tx.calendarZoomMeeting.findFirst({ where });
      if (!current) throw new CalendarInputError("La reunión ya no está disponible.");
      const link = await resolveCalendarLink(form, tx);
      if (!link) throw new CalendarInputError("Revisa el cliente y el contacto seleccionados.");
      const currentVersion = current.agendaVersion ?? "initial";
      if (sameCalendarLink(current, link)) return { link, version: currentVersion };
      if (currentVersion !== version) throw new CalendarInputError("La reunión cambió. Vuelve a abrirla antes de guardar.");

      const requestId = crypto.randomUUID();
      const authorName = await activityNoteAuthorName(tx, session.id);
      const changes = await meetingLinkHistory(tx, current, link);
      const notificationTargets = { ...readCalendarNotificationTargets(current.notificationTargets), clientEmail: "" };
      await tx.calendarZoomMeeting.update({
        where, data: { ...link, ...clearClientInvitation, agendaVersion: requestId, notificationTargets },
      });
      await tx.calendarZoomMeetingChange.create({ data: { meetingId: id, requestId, authorName, content: changes.join("\n") } });
      return { link, version: requestId };
    });
  } catch (error) {
    return calendarError(error, "No se pudo cambiar el cliente de la reunión.");
  }
}

export async function createCalendarReminder(form: FormData) {
  const session = await getCurrentAdminSession();
  if (!session) return { error: "Inicia sesión para guardar el recordatorio." };

  const date = parseCalendarDate(form.get("date"));
  const time = form.get("time");
  const rawNote = form.get("note");
  const note = typeof rawNote === "string" ? rawNote.trim() : "";
  if (!date || typeof time !== "string" || !validTime.test(time)) return { error: "Elige una fecha y hora válidas." };
  if (!note || note.length > 4000) return { error: "Escribe una nota de hasta 4.000 caracteres." };

  try {
    if (!prisma) throw new Error("Base de datos no disponible.");
    const link = await resolveCalendarLink(form);
    if (!link) return { error: "Revisa el cliente y el contacto seleccionados." };
    const plan = await planCalendarNotifications(prisma, form, link, false);
    const row = await prisma.calendarReminder.create({
      data: { ownerEmail: session.email.toLowerCase(), date, time, note, ...link, notificationTargets: plan.targets },
    });
    const reminder = reminderView(row);
    return { reminder, notices: await notifyCalendarActivity(reminder, "created", plan) };
  } catch (error) {
    return calendarError(error, "No se pudo guardar el recordatorio. Inténtalo de nuevo.");
  }
}

export async function bookCalendarZoomMeeting(form: FormData): Promise<ZoomBookingResult> {
  const session = await getCurrentAdminSession();
  if (!session) return { error: "Inicia sesión para agendar." };
  const platform = form.get("meetingPlatform") ?? "zoom";
  if (platform !== "zoom" && platform !== "meet") return { error: "Elige un canal de reunión válido." };
  const config = meetingCalendarConfig(platform);
  if (!config) return { error: "Falta conectar la cuenta de " + meetingPlatformLabel(platform) + "." };
  if (!prisma) return { error: "La base de datos no está disponible." };

  const date = form.get("date");
  const time = form.get("time");
  const requestId = form.get("bookingRequestId") ?? crypto.randomUUID();
  const rawTitle = form.get("title");
  const title = typeof rawTitle === "string" ? rawTitle.trim() : "";
  const duration = Number(form.get("duration"));
  if (typeof requestId !== "string" || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(requestId) ||
      typeof date !== "string" || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(date) ||
      typeof time !== "string" || !/^(09|1[0-9]):(00|30)$/.test(time) ||
      !title || title.length > 191 || ![15, 30, 40].includes(duration)) {
    return { error: "Revisa el horario, el título y la duración." };
  }
  const meetingDate = new Date(date + "T00:00:00Z");
  if (!parseCalendarDate(date) || !isFuture(date, time)) {
    return { error: "Elige una fecha y hora futuras." };
  }

  const ownerEmail = session.email.toLowerCase();
  try {
    const reason = readMeetingReason(form) ?? null;
    const agencyIds = readMeetingAgencies(form) ?? [];
    const link = await resolveCalendarLink(form);
    if (!link) return { error: "Revisa el cliente y el contacto seleccionados." };
    const plan = await planCalendarNotifications(prisma, form, link, true);
    const { recipient } = plan;
    await checkMeetingAgencies(prisma, agencyIds);
    const meeting = await prisma.calendarZoomMeeting.create({
      data: {
        id: requestId, ownerEmail, host: config.host, date: meetingDate, time, title, reason, duration, status: "pending",
        ...link, notificationTargets: plan.targets, agencies: { create: agencyIds.map((agencyId) => ({ agencyId })) },
      },
    });
    const zoom = await createCalendarMeeting(config, { id: requestId, date, time, title, duration });
    if (zoom.status === "rejected") {
      await prisma.calendarZoomMeeting.delete({ where: { id: meeting.id } });
      return { error: zoom.error };
    }
    if (zoom.status === "incomplete") return { error: zoom.error };
    if (zoom.status === "unknown") {
      return { error: "El proveedor no confirmó el resultado. Revisa las reuniones de la cuenta anfitriona antes de volver a agendar." };
    }
    const client = link.clientKey ? parseCommercialClientId(link.clientKey) : null;
    const clientMoved = await prisma.$transaction(async (tx) => {
      await tx.calendarZoomMeeting.update({
        where: { id: meeting.id },
        data: {
          zoomId: zoom.zoomId, joinUrl: zoom.joinUrl,
          ...(recipient ? { clientInvitationEmail: recipient.toLowerCase(), clientInvitationStatus: "PENDING" } : {}),
        },
      });
      if (!client || !link.clientKey) return false;
      await recordActions(tx,session.id,[{clientKey:link.clientKey,source:"Calendario",sourceId:meeting.id,title,summary:"Programó una reunión de " + meetingPlatformLabel(platform),
        details:{eventId:meeting.id,date,body:date+" · "+time}}]);
      return moveCrmStage(tx, {
        businessId: client.kind === "business" ? client.id : null,
        clientId: client.kind === "person" ? client.id : null,
      }, ["NEW", "SENDPULSE"], "CONTACTED", {
        actorEmail: ownerEmail,
        note: "Reunión de " + meetingPlatformLabel(platform) + " agendada desde el Calendario.",
      });
    });
    if (clientMoved) revalidatePath("/dashboard/clientes");
    const bookedMeeting = { id: meeting.id, date, time, title, reason, duration, agencyIds, ...link, joinUrl: zoom.joinUrl, notificationTargets: plan.targets };
    // Only the request that creates the reservation sends invitations.
    const { internalInvitation, ...delivery } = await inviteZoomMeetingAttendees(prisma, bookedMeeting, plan);
    return { meeting: { ...bookedMeeting, ...delivery }, internalInvitation, accessNotice: zoom.accessNotice };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const existing = await prisma.calendarZoomMeeting.findFirst({
        where: { id: requestId, ownerEmail }, include: { agencies: meetingAgencies },
      });
      if (existing?.joinUrl) {
        return { meeting: meetingView(existing, existing.joinUrl), existing: true };
      }
      return { error: "Esta solicitud está pendiente de confirmación. Revisa la reunión antes de volver a agendar." };
    }
    return calendarError(error, "No se pudo completar el registro. Revisa el calendario y el proveedor antes de volver a reservar.");
  }
}

function savedRecipient(
  current: CalendarLink & { notificationTargets?: unknown; clientInvitationEmail?: string | null },
  link: CalendarLink,
) {
  return current.clientKey === link.clientKey && current.contactId === link.contactId
    ? readCalendarNotificationTargets(current.notificationTargets, current.clientInvitationEmail).clientEmail : "";
}

function sameTargets(previous: unknown, targets: NotificationPlan["targets"]) {
  const saved = readCalendarNotificationTargets(previous);
  return saved.clientEmail === targets.clientEmail && saved.participantIds.join(",") === targets.participantIds.join(",");
}

export async function updateCalendarReminder(id: string, form: FormData) {
  const session = await getCurrentAdminSession();
  if (!session) return { error: "Inicia sesión para editar el recordatorio." };
  if (!prisma || !validActivityId(id)) return { error: "El recordatorio no está disponible." };
  const date = parseCalendarDate(form.get("date"));
  const time = form.get("time");
  const rawNote = form.get("note");
  const note = typeof rawNote === "string" ? rawNote.trim() : "";
  if (!date || typeof time !== "string" || (time && !validTime.test(time))) return { error: "Elige una fecha y hora válidas." };
  if (!note || note.length > 4000) return { error: "Escribe una nota de hasta 4.000 caracteres." };

  const where = { id, ownerEmail: session.email.toLowerCase() };
  try {
    const prior = await prisma.calendarReminder.findFirst({ where });
    if (!prior) return { error: "El recordatorio ya no está disponible." };
    const link = await resolveCalendarLink(form);
    if (!link) return { error: "Revisa el cliente y el contacto seleccionados." };
    const plan = await planCalendarNotifications(prisma, form, link, false, savedRecipient(prior, link));
    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM CalendarReminder WHERE id = ${id} AND ownerEmail = ${where.ownerEmail} FOR UPDATE`;
      const current = await tx.calendarReminder.findFirst({ where });
      if (!current) throw new CalendarInputError("El recordatorio ya no está disponible.");
      if (!time && current.time) throw new CalendarInputError("Elige una hora válida.");
      const changed = current.date.getTime() !== date.getTime() || current.time !== (time || null) || current.note !== note ||
        current.clientKey !== link.clientKey || current.contactId !== link.contactId || !sameTargets(current.notificationTargets, plan.targets);
      const row = changed ? await tx.calendarReminder.update({
        where, data: { date, time: time || null, note, ...link, notificationTargets: plan.targets },
      }) : current;
      return { reminder: reminderView(row), changed };
    });
    const notices = result.changed ? await notifyCalendarActivity(result.reminder, "updated", plan) : undefined;
    return { reminder: result.reminder, notices };
  } catch (error) {
    return calendarError(error, "No se pudo editar el recordatorio. Vuelve a intentarlo.");
  }
}

export async function updateCalendarZoomMeeting(id: string, form: FormData) {
  const session = await getCurrentAdminSession();
  if (!session) return { error: "Inicia sesión para editar la reunión." };
  if (!prisma || !validActivityId(id)) return { error: "La reunión no está disponible." };
  const date = form.get("date");
  const parsedDate = parseCalendarDate(date);
  const time = form.get("time");
  const rawTitle = form.get("title");
  const title = typeof rawTitle === "string" ? rawTitle.trim() : "";
  const duration = Number(form.get("duration"));
  if (typeof date !== "string" || !parsedDate || typeof time !== "string" || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time) ||
      !title || title.length > 191 || !Number.isInteger(duration) || duration < 1 || duration > 1440) {
    return { error: "Revisa el horario, el título y la duración." };
  }

  const where = { id, deletedAt: null, ownerEmail: session.email.toLowerCase() };
  try {
    const requestedReason = readMeetingReason(form);
    const requestedAgencies = readMeetingAgencies(form);
    const prior = await prisma.calendarZoomMeeting.findFirst({ where });
    if (!prior?.joinUrl) return { error: "La reunión ya no está disponible." };
    const link = await resolveCalendarLink(form);
    if (!link) return { error: "Revisa el cliente y el contacto seleccionados." };
    const plan = await planCalendarNotifications(prisma, form, link, true, savedRecipient(prior, link));
    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM CalendarZoomMeeting WHERE id = ${id} AND ownerEmail = ${where.ownerEmail} FOR UPDATE`;
      const current = await tx.calendarZoomMeeting.findFirst({ where, include: { agencies: meetingAgencies } });
      if (!current?.joinUrl) throw new CalendarInputError("La reunión ya no está disponible.");
      const moved = current.date.getTime() !== parsedDate.getTime() || current.time !== time;
      if (moved && !isFuture(date, time)) throw new CalendarInputError("Elige una fecha y hora futuras.");
      const changedInZoom = moved || current.title !== title || current.duration !== duration;
      const associationChanged = !sameCalendarLink(current, link);
      const targetsChanged = !sameTargets(current.notificationTargets, plan.targets);
      const changedForClient = changedInZoom || associationChanged || targetsChanged;
      const reason = requestedReason === undefined ? current.reason : requestedReason;
      const previousAgencies = new Set(current.agencies.map(({ agencyId }) => agencyId));
      const addedAgencies = requestedAgencies?.filter((agencyId) => !previousAgencies.has(agencyId)) ?? [];
      const agenciesChanged = Boolean(requestedAgencies && (addedAgencies.length || previousAgencies.size !== requestedAgencies.length));
      const scheduleDetailsChanged = changedForClient || reason !== current.reason;
      const changed = scheduleDetailsChanged || agenciesChanged;
      if (!changed) return { meeting: meetingView(current, current.joinUrl), changed, changedForClient };
      await checkMeetingAgencies(tx, addedAgencies);
      const requestId = crypto.randomUUID();
      const authorName = await activityNoteAuthorName(tx, session.id);
      const changes = [
        ...(associationChanged ? await meetingLinkHistory(tx, current, link) : []),
        current.title !== title && `Título: ${current.title} → ${title}.`,
        moved && `Fecha y hora: ${current.date.toISOString().slice(0, 10)} ${current.time} → ${date} ${time}.`,
        current.duration !== duration && `Duración: ${current.duration} → ${duration} min.`,
        reason !== current.reason && "Motivo interno actualizado.",
        agenciesChanged && "Agencias actualizadas.",
        targetsChanged && "Destinatarios o participantes actualizados.",
      ].filter(Boolean).join("\n");
      await tx.calendarZoomMeetingChange.create({ data: { meetingId: id, requestId, authorName, content: changes } });
      // The transaction restores the previous schedule if Zoom rejects the change.
      const row = await tx.calendarZoomMeeting.update({
        where,
        data: {
          date: parsedDate, time, title, reason, duration, ...link, notificationTargets: plan.targets, agendaVersion: requestId,
          ...(associationChanged && clearClientInvitation),
          ...(agenciesChanged && requestedAgencies && { agencies: {
            deleteMany: { agencyId: { notIn: requestedAgencies } },
            create: addedAgencies.map((agencyId) => ({ agencyId })),
          } }),
        },
        include: { agencies: meetingAgencies },
      });
      if (changedInZoom) {
        const config = existingMeetingCalendarConfig(current.host);
        if (!config || !current.zoomId) throw new CalendarInputError("Conecta la cuenta anfitriona para editar esta reunión.");
        const remote = await updateCalendarMeeting(config, current.zoomId, { title, duration, date, time }, moved);
        if (remote.error) throw new CalendarInputError(remote.error);
      }
      return { meeting: meetingView(row, current.joinUrl), changed: scheduleDetailsChanged, changedForClient };
    }, { timeout: 30_000 });
    const notices = result.changed ? await notifyCalendarActivity(result.meeting, "updated", plan, { notifyClient: result.changedForClient }) : undefined;
    return { meeting: result.meeting, notices };
  } catch (error) {
    return calendarError(error, "No se pudo editar la reunión. Vuelve a intentarlo.");
  }
}
