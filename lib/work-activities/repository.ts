import { meetingLinkLabel } from "../meeting-platform";
import { auditActivity } from "../tracking/audit";
import { briefingEvents } from "../tracking/briefing-events";
import { briefHref } from "../tracking/briefings";
import { Prisma } from "@prisma/client";
import { z } from "zod";

import { readCalendarNotificationTargets } from "../calendar-notification-targets";
import { parseCalendarDate } from "../calendar-slots";
import { parseCommercialClientId } from "../clients/commercial-clients";
import { recordCalendarArchive } from "../clients/crm-history";
import { prisma } from "../db";
import { listAssignableExecutives } from "../executives/repository";
import {
  activityCategories, activityStatuses, activityStatusOf, activityTime, addActivityDays, parseActivityTime,
  type ActivityChoice, type ActivityEvent, type ActivityStatus, type ActivityTypeChoice,
} from "./calendar";

const activitySelect = {
  id: true, title: true, startAt: true, endAt: true, typeId: true, clientKey: true, updatedAt: true, pending: true, status: true,
  assignments: { select: { userId: true }, orderBy: { userId: "asc" } },
  agencies: { select: { agencyId: true } },
} as const satisfies Prisma.WorkActivitySelect;
const activityTypeSelect = { id: true, name: true, category: true } as const satisfies Prisma.WorkActivityTypeSelect;
const activityCategory = z.enum(activityCategories);
const activityStatus = z.enum(activityStatuses);
const existingActivityId = z.string().min(1).max(191);
const newActivityId = z.uuid();
type ActivityRow = Prisma.WorkActivityGetPayload<{ select: typeof activitySelect }>;

export const activityWrite = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("type"), name: z.string().trim().min(1).max(80), category: activityCategory.default("other") }),
  z.object({
    kind: z.literal("activity"), id: existingActivityId, version: z.iso.datetime().nullable(),
    title: z.string().trim().min(1).max(160),
    start: z.string(), end: z.string(), typeId: z.string().max(191).nullable(),
    clientKey: z.string().max(191).nullable(), assigneeIds: z.array(z.string().min(1).max(191)).min(1),
    agencyIds: z.array(z.string().min(1).max(64)).optional(), status: activityStatus.optional(), pending: z.boolean().optional(),
    scheduleChangeRequestId: z.uuid().optional(),
  }).refine(({ id, version }) => version !== null || newActivityId.safeParse(id).success, { path: ["id"] }),
]);

export const activityArchive = z.object({
  id: existingActivityId, version: z.iso.datetime(), archived: z.boolean(),
});

export const activityConfirm = z.object({
  action: z.literal("confirm"), id: existingActivityId, version: z.iso.datetime(),
});

export const activityStatusUpdate = z.object({
  action: z.literal("status"), id: existingActivityId, version: z.iso.datetime(), status: activityStatus,
});

export const activityReschedule = z.object({
  action: z.literal("reschedule"), id: existingActivityId, version: z.iso.datetime(),
  start: z.string().length(16), end: z.string().length(16), requestId: z.uuid(),
});

type ActivityInput = Extract<z.infer<typeof activityWrite>, { kind: "activity" }>;

export class WorkActivityError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

function db() {
  if (!prisma) throw new Error("Base de datos no disponible.");
  return prisma;
}

function asEvent(row: ActivityRow): ActivityEvent {
  const status = activityStatusOf(row);
  return {
    id: row.id, kind: "activity", title: row.title, start: activityTime(row.startAt), end: activityTime(row.endAt),
    typeId: row.typeId, clientKey: row.clientKey, version: row.updatedAt.toISOString(), status, pending: status === "pending",
    assigneeIds: row.assignments.map(({ userId }) => userId),
    agencyIds: row.agencies.map(({ agencyId }) => agencyId).sort(),
  };
}

function asActivityType(row: Prisma.WorkActivityTypeGetPayload<{ select: typeof activityTypeSelect }>): ActivityTypeChoice {
  return { ...row, category: activityCategory.catch("other").parse(row.category) };
}

export async function listWorkActivityTypes(): Promise<ActivityTypeChoice[]> {
  const rows = await db().workActivityType.findMany({ orderBy: { name: "asc" }, select: activityTypeSelect });
  return rows.map(asActivityType);
}

