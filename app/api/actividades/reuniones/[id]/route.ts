import type { CalendarZoomMeeting } from "@prisma/client";
import { z } from "zod";

import { getCurrentAdminSession } from "@/lib/auth";
import { CalendarInputError, notifyCalendarActivity, type NotificationPlan } from "@/lib/calendar-activity-notifications";
import { calendarMinuteInChile } from "@/lib/calendar-slots";
import { readCalendarNotificationTargets } from "@/lib/calendar-notification-targets";
import { parseCommercialClientId } from "@/lib/clients/commercial-clients";
import { recordCalendarArchive } from "@/lib/clients/crm-history";
import { prisma } from "@/lib/db";
import { listAssignableExecutives } from "@/lib/executives/repository";
import { getExecutiveDisplayName } from "@/lib/executives/types";
import { activityStatusLabels, activityStatuses, activityTime, meetingArchiveCancelsZoom, meetingHasEnded, parseActivityTime } from "@/lib/work-activities/calendar";
import { createCalendarMeeting, deleteCalendarMeeting, updateCalendarMeeting, existingMeetingCalendarConfig } from "@/lib/meeting-calendar";

const headers = { "Cache-Control": "private, no-store" };
const changeInput = z.object({
  version: z.string().max(36),
  requestId: z.uuid(),
  status: z.enum(activityStatuses).optional(),
  archived: z.boolean().optional(),
  schedule: z.object({ start: z.string().length(16), end: z.string().length(16) }).optional(),
  recipients: z.array(z.string().max(191)).max(51).default([]),
}).refine(({ status, schedule, archived }) => archived === undefined ? Boolean(status || schedule) : !status && !schedule);

type Db = NonNullable<typeof prisma>;
type MeetingRoute = { params: Promise<{ id: string }> };

async function notificationOptions(db: Db, meeting: CalendarZoomMeeting) {
  const targets = readCalendarNotificationTargets(meeting.notificationTargets, meeting.clientInvitationEmail);
  const linked = meeting.clientKey ? parseCommercialClientId(meeting.clientKey) : null;
  const contactId = meeting.contactId ?? (linked?.kind === "person" ? linked.id : null);
  const [contact, staff] = await Promise.all([
    contactId ? db.client.findUnique({ where: { id: contactId, deletedAt: null }, select: { email: true } }) : null,
    listAssignableExecutives(),
  ]);
  const customerEmails = [targets.clientEmail, meeting.clientInvitationEmail, contact?.email]
    .flatMap((email) => email && z.email().safeParse(email.trim()).success ? [email.trim().toLowerCase()] : []);
  const executives = staff.filter(({ id, email }) => targets.participantIds.includes(id) || email.toLowerCase() === meeting.ownerEmail.toLowerCase());
  const options = executives.map((executive) => ({
    id: executive.id, label: getExecutiveDisplayName(executive), email: executive.email.trim().toLowerCase(),
  }));
  if (customerEmails[0]) options.unshift({ id: "client", label: "Cliente", email: customerEmails[0] });
  return { options, targets, customerEmails };
}

export async function GET(_request: Request, { params }: MeetingRoute) {
  const session = await getCurrentAdminSession();
  if (!session) return Response.json({ error: "Inicia sesión para consultar la reunión." }, { status: 401, headers });
  if (!prisma) return Response.json({ error: "Base de datos no disponible." }, { status: 503, headers });
  const { id } = await params;
  const meeting = await prisma.calendarZoomMeeting.findUnique({ where: { id } });
  const owner = meeting?.ownerEmail.toLowerCase() === session.email.toLowerCase();
  if (!meeting || (!owner && session.role !== "ADMIN")) {
    return Response.json({ error: "La reunión no está disponible." }, { status: 404, headers });
  }
  const [history, notifications] = await Promise.all([
    prisma.calendarZoomMeetingChange.findMany({ where: { meetingId: id }, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { id: true, content: true, authorName: true, createdAt: true } }),
    notificationOptions(prisma, meeting),
  ]);
  return Response.json({ history, recipients: notifications.options }, { headers });
}

function currentStart(meeting: CalendarZoomMeeting) {
  return activityTime(meeting.date).slice(0, 10) + "T" + meeting.time;
}

