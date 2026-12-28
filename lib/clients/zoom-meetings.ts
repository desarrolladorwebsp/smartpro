import type { WorkActivityStatus } from "@prisma/client";

export const upcomingZoomStatuses = ["pending", "confirmed"] as const;

export type ZoomMeetingTime = { platform?: "zoom" | "meet"; date: string; time: string; duration: number; status: WorkActivityStatus };
export type ClientZoomMeeting = ZoomMeetingTime & { clientKey: string };

export function isCurrentZoomMeeting(meeting: ZoomMeetingTime, now: number) {
  const start = Date.parse(`${meeting.date}T${meeting.time}:00Z`);
  return meeting.duration > 0 && (meeting.status === "pending" || meeting.status === "confirmed")
    && start + meeting.duration * 60_000 > now;
}

export function nextClientZoomMeetings(meetings: readonly ClientZoomMeeting[], now: number) {
  const next = new Map<string, ClientZoomMeeting>();

  for (const meeting of meetings) {
    if (!isCurrentZoomMeeting(meeting, now)) continue;
    const previous = next.get(meeting.clientKey);
    if (!previous || meeting.date + meeting.time < previous.date + previous.time) {
      next.set(meeting.clientKey, meeting);
    }
  }

  return next;
}
