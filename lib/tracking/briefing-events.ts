import type { PrismaClient } from "@prisma/client";
import { activityTime, type ActivityEvent } from "../work-activities/calendar";
import { asCalendarStatus, briefHref, meetingStates, type MeetingState } from "./briefings";

type Viewer = { email: string; role: "ADMIN" | "EXECUTIVE" };

export async function briefingEvents(db: PrismaClient, startAt: Date, endAt: Date, viewer: Viewer) {
  const admin = viewer.role === "ADMIN";
  const projects = admin ? [] : await db.trackingProject.findMany({
    where: { tasks: { some: { assignments: { some: { user: { email: viewer.email } } } } } },
    select: { id: true, clientKey: true },
  });
  const clients = new Set(projects.map(p => p.clientKey));
  const ids = new Set(projects.map(p => p.id));
  const canSee = (b: { projectId: string | null; clientKey: string }) =>
    admin || (b.projectId ? ids.has(b.projectId) : clients.has(b.clientKey));
  const rows = await db.briefing.findMany({
    where: { meetingId: null, startAt: { lt: endAt }, endAt: { gt: startAt } },
    select: { id: true, title: true, startAt: true, endAt: true, status: true, clientKey: true, projectId: true,
      modality: true, staffIds: true, authorId: true },
  });
  const events: ActivityEvent[] = [];
  for (const b of rows) {
    const allowed = canSee(b);
    const status = b.status as MeetingState;
    if (!allowed && status === "cancelled") continue;
    const assigneeIds = Array.isArray(b.staffIds) ? b.staffIds.filter((id): id is string => typeof id === "string") : [];
    events.push({
      id: b.id, kind: "meeting", start: activityTime(b.startAt), end: activityTime(b.endAt),
      assigneeIds: assigneeIds.length ? assigneeIds : [b.authorId], title: allowed ? b.title : "Horario ocupado",
      ...(allowed && { clientKey: b.clientKey, status: asCalendarStatus(status),
        briefing: { href: briefHref(b.clientKey,b.id), modality: b.modality, status: meetingStates[status] } }),
    });
  }
  return { events, canSee };
}