function meetingSchedule(meeting: CalendarZoomMeeting, schedule: z.infer<typeof changeInput>["schedule"]) {
  const oldStart = currentStart(meeting);
  const oldEnd = activityTime(new Date(parseActivityTime(oldStart)!.getTime() + meeting.duration * 60_000));
  const { start, end } = schedule ?? { start: oldStart, end: oldEnd };
  const startAt = parseActivityTime(start);
  const endAt = parseActivityTime(end);
  const duration = startAt && endAt ? (endAt.getTime() - startAt.getTime()) / 60_000 : 0;
  if (duration < 1 || duration > 1440) throw new CalendarInputError("Elige una duración entre 1 minuto y 24 horas.");
  return { oldStart, oldEnd, start, end, duration, date: start.slice(0, 10), time: start.slice(11),
    changed: start !== oldStart || end !== oldEnd };
}

export async function PATCH(request: Request, { params }: MeetingRoute) {
  const session = await getCurrentAdminSession();
  if (!session) return Response.json({ error: "Inicia sesión para cambiar la reunión." }, { status: 401, headers });
  if (!prisma) return Response.json({ error: "Base de datos no disponible." }, { status: 503, headers });
  const input = changeInput.safeParse(await request.json().catch(() => null));
  if (!input.success) return Response.json({ error: "Revisa el cambio de la reunión." }, { status: 400, headers });
  const { id } = await params;
  const ownerEmail = session.email.toLowerCase();
  const where = { id, ...(session.role !== "ADMIN" && { ownerEmail }) };
  const { version, requestId, recipients, archived } = input.data;

  try {
    const prior = await prisma.calendarZoomMeeting.findFirst({ where });
    if (!prior) return Response.json({ error: "La reunión no está disponible." }, { status: 404, headers });
    const [notification, author] = await Promise.all([
      recipients.length ? notificationOptions(prisma, prior) : null,
      prisma.user.findUnique({ where: { id: session.id }, select: { firstName: true, lastName: true } }),
    ]);
    const selected = new Set(recipients);
    const people = notification?.options.filter(({ id }) => selected.has(id)) ?? [];
    if (people.length !== selected.size) throw new CalendarInputError("Revisa a quién quieres notificar.");
    const plan: NotificationPlan | null = notification && {
      targets: notification.targets,
      recipient: people.find(({ id }) => id === "client")?.email ?? "",
      executiveEmails: people.filter(({ id }) => id !== "client").map(({ email }) => email),
      copy: "",
      clientEmails: new Set(notification.customerEmails),
    };
    const authorName = [author?.firstName, author?.lastName].filter(Boolean).join(" ") || session.email;

    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM CalendarZoomMeeting WHERE id = ${id} FOR UPDATE`;
      const meeting = await tx.calendarZoomMeeting.findFirst({ where });
      if (!meeting) throw new CalendarInputError("La reunión ya no está disponible.");
      const priorChange = await tx.calendarZoomMeetingChange.findUnique({ where: { meetingId_requestId: { meetingId: id, requestId } } });
      if (priorChange) return { meeting };
      if ((meeting.agendaVersion ?? "initial") !== version) {
        throw new CalendarInputError("La reunión cambió. Actualiza la agenda antes de volver a intentarlo.");
      }
      const isArchived = Boolean(meeting.deletedAt);
      if (isArchived && archived === undefined) throw new CalendarInputError("Recupera la reunión antes de editarla.");
      const archiveChanged = archived !== undefined && archived !== isArchived;
      const schedule = meetingSchedule(meeting, input.data.schedule);
      const now = new Date();
      const archiveCancels = archiveChanged && archived &&
        meetingArchiveCancelsZoom({ end: schedule.oldEnd, status: meeting.status }, now);
      const status = archiveCancels ? "cancelled" : input.data.status ?? meeting.status;
      if (!schedule.changed && status === meeting.status && !archiveChanged) return { meeting };
      if (schedule.changed && status === "cancelled") throw new CalendarInputError("Reactiva la reunión para cambiar el horario.");
      const cancelling = status === "cancelled";
      const historicalStatus = !schedule.changed && meetingHasEnded(schedule.oldEnd, now);
      const cancelZoom = cancelling && !historicalStatus && (!archiveChanged || Boolean(archiveCancels));
      const rebooking = !archiveChanged && !historicalStatus && !meeting.joinUrl && !cancelling &&
        (status === "pending" || status === "confirmed" || schedule.changed);
      if ((schedule.changed || rebooking) && schedule.start <= activityTime(new Date(calendarMinuteInChile(now)))) {
        throw new CalendarInputError("Elige una fecha y hora futuras.");
      }
      const reservesSlot = !archived && !cancelling && !historicalStatus && (status !== "completed" || Boolean(meeting.joinUrl) || rebooking);
      if (plan && !cancelZoom && !rebooking && !schedule.changed) throw new CalendarInputError("Este cambio de estado se registra internamente.");

      // The transaction restores the previous schedule if Zoom rejects the change.
      let changed = await tx.calendarZoomMeeting.update({ where, data: {
        status, agendaVersion: requestId, slotReservation: reservesSlot ? true : null,
        date: new Date(schedule.date + "T00:00:00Z"), time: schedule.time, duration: schedule.duration,
        ...(archiveChanged && { deletedAt: archived ? now : null }),
        ...(cancelZoom && { zoomId: null, joinUrl: null }),
      } });
      const content = [
        archiveChanged && (archived ? "Reunión movida a la papelera." : "Reunión recuperada en el calendario."),
        status !== meeting.status && `Estado: ${activityStatusLabels[meeting.status]} → ${activityStatusLabels[status]}.`,
        schedule.changed && `Horario anterior: ${schedule.oldStart.replace("T", " ")}–${schedule.oldEnd.replace("T", " ")}\nNuevo horario: ${schedule.start.replace("T", " ")}–${schedule.end.replace("T", " ")}`,
        (cancelZoom || rebooking || schedule.changed) && (people.length ? `Aviso solicitado para ${people.map(({ label }) => label).join(", ")}.` : "Sin notificaciones."),
      ].filter(Boolean).join("\n");
      await tx.calendarZoomMeetingChange.create({ data: { meetingId: id, requestId, authorName, content } });
      if (archiveChanged && archived !== undefined) {
        await recordCalendarArchive(tx, {
          clientKey: meeting.clientKey, kind: "meeting", title: meeting.title, start: schedule.oldStart,
          archived, actorEmail: session.email,
        });
      }
      let accessNotice: string | undefined;
      if ((cancelZoom && meeting.zoomId) || rebooking || schedule.changed) {
        const config = existingMeetingCalendarConfig(meeting.host);
        if (!config) throw new CalendarInputError("Conecta la cuenta anfitriona para guardar este cambio.");
        if (rebooking) {
          const remote = await createCalendarMeeting(config, { ...schedule, id: requestId, title: meeting.title });
          if (remote.status !== "created") {
            throw new CalendarInputError(remote.status !== "unknown" ? remote.error
              : "El proveedor no confirmó la reactivación. Revisa la cuenta anfitriona antes de volver a intentarlo.");
          }
          accessNotice = remote.accessNotice;
          changed = await tx.calendarZoomMeeting.update({ where, data: { zoomId: remote.zoomId, joinUrl: remote.joinUrl } });
        } else {
          if (!meeting.zoomId) throw new CalendarInputError("La reunión no tiene un identificador en el proveedor.");
          const remote = cancelZoom ? await deleteCalendarMeeting(config, meeting.zoomId, meeting.joinUrl ?? "")
            : await updateCalendarMeeting(config, meeting.zoomId, {
              title: meeting.title, duration: schedule.duration,
              date: schedule.date, time: schedule.time,
            }, schedule.start !== schedule.oldStart);
          if (remote.error) throw new CalendarInputError(remote.error);
        }
      } else if (cancelZoom && meeting.joinUrl) {
        throw new CalendarInputError("La reunión no tiene un identificador en el proveedor.");
      }
      return { meeting: changed, accessNotice, noticeKind: cancelZoom ? "deleted" as const : schedule.changed || rebooking ? "updated" as const : undefined };
    }, { timeout: 30_000 });

    const { meeting, noticeKind } = result;
    const { title, reason, duration, time, joinUrl, status, agendaVersion } = meeting;
    const date = activityTime(meeting.date).slice(0, 10);
    const start = currentStart(meeting);
    const end = activityTime(new Date(parseActivityTime(start)!.getTime() + duration * 60_000));
    const notices = noticeKind && plan ? await notifyCalendarActivity({
      id, title, date, time, duration, reason, joinUrl: joinUrl ?? "", clientKey: meeting.clientKey, contactId: meeting.contactId,
    }, noticeKind, plan) : undefined;
    return Response.json({ start, end, status, version: agendaVersion ?? "initial", joinUrl, notices, accessNotice: result.accessNotice }, { headers });
  } catch (error) {
    if (error instanceof CalendarInputError) return Response.json({ error: error.message }, { status: 400, headers });
    console.error("[smartpro:agenda:reuniones]", error);
    return Response.json({ error: "No se pudo guardar el cambio de la reunión." }, { status: 500, headers });
  }
}