export async function listWorkActivityAgencies(): Promise<ActivityChoice[]> {
  const rows = await db().agency.findMany({
    select: { id: true, brandName: true, active: true },
    orderBy: [{ active: "desc" }, { brandName: "asc" }],
  });
  return rows.map(({ id, brandName, active }) => ({ id, name: brandName, active }));
}

export async function listArchivedWorkActivities(startAt: Date, endAt: Date): Promise<ActivityEvent[]> {
  const activities = await db().workActivity.findMany({
    where: { deletedAt: { not: null }, startAt: { lt: endAt }, endAt: { gt: startAt } },
    select: activitySelect, orderBy: [{ deletedAt: "desc" }, { id: "asc" }],
  });
  return activities.map(asEvent);
}

export async function listWorkActivityEvents(
  startAt: Date, endAt: Date, viewer?: { email: string; role: "ADMIN" | "EXECUTIVE" }, archived = false,
): Promise<ActivityEvent[]> {
  const database = db();
  const meetingStart = parseCalendarDate(addActivityDays(activityTime(startAt).slice(0, 10), -1))!;
  const [activities, meetings, staff, briefs] = await Promise.all([
    archived ? listArchivedWorkActivities(startAt, endAt) : database.workActivity.findMany({
      where: { deletedAt: null, startAt: { lt: endAt }, endAt: { gt: startAt } },
      select: activitySelect, orderBy: [{ startAt: "asc" }, { id: "asc" }],
    }).then((rows) => rows.map(asEvent)),
    viewer ? database.calendarZoomMeeting.findMany({
      where: {
        deletedAt: archived ? { not: null } : null,
        OR: [{ joinUrl: { not: null } }, { agendaVersion: { not: null } }],
        date: { gte: meetingStart, lte: endAt },
        ...(archived && viewer.role !== "ADMIN" && { ownerEmail: viewer.email.toLowerCase() }),
      },
      select: {
        id: true, title: true, date: true, time: true, duration: true, ownerEmail: true, notificationTargets: true,
        clientKey: true, contactId: true, reason: true, joinUrl: true, status: true, agendaVersion: true,
        briefing: { select: { id: true, clientKey: true, projectId: true } },
        agencies: { select: { agencyId: true } },
      },
      orderBy: [{ date: "asc" }, { time: "asc" }],
    }) : [],
    viewer ? listAssignableExecutives() : [],
    viewer && !archived ? briefingEvents(database, startAt, endAt, viewer) : { events: [], canSee: () => false },
  ]);
  const staffIds = new Set(staff.map(({ id }) => id));
  const byEmail = new Map(staff.map(({ email, id }) => [email.toLowerCase(), id]));
  return [...activities, ...briefs.events, ...meetings.flatMap<ActivityEvent>((meeting) => {
    const start = parseActivityTime(activityTime(meeting.date).slice(0, 10) + "T" + meeting.time);
    if (!start || meeting.duration <= 0 || !viewer) return [];
    const end = new Date(start.getTime() + meeting.duration * 60_000);
    if (end <= startAt || start >= endAt) return [];
    const ownerEmail = meeting.ownerEmail.toLowerCase();
    const owner = byEmail.get(ownerEmail);
    const { participantIds } = readCalendarNotificationTargets(meeting.notificationTargets);
    const assigneeIds = [...new Set([...participantIds.filter((id) => staffIds.has(id)), ...(owner ? [owner] : [])])];
    const canEdit = ownerEmail === viewer.email.toLowerCase();
    const canView = canEdit || viewer.role === "ADMIN";
    const linked = meeting.briefing && meeting.clientKey === meeting.briefing.clientKey && briefs.canSee(meeting.briefing)
      ? meeting.briefing : null;
    if (!canView && !linked && (assigneeIds.length === 0 || !meeting.joinUrl)) return [];
    return [{
      id: meeting.id, kind: "meeting", title: canView || linked ? meeting.title : "Horario ocupado",
      start: activityTime(start), end: activityTime(end), assigneeIds,
      ...(linked && {
        clientKey: linked.clientKey, status: meeting.status,
        briefing: { href: briefHref(linked.clientKey, linked.id), modality: meetingLinkLabel(meeting.joinUrl), status: "" },
      }),
      ...(canView && { status: meeting.status, version: meeting.agendaVersion ?? "initial",
        agencyIds: meeting.agencies.map(({ agencyId }) => agencyId).sort(),
        clientKey: meeting.clientKey, contactId: meeting.contactId, meeting: { joinUrl: meeting.joinUrl, reason: meeting.reason, canEdit, canReschedule: canView } }),
    }];
  })];
}

