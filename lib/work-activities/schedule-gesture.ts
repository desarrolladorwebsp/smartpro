import { parseCalendarDate } from "../calendar-slots";
import { activityTime, parseActivityTime, type ActivityEvent } from "./calendar";

export type ActivityScheduleAction = "move" | "resize";

export type ActivityScheduleProposal = {
  event: ActivityEvent;
  action: ActivityScheduleAction;
  columnKey: string;
  start: string;
  end: string;
};

const minuteMs = 60_000;
const snapMinutes = 15;
const snapMs = snapMinutes * minuteMs;

export function activityScheduleRange({
  event, action, sourceDay, targetDay, verticalMinutes, visibleMinutes,
}: {
  event: Pick<ActivityEvent, "start" | "end">;
  action: ActivityScheduleAction;
  sourceDay: string;
  targetDay: string;
  verticalMinutes: number;
  visibleMinutes?: { start: number; end: number };
}) {
  const start = parseActivityTime(event.start)?.getTime();
  const end = parseActivityTime(event.end)?.getTime();
  const source = parseCalendarDate(sourceDay)?.getTime();
  const target = parseCalendarDate(targetDay)?.getTime();
  if (start === undefined || end === undefined || source === undefined || target === undefined || !Number.isFinite(verticalMinutes) || end <= start) {
    return null;
  }

  const reference = action === "move" ? start : end;
  const offset = Math.abs(verticalMinutes) < snapMinutes / 2 ? 0 :
    Math.round((reference + verticalMinutes * minuteMs) / snapMs) * snapMs - reference;
  const duration = end - start;
  let nextStart = start;
  let nextEnd = end;
  if (action === "move") {
    nextStart += target - source + offset;
    if (visibleMinutes) {
      const sourceStart = source + visibleMinutes.start * minuteMs;
      const sourceEnd = source + visibleMinutes.end * minuteMs;
      const targetStart = sourceStart + target - source;
      const targetEnd = sourceEnd + target - source;
      // A continuation may begin before the visible period, but its visible part must stay in the destination column.
      const firstStart = start < sourceStart ? targetStart - duration + Math.min(end - sourceStart, snapMs) : targetStart;
      const lastStart = targetEnd - Math.min(sourceEnd - start, snapMs);
      nextStart = Math.max(firstStart, Math.min(lastStart, nextStart));
    }
    nextEnd = nextStart + duration;
  } else {
    // Preserve existing short activities and keep the end strictly after the start.
    nextEnd = Math.max(start + Math.min(duration, snapMs), end + offset);
    if (visibleMinutes) {
      const sourceStart = source + visibleMinutes.start * minuteMs;
      const sourceEnd = source + visibleMinutes.end * minuteMs;
      const firstEnd = sourceStart + Math.min(end - sourceStart, snapMs);
      nextEnd = Math.max(firstEnd, Math.min(nextEnd, sourceEnd));
    }
  }

  if (nextStart === start && nextEnd === end) return null;
  return { start: activityTime(new Date(nextStart)), end: activityTime(new Date(nextEnd)) };
}
