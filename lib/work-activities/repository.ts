import { Prisma } from "@prisma/client";
import { z } from "zod";

import { readCalendarNotificationTargets } from "../calendar-notification-targets";
import { parseCalendarDate } from "../calendar-slots";
import { parseCommercialClientId } from "../clients/commercial-clients";
import { prisma } from "../db";
import { listAssignableExecutives } from "../executives/repository";
import { activityTime, addActivityDays, parseActivityTime, type ActivityEvent } from "./calendar";

const activitySelect = {
  id: true, title: true, startAt: true, endAt: true, typeId: true, clientKey: true, updatedAt: true,
  assignments: { select: { userId: true }, orderBy: { userId: "asc" } },
} as const satisfies Prisma.WorkActivitySelect;
type ActivityRow = Prisma.WorkActivityGetPayload<{ select: typeof activitySelect }>;

export const activityWrite = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("type"), name: z.string().trim().min(1).max(80) }),
  z.object({
    kind: z.literal("activity"), id: z.string().uuid(), version: z.iso.datetime().nullable(),
    title: z.string().trim().min(1).max(160),
    start: z.string(), end: z.string(), typeId: z.string().max(191).nullable(),
    clientKey: z.string().max(191).nullable(), assigneeIds: z.array(z.string().min(1).max(191)).min(1),
  }),
]);

export const activityArchive = z.object({
  id: z.string().uuid(), version: z.iso.datetime(), archived: z.boolean(),
});

export class WorkActivityError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

function db() {
  if (!prisma) throw new Error("Base de datos no disponible.");
  return prisma;
}

function asEvent(row: ActivityRow): ActivityEvent {
  return {
    id: row.id, kind: "activity", title: row.title, start: activityTime(row.startAt), end: activityTime(row.endAt),
    typeId: row.typeId, clientKey: row.clientKey, version: row.updatedAt.toISOString(),
    assigneeIds: row.assignments.map(({ userId }) => userId),
  };
}

export function listWorkActivityTypes() {
  return db().workActivityType.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } });
}

export async function listArchivedWorkActivities(startAt: Date, endAt: Date): Promise<ActivityEvent[]> {
  const activities = await db().workActivity.findMany({
    where: { deletedAt: { not: null }, startAt: { lt: endAt }, endAt: { gt: startAt } },
    select: activitySelect, orderBy: [{ deletedAt: "desc" }, { id: "asc" }],
  });
  return activities.map(asEvent);
}

export async function listWorkActivityEvents(startAt: Date, endAt: Date, showMeetings: boolean): Promise<ActivityEvent[]> {
  const database = db();
  const meetingStart = parseCalendarDate(addActivityDays(activityTime(startAt).slice(0, 10), -1))!;
  const [activities, meetings, staff] = await Promise.all([
    database.workActivity.findMany({
      where: { deletedAt: null, startAt: { lt: endAt }, endAt: { gt: startAt } },
      select: activitySelect, orderBy: [{ startAt: "asc" }, { id: "asc" }],
    }),
    showMeetings ? database.calendarZoomMeeting.findMany({
      where: { joinUrl: { not: null }, date: { gte: meetingStart, lte: endAt } },
      select: { id: true, title: true, date: true, time: true, duration: true, ownerEmail: true, notificationTargets: true },
      orderBy: [{ date: "asc" }, { time: "asc" }],
    }) : [],
    showMeetings ? listAssignableExecutives() : [],
  ]);
  const staffIds = new Set(staff.map(({ id }) => id));
  const byEmail = new Map(staff.map(({ email, id }) => [email.toLowerCase(), id]));
  return [...activities.map(asEvent), ...meetings.flatMap<ActivityEvent>((meeting) => {
    const start = parseActivityTime(activityTime(meeting.date).slice(0, 10) + "T" + meeting.time);
    if (!start || meeting.duration <= 0) return [];
    const end = new Date(start.getTime() + meeting.duration * 60_000);
    if (end <= startAt || start >= endAt) return [];
    const owner = byEmail.get(meeting.ownerEmail.toLowerCase());
    const { participantIds } = readCalendarNotificationTargets(meeting.notificationTargets);
    const assigneeIds = [...new Set([...participantIds.filter((id) => staffIds.has(id)), ...(owner ? [owner] : [])])];
    return assigneeIds.length ? [{
      id: meeting.id, kind: "meeting", title: meeting.title, start: activityTime(start), end: activityTime(end), assigneeIds,
    }] : [];
  })];
}

