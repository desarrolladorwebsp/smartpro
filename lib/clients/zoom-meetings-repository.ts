import { meetingPlatform } from "../meeting-platform";
import { calendarToday } from "../calendar-slots";
import { prisma } from "../db";
import { upcomingZoomStatuses, type ClientZoomMeeting } from "./zoom-meetings";

export async function listClientZoomMeetings(viewer: { email: string; role: "ADMIN" | "EXECUTIVE" }, now = new Date()): Promise<ClientZoomMeeting[]> {
  if (!prisma) throw new Error("Base de datos no disponible.");

  // A meeting that crosses midnight can still be in progress today.
  const from = new Date(calendarToday(now) + "T00:00:00Z");
  from.setUTCDate(from.getUTCDate() - 1);
  const meetings = await prisma.calendarZoomMeeting.findMany({
    where: {
      clientKey: { not: null },
      deletedAt: null,
      joinUrl: { not: null },
      date: { gte: from },
      status: { in: [...upcomingZoomStatuses] },
      ...(viewer.role !== "ADMIN" && { ownerEmail: viewer.email.toLowerCase() }),
    },
    select: { joinUrl: true, clientKey: true, date: true, time: true, duration: true, status: true },
  });

  return meetings.flatMap(({ clientKey, date, joinUrl, ...meeting }) =>
    clientKey ? [{ ...meeting, platform: meetingPlatform(joinUrl), clientKey, date: date.toISOString().slice(0, 10) }] : []);
}
