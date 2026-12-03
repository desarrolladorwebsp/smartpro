import { createHash } from "node:crypto";

import type { AdminSessionRole } from "../auth";
import { calendarToday, parseCalendarDate } from "../calendar-slots";
import { prisma } from "../db";
import type { AdminNotificationRecord } from "../notifications/types";

type Session = { id: string; role: AdminSessionRole };
type Expiration = {
  id: string;
  clientName: string;
  siteUrl: string;
  responsibleId: string | null;
  endsOn: Date;
};

const dayMs = 86_400_000;
const leadDays = 30;
const reminderPrefix = "hosting:";
const dateFormat = new Intl.DateTimeFormat("es-CL", { dateStyle: "medium", timeZone: "UTC" });

function reminderWindow(now: Date) {
  const today = parseCalendarDate(calendarToday(now))!;
  return { today, through: new Date(today.getTime() + leadDays * dayMs) };
}

export function hostingRemindersForUser(expirations: Expiration[], session: Session, now: Date) {
  const { today } = reminderWindow(now);
  return expirations.flatMap((hosting): AdminNotificationRecord[] => {
    if (hosting.responsibleId ? hosting.responsibleId !== session.id : session.role !== "ADMIN") return [];
    const days = Math.round((hosting.endsOn.getTime() - today.getTime()) / dayMs);
    if (days < 0 || days > leadDays) return [];

    // Keep each reminder available until the next threshold, even if nobody opens the panel that day.
    const threshold = days > 7 ? 30 : days > 0 ? 7 : 0;
    const key = createHash("sha256")
      .update(JSON.stringify([session.id, hosting.id, hosting.endsOn.toISOString().slice(0, 10), threshold]))
      .digest("hex");
    const id = reminderPrefix + key;
    const title = days === 0 ? "Hosting vence hoy" : days === 1 ? "Hosting vence mañana" : `Hosting vence en ${days} días`;
    return [{
      id,
      type: "HOSTING_EXPIRATION",
      title,
      body: `${hosting.clientName} · ${hosting.siteUrl} · ${dateFormat.format(hosting.endsOn)}`,
      href: `/dashboard/hosting?hosting=${encodeURIComponent(hosting.id)}`,
      entityType: "hosting",
      entityId: hosting.id,
      dedupeKey: id,
      readAt: null,
      createdAt: now.toISOString(),
    }];
  });
}

export function isHostingReminderId(id: string) {
  return id.startsWith(reminderPrefix);
}

export async function listHostingReminders(session: Session, now = new Date()) {
  if (!prisma) throw new Error("No hay conexión a la base de datos.");
  const { today, through } = reminderWindow(now);
  const expirations = await prisma.hostingService.findMany({
    where: {
      endsOn: { gte: today, lte: through },
      OR: [{ responsibleId: session.id }, ...(session.role === "ADMIN" ? [{ responsibleId: null }] : [])],
    },
    select: { id: true, clientName: true, siteUrl: true, responsibleId: true, endsOn: true },
    orderBy: [{ endsOn: "asc" }, { id: "asc" }],
  });
  const notices = hostingRemindersForUser(expirations, session, now);
  if (!notices.length) return [];

  const reads = await prisma.hostingReminderRead.findMany({
    where: { id: { in: notices.map(({ id }) => id.slice(reminderPrefix.length)) } },
  });
  const byId = new Map(reads.map(({ id, readAt }) => [reminderPrefix + id, readAt.toISOString()]));
  return notices.map((notice) => ({ ...notice, readAt: byId.get(notice.id) ?? null }));
}

export async function markHostingRemindersRead(notices: AdminNotificationRecord[]) {
  const data = notices.filter(({ readAt }) => !readAt).map(({ id }) => ({ id: id.slice(reminderPrefix.length) }));
  if (!data.length) return 0;
  if (!prisma) throw new Error("No hay conexión a la base de datos.");
  const { count } = await prisma.hostingReminderRead.createMany({ data, skipDuplicates: true });
  return count;
}