function nextActivityVersion(version: Date) {
  return new Date(Math.max(Date.now(), version.getTime() + 1));
}

export async function setWorkActivityArchive({ id, version, archived }: z.infer<typeof activityArchive>) {
  const currentVersion = new Date(version);
  const updatedAt = nextActivityVersion(currentVersion);
  const result = await db().workActivity.updateMany({
    where: { id, updatedAt: currentVersion, deletedAt: archived ? null : { not: null } },
    data: { deletedAt: archived ? updatedAt : null, updatedAt },
  });
  if (!result.count) throw new WorkActivityError("La actividad cambió. Actualiza la agenda y vuelve a intentarlo.", 409);
}

async function checkClient(tx: Prisma.TransactionClient, key: string) {
  const client = parseCommercialClientId(key);
  if (!client) return false;
  return client.kind === "business"
    ? Boolean(await tx.business.findFirst({ where: { id: client.id, deletedAt: null }, select: { id: true } }))
    : Boolean(await tx.client.findFirst({ where: { id: client.id, deletedAt: null, businessId: null }, select: { id: true } }));
}

export async function saveWorkActivity(input: z.infer<typeof activityWrite>) {
  const database = db();
  if (input.kind === "type") {
    const name = input.name.replace(/\s+/g, " ");
    try {
      return { type: await database.workActivityType.create({ data: { name }, select: { id: true, name: true } }) };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        return { type: await database.workActivityType.findUniqueOrThrow({ where: { name }, select: { id: true, name: true } }) };
      }
      throw error;
    }
  }
  const startAt = parseActivityTime(input.start);
  const endAt = parseActivityTime(input.end);
  if (!startAt || !endAt || endAt <= startAt) throw new WorkActivityError("El término debe ser posterior al inicio.");
  const assigneeIds = [...new Set(input.assigneeIds)].sort();
  const data = { title: input.title, startAt, endAt, typeId: input.typeId, clientKey: input.clientKey };
  try {
    const row = await database.$transaction(async (tx) => {
      const validStaff = await tx.user.count({ where: {
        id: { in: assigneeIds }, role: { in: ["ADMIN", "EXECUTIVE"] }, status: "ACTIVE", deletedAt: null,
      } });
      if (validStaff !== assigneeIds.length) throw new WorkActivityError("Selecciona ejecutivos activos.");
      if (input.clientKey && !await checkClient(tx, input.clientKey)) throw new WorkActivityError("El cliente ya no está disponible.");
      if (input.typeId && !await tx.workActivityType.findUnique({ where: { id: input.typeId }, select: { id: true } })) {
        throw new WorkActivityError("El tipo de actividad ya no está disponible.");
      }
      if (!input.version) return tx.workActivity.create({
        data: { ...data, id: input.id, assignments: { create: assigneeIds.map((userId) => ({ userId })) } }, select: activitySelect,
      });
      const version = new Date(input.version);
      const updated = await tx.workActivity.updateMany({
        where: { id: input.id, updatedAt: version, deletedAt: null },
        data: { ...data, updatedAt: nextActivityVersion(version) },
      });
      if (!updated.count) throw new WorkActivityError("Esta actividad cambió. Cierra el formulario y vuelve a abrirla.", 409);
      await tx.workActivityAssignment.deleteMany({ where: { activityId: input.id } });
      await tx.workActivityAssignment.createMany({ data: assigneeIds.map((userId) => ({ activityId: input.id, userId })) });
      return tx.workActivity.findUniqueOrThrow({ where: { id: input.id }, select: activitySelect });
    });
    return { event: asEvent(row) };
  } catch (error) {
    if (!input.version && error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const existing = await database.workActivity.findUnique({ where: { id: input.id }, select: { ...activitySelect, deletedAt: true } });
      if (existing) {
        if (existing.deletedAt) throw new WorkActivityError("La actividad está en la papelera.", 409);
        const event = asEvent(existing);
        const sameActivity = event.title === input.title && event.start === input.start && event.end === input.end &&
          event.typeId === input.typeId && event.clientKey === input.clientKey && event.assigneeIds.join() === assigneeIds.join();
        if (sameActivity) return { event };
        throw new WorkActivityError("La actividad ya fue creada. Vuelve a abrirla para editarla.", 409);
      }
    }
    throw error;
  }
}
