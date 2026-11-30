import { parseCalendarDate } from "../calendar-slots";

export type ActivityCalendarView = "Día" | "Semana" | "Mes";
export type ActivityChoice = { id: string; name: string };
export type ActivityEvent = {
  id: string;
  kind: "activity" | "meeting";
  title: string;
  start: string;
  end: string;
  assigneeIds: string[];
  typeId?: string | null;
  clientKey?: string | null;
  version?: string;
};

const minuteMs = 60_000;
const dayMs = 1440 * minuteMs;

// Encoded as UTC for date arithmetic. Both calendars use Santiago wall-clock time.
export function parseActivityTime(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/.test(value) || !parseCalendarDate(value.slice(0, 10))) return null;
  return new Date(value + ":00.000Z");
}

export const activityTime = (date: Date) => date.toISOString().slice(0, 16);
const dateKey = (date: Date) => date.toISOString().slice(0, 10);

export function addActivityDays(date: string, days: number) {
  const day = parseCalendarDate(date)!;
  return dateKey(new Date(day.getTime() + days * dayMs));
}

export function activityCalendarRange(date: string, view: ActivityCalendarView) {
  const selected = parseCalendarDate(date)!;
  let from = date;
  let size = 1;
  if (view === "Semana") {
    from = addActivityDays(date, -((selected.getUTCDay() + 6) % 7));
    size = 7;
  } else if (view === "Mes") {
    const first = date.slice(0, 8) + "01";
    const offset = (parseCalendarDate(first)!.getUTCDay() + 6) % 7;
    const count = new Date(Date.UTC(selected.getUTCFullYear(), selected.getUTCMonth() + 1, 0)).getUTCDate();
    from = addActivityDays(first, -offset);
    size = Math.ceil((offset + count) / 7) * 7;
  }
  return { from, to: addActivityDays(from, size), days: Array.from({ length: size }, (_, i) => addActivityDays(from, i)) };
}

export function moveActivityCalendar(date: string, view: ActivityCalendarView, direction: number) {
  if (view === "Mes") {
    const selected = parseCalendarDate(date)!;
    return dateKey(new Date(Date.UTC(selected.getUTCFullYear(), selected.getUTCMonth() + direction, 1)));
  }
  return addActivityDays(date, direction * (view === "Semana" ? 7 : 1));
}

export function activityConflicts(
  events: ActivityEvent[], start: string, end: string, assigneeIds: string[], editingId?: string,
) {
  if (end <= start) return [];
  return events.flatMap((event) => {
    if ((event.kind === "activity" && event.id === editingId) || event.end <= start || event.start >= end) return [];
    const shared = assigneeIds.filter((id) => event.assigneeIds.includes(id));
    return shared.length ? [{ event, assigneeIds: shared }] : [];
  });
}

export function activityIntervals(events: ActivityEvent[], day: string, startMinute = 0, endMinute = 1440) {
  const startOfDay = parseCalendarDate(day)!.getTime();
  return events.flatMap((event) => {
    const start = Math.max(startMinute, (parseActivityTime(event.start)!.getTime() - startOfDay) / minuteMs);
    const end = Math.min(endMinute, (parseActivityTime(event.end)!.getTime() - startOfDay) / minuteMs);
    return end > start ? [{ event, start, end }] : [];
  }).sort((a, b) => a.start - b.start || b.end - a.end);
}

export function occupiedActivityMinutes(intervals: { start: number; end: number }[]) {
  let occupied = 0;
  let end = 0;
  for (const interval of intervals) {
    occupied += Math.max(0, interval.end - Math.max(end, interval.start));
    end = Math.max(end, interval.end);
  }
  return occupied;
}

export function placeActivityBlocks(intervals: ReturnType<typeof activityIntervals>) {
  const blocks: (ReturnType<typeof activityIntervals>[number] & { column: number; columns: number })[] = [];
  let groupStart = 0;
  let groupEnd = 0;
  let columnEnds: number[] = [];
  function finishGroup() {
    for (let i = groupStart; i < blocks.length; i++) blocks[i].columns = columnEnds.length;
  }
  for (const interval of intervals) {
    if (interval.start >= groupEnd) {
      finishGroup();
      groupStart = blocks.length;
      columnEnds = [];
    }
    const free = columnEnds.findIndex((end) => end <= interval.start);
    const column = free === -1 ? columnEnds.length : free;
    columnEnds[column] = interval.end;
    groupEnd = Math.max(...columnEnds);
    blocks.push({ ...interval, column, columns: 1 });
  }
  finishGroup();
  return blocks;
}