function nextActivityVersion(version: Date) {
  return new Date(Math.max(Date.now(), version.getTime() + 1));
}

export async function lockActiveWorkActivity(tx: Prisma.TransactionClient, id: string, unavailable?: WorkActivityError) {
  const active = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM WorkActivity WHERE id = ${id} AND deletedAt IS NULL FOR UPDATE
  `;
  if (!active.length) throw unavailable ?? new WorkActivityError("La actividad ya no está disponible.", 404);
}

export async function activityNoteAuthorName(tx: Prisma.TransactionClient, authorId: string) {
  const author = await tx.user.findUnique({
    where: { id: authorId, status: "ACTIVE", deletedAt: null, role: { in: ["ADMIN", "EXECUTIVE"] } },
    select: { firstName: true, lastName: true },
  });
  if (!author) throw new WorkActivityError("Tu sesión de ejecutivo ya no está activa.", 401);
  return [author.firstName.trim(), author.lastName?.trim()].filter(Boolean).join(" ").slice(0, 191) || "Equipo SmartPro";
}

const scheduleChangeTitle = "Cambio de horario";
type ActivityNoteKey = { activityId: string; authorId: string; requestId: string };

function scheduleRangeLabel(start: string, end: string) {
  const label = (date: string) => `${date.slice(0, 10).split("-").reverse().join("-")} ${date.slice(11)}`;
  return `${label(start)} a ${label(end)}`;
}

async function savedScheduleRequest(tx: Prisma.TransactionClient, key: ActivityNoteKey, newRange: string) {
  const previous = await tx.workActivityNote.findUnique({
    where: { activityId_authorId_requestId: key }, select: { content: true },
  });
  if (previous && (!previous.content.startsWith(`${scheduleChangeTitle}\n`) || !previous.content.endsWith(`\n${newRange}`))) {
    throw new WorkActivityError("Usa una nueva solicitud para cambiar el horario.", 409);
  }
  return Boolean(previous);
}

function activityScheduleNote(current: ActivityRow, newRange: string) {
  const previousRange = `Horario anterior: ${scheduleRangeLabel(activityTime(current.startAt), activityTime(current.endAt))}`;
  return `${scheduleChangeTitle}\n${previousRange}\n${newRange}`;
}

export async function rescheduleWorkActivity(input: z.infer<typeof activityReschedule>, authorId: string): Promise<ActivityEvent> {
  const startAt = parseActivityTime(input.start);
  const endAt = parseActivityTime(input.end);
  if (!startAt || !endAt || endAt <= startAt) throw new WorkActivityError("El término debe ser posterior al inicio.");
  const version = new Date(input.version);
  const newRange = `Nuevo horario: ${scheduleRangeLabel(input.start, input.end)}`;

  return db().$transaction(async (tx) => {
    // Serialize retry detection and preserve the exact schedule before the edit.
    await lockActiveWorkActivity(tx, input.id);
    const authorName = await activityNoteAuthorName(tx, authorId);
    const current = await tx.workActivity.findUniqueOrThrow({ where: { id: input.id }, select: activitySelect });
    const key = { activityId: input.id, authorId, requestId: input.requestId };
    if (await savedScheduleRequest(tx, key, newRange)) return asEvent(current);
    if (current.updatedAt.getTime() !== version.getTime()) {
      throw new WorkActivityError("La actividad cambió. Actualiza la agenda y vuelve a intentarlo.", 409);
    }
    if (current.startAt.getTime() === startAt.getTime() && current.endAt.getTime() === endAt.getTime()) return asEvent(current);

    const updated = await tx.workActivity.update({
      where: { id: input.id }, data: { startAt, endAt, updatedAt: nextActivityVersion(version) }, select: activitySelect,
    });
    await tx.workActivityNote.create({ data: { ...key, authorName, content: activityScheduleNote(current, newRange) } });
    await auditActivity(tx,authorId,updated,current);
    return asEvent(updated);
  });
}

function statusFields(status: ActivityStatus) {
  return { status, pending: status === "pending" };
}

export async function setWorkActivityStatus({ id, version, status }: z.infer<typeof activityStatusUpdate>, authorId?:string): Promise<ActivityEvent> {
  const expectedVersion = new Date(version);
  const stale = new WorkActivityError("La actividad cambió. Vuelve a abrirla para actualizar el estado.", 409);
  return db().$transaction(async (tx) => {
    await lockActiveWorkActivity(tx, id, stale);
    const current = await tx.workActivity.findUniqueOrThrow({ where: { id }, select: activitySelect });
    if (activityStatusOf(current) === status) return asEvent(current);
    if (current.updatedAt.getTime() !== expectedVersion.getTime()) {
      throw stale;
    }
    const updated = await tx.workActivity.update({
      where: { id }, data: { ...statusFields(status), updatedAt: nextActivityVersion(expectedVersion) }, select: activitySelect,
    });
    await auditActivity(tx,authorId,updated,current);
    return asEvent(updated);
  });
}

export function confirmWorkActivity({ id, version }: z.infer<typeof activityConfirm>, authorId?:string) {
  return setWorkActivityStatus({ action: "status", id, version, status: "confirmed" },authorId);
}

export async function setWorkActivityArchive({ id, version, archived }: z.infer<typeof activityArchive>, actorEmail: string) {
  const currentVersion = new Date(version);
  const updatedAt = nextActivityVersion(currentVersion);
  await db().$transaction(async (tx) => {
    const result = await tx.workActivity.updateMany({
      where: { id, updatedAt: currentVersion, deletedAt: archived ? null : { not: null } },
      data: { deletedAt: archived ? updatedAt : null, updatedAt },
    });
    if (!result.count) throw new WorkActivityError("La actividad cambió. Actualiza la agenda y vuelve a intentarlo.", 409);
    const { title, startAt, clientKey } = await tx.workActivity.findUniqueOrThrow({
      where: { id }, select: { title: true, startAt: true, clientKey: true },
    });
    await recordCalendarArchive(tx, { kind: "activity", title, start: activityTime(startAt), clientKey, archived, actorEmail });
  });
}

async function checkClient(tx: Prisma.TransactionClient, key: string) {
  const client = parseCommercialClientId(key);
  if (!client) return false;
  return client.kind === "business"
    ? Boolean(await tx.business.findFirst({ where: { id: client.id, deletedAt: null }, select: { id: true } }))
    : Boolean(await tx.client.findFirst({ where: { id: client.id, deletedAt: null, businessId: null }, select: { id: true } }));
}

async function checkAgencies(tx: Prisma.TransactionClient, ids: string[]) {
  if (ids.length && await tx.agency.count({ where: { id: { in: ids }, active: true } }) !== ids.length) {
    throw new WorkActivityError("Selecciona agencias activas.");
  }
}

function matchesSavedFields(row: ActivityRow, input: ActivityInput, assigneeIds: string[], agencyIds: string[]) {
  const event = asEvent(row);
  const status = requestedStatus(input);
  return event.title === input.title && event.start === input.start && event.end === input.end &&
    event.typeId === input.typeId && event.clientKey === input.clientKey && event.assigneeIds.join() === assigneeIds.join() &&
    (!input.agencyIds || event.agencyIds?.join() === agencyIds.join()) &&
    (status ? event.status === status : Boolean(input.version) || event.status === "confirmed");
}

function requestedStatus(input: ActivityInput): ActivityStatus | undefined {
  return input.status ?? (input.pending === undefined ? undefined : activityStatusOf(input));
}

export async function saveWorkActivity(input: z.infer<typeof activityWrite>, authorId?: string) {
  const database = db();
  if (input.kind === "type") {
    const name = input.name.replace(/\s+/g, " ");
    try {
      const row = await database.workActivityType.create({ data: { name, category: input.category }, select: activityTypeSelect });
      return { type: asActivityType(row) };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const row = await database.workActivityType.findUniqueOrThrow({ where: { name }, select: activityTypeSelect });
        return { type: asActivityType(row) };
      }
      throw error;
    }
  }
  const startAt = parseActivityTime(input.start);
  const endAt = parseActivityTime(input.end);
  if (!startAt || !endAt || endAt <= startAt) throw new WorkActivityError("El término debe ser posterior al inicio.");
  const assigneeIds = [...new Set(input.assigneeIds)].sort();
  const agencyIds = [...new Set(input.agencyIds ?? [])].sort();
  if (!input.version && agencyIds.length === 0) throw new WorkActivityError("Selecciona al menos una agencia.");
  const status = requestedStatus(input);
  const data = {
    title: input.title, startAt, endAt, typeId: input.typeId, clientKey: input.clientKey,
    ...(status ? statusFields(status) : {}),
  };
  try {
    const row = await database.$transaction(async (tx) => {
      const version = input.version ? new Date(input.version) : null;
      let prior:ActivityRow|undefined;
      let note: Prisma.WorkActivityNoteUncheckedCreateInput | undefined;
      if (version) {
        const stale = new WorkActivityError("Esta actividad cambió. Cierra el formulario y vuelve a abrirla.", 409);
        await lockActiveWorkActivity(tx, input.id, stale);
        const current = await tx.workActivity.findUniqueOrThrow({ where: { id: input.id }, select: activitySelect });
        prior=current;
        const key = input.scheduleChangeRequestId && authorId
          ? { activityId: input.id, authorId, requestId: input.scheduleChangeRequestId }
          : null;
        const newRange = `Nuevo horario: ${scheduleRangeLabel(input.start, input.end)}`;
        if (key && await savedScheduleRequest(tx, key, newRange)) {
          if (!matchesSavedFields(current, input, assigneeIds, agencyIds)) throw stale;
          return current;
        }
        if (current.updatedAt.getTime() !== version.getTime()) throw stale;
        if (current.startAt.getTime() !== startAt.getTime() || current.endAt.getTime() !== endAt.getTime()) {
          if (!key) throw new WorkActivityError("Confirma el cambio de horario antes de guardar la actividad.", 409);
          const authorName = await activityNoteAuthorName(tx, key.authorId);
          note = { ...key, authorName, content: activityScheduleNote(current, newRange) };
        }
      }
      const validStaff = await tx.user.count({ where: {
        id: { in: assigneeIds }, role: { in: ["ADMIN", "EXECUTIVE"] }, status: "ACTIVE", deletedAt: null,
      } });
      if (validStaff !== assigneeIds.length) throw new WorkActivityError("Selecciona ejecutivos activos.");
      if (input.clientKey && !await checkClient(tx, input.clientKey)) throw new WorkActivityError("El cliente ya no está disponible.");
      if (input.typeId && !await tx.workActivityType.findUnique({ where: { id: input.typeId }, select: { id: true } })) {
        throw new WorkActivityError("El tipo de actividad ya no está disponible.");
      }
      if (!version) {
        await checkAgencies(tx, agencyIds);
        const created=await tx.workActivity.create({
          data: {
            ...data, id: input.id,
            assignments: { create: assigneeIds.map((userId) => ({ userId })) },
            agencies: { create: agencyIds.map((agencyId) => ({ agencyId })) },
          },
          select: activitySelect,
        });
        await auditActivity(tx,authorId,created);
        return created;
      }
      await tx.workActivity.update({
        where: { id: input.id },
        data: { ...data, updatedAt: nextActivityVersion(version) },
      });
      if (input.agencyIds) {
        const existing = await tx.workActivityAgency.findMany({ where: { activityId: input.id }, select: { agencyId: true } });
        if (existing.length && !agencyIds.length) throw new WorkActivityError("Selecciona al menos una agencia.");
        const existingIds = new Set(existing.map(({ agencyId }) => agencyId));
        const added = agencyIds.filter((agencyId) => !existingIds.has(agencyId));
        await checkAgencies(tx, added);
        await tx.workActivityAgency.deleteMany({ where: { activityId: input.id, agencyId: { notIn: agencyIds } } });
        if (added.length) {
          await tx.workActivityAgency.createMany({ data: added.map((agencyId) => ({ activityId: input.id, agencyId })) });
        }
      }
      await tx.workActivityAssignment.deleteMany({ where: { activityId: input.id } });
      await tx.workActivityAssignment.createMany({ data: assigneeIds.map((userId) => ({ activityId: input.id, userId })) });
      if (note) await tx.workActivityNote.create({ data: note });
      const saved=await tx.workActivity.findUniqueOrThrow({ where: { id: input.id }, select: activitySelect });
      await auditActivity(tx,authorId,saved,prior);
      return saved;
    });
    return { event: asEvent(row) };
  } catch (error) {
    if (!input.version && error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const existing = await database.workActivity.findUnique({ where: { id: input.id }, select: { ...activitySelect, deletedAt: true } });
      if (existing) {
        if (existing.deletedAt) throw new WorkActivityError("La actividad está en la papelera.", 409);
        if (matchesSavedFields(existing, input, assigneeIds, agencyIds)) return { event: asEvent(existing) };
        throw new WorkActivityError("La actividad ya fue creada. Vuelve a abrirla para editarla.", 409);
      }
    }
    throw error;
  }
}
