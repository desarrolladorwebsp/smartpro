import { calendarMinuteInChile, parseCalendarDate } from "../calendar-slots";

export const activityEndpoint = "/api/actividades";
export type ActivityCalendarView = "Día" | "Semana" | "Mes";
export type ActivityChoice = { id: string; name: string; active?: boolean };
export const activityCategories = ["recording", "new-recording", "editing", "delivery", "publication", "closure", "other"] as const;
export type ActivityCategory = (typeof activityCategories)[number];
export type ActivityTypeChoice = ActivityChoice & { category: ActivityCategory };
export const activityStatuses = ["pending", "cancelled", "confirmed", "completed"] as const;
export type ActivityStatus = (typeof activityStatuses)[number];
export const activityStatusLabels: Record<ActivityStatus, string> = {
  pending: "Por confirmar",
  cancelled: "Cancelada",
  confirmed: "Confirmada",
  completed: "Confirmada y realizada",
};

export const activityCategoryLabels: Record<ActivityCategory, string> = {
  recording: "Grabación programada",
  "new-recording": "Nueva grabación",
  editing: "Edición",
  delivery: "Entrega",
  publication: "Publicación",
  closure: "Feriado o cierre",
  other: "Otro",
};

export const activityCategoryStyles: Record<ActivityCategory, { background: string; foreground: string }> = {
  recording: { background: "#FBE5CE", foreground: "#7C3605" },
  "new-recording": { background: "#F8D8ED", foreground: "#8C1F61" },
  editing: { background: "#E9DFF7", foreground: "#5B2D83" },
  delivery: { background: "#DDEBFC", foreground: "#16487A" },
  publication: { background: "#DEF0D7", foreground: "#28571C" },
  closure: { background: "#ECEDEF", foreground: "#3F4855" },
  other: { background: "#F2F2F4", foreground: "#474350" },
};

export type ActivityScheduleConflict = {
  kind: "activity" | "meeting";
  start: string;
  end: string;
  assigneeIds: string[];
};

export type ActivityEvent = {
  id: string;
  kind: "activity" | "meeting";
  title: string;
  start: string;
  end: string;
  assigneeIds: string[];
  agencyIds?: string[];
  pending?: boolean;
  status?: ActivityStatus;
  typeId?: string | null;
  clientKey?: string | null;
  contactId?: string | null;
  briefing?: { href: string; modality: string; status: string };
  meeting?: { joinUrl: string | null; reason: string | null; canEdit: boolean; canReschedule: boolean };
  version?: string;
  conflicts?: ActivityScheduleConflict[];
};

export function activityStatusOf(event?: { status?: ActivityStatus | null; pending?: boolean }) {
  return event?.status ?? (event?.pending ? "pending" : "confirmed");
}

export function activityBlocksSchedule(event: ActivityEvent) {
  return activityStatusOf(event) !== "cancelled";
}

export function hasActivityStatus(event: ActivityEvent) {
  return event.kind === "activity" || Boolean(event.meeting || event.briefing);
}

export function meetingHasEnded(end: string, now = new Date()) {
  const endAt = parseActivityTime(end);
  return endAt !== null && endAt.getTime() <= calendarMinuteInChile(now);
}

export function meetingArchiveCancelsZoom(event: Pick<ActivityEvent, "end" | "status" | "pending">, now = new Date()) {
  const status = activityStatusOf(event);
  return (status === "pending" || status === "confirmed") && !meetingHasEnded(event.end, now);
}

export function canAdjustActivitySchedule(event: ActivityEvent) {
  return Boolean(event.version) && (event.kind === "activity" || Boolean(event.meeting?.canReschedule && event.meeting.joinUrl && activityBlocksSchedule(event)));
}

export const activityNoteMaxLength = 2_000;
export type ActivityNote = {
  id: string;
  content: string;
  authorName: string;
  createdAt: string;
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

export function activityDisplayRange(day: string, startMinute = 0, endMinute = 1440) {
  const midnight = parseCalendarDate(day)!.getTime();
  return {
    start: activityTime(new Date(midnight + startMinute * minuteMs)),
    end: activityTime(new Date(midnight + endMinute * minuteMs)),
  };
}

export function visibleActivityConflicts(event: ActivityEvent, display?: Pick<ActivityEvent, "start" | "end">) {
  const conflicts = event.conflicts ?? [];
  return display ? conflicts.filter(({ start, end }) => start < display.end && end > display.start) : conflicts;
}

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
  editingKind: ActivityEvent["kind"] = "activity",
) {
  if (end <= start) return [];
  return events.flatMap((event) => {
    if (!activityBlocksSchedule(event) || (event.kind === editingKind && event.id === editingId) || event.end <= start || event.start >= end) return [];
    const shared = assigneeIds.filter((id) => event.assigneeIds.includes(id));
    return shared.length ? [{ event, assigneeIds: shared }] : [];
  });
}

export function calendarEventsWithConflicts(events: ActivityEvent[], showMeetings: boolean): ActivityEvent[] {
  const conflicts = new Map<ActivityEvent, ActivityScheduleConflict[]>();
  const ordered = events.filter(activityBlocksSchedule).sort((a, b) => a.start.localeCompare(b.start));

  function record(event: ActivityEvent, conflict: ActivityScheduleConflict) {
    const current = conflicts.get(event);
    if (current) current.push(conflict);
    else conflicts.set(event, [conflict]);
  }

  for (const [index, event] of ordered.entries()) {
    for (let next = index + 1; next < ordered.length; next++) {
      const other = ordered[next];
      if (other.start >= event.end) break;
      if (event.kind === other.kind && event.id === other.id) continue;
      const end = other.end < event.end ? other.end : event.end;
      if (end <= other.start) continue;
      const assigneeIds = event.assigneeIds.filter((id) => other.assigneeIds.includes(id));
      if (assigneeIds.length === 0) continue;
      const overlap = { start: other.start, end, assigneeIds };
      record(event, { kind: other.kind, ...overlap });
      record(other, { kind: event.kind, ...overlap });
    }
  }

  return events.filter((event) => showMeetings || event.kind === "activity").map((event) => {
    const overlaps = conflicts.get(event);
    return overlaps ? { ...event, conflicts: overlaps } : event;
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

export function placeActivityBlocks<Interval extends { start: number; end: number }>(intervals: Interval[]) {
  const blocks: (Interval & { column: number; columns: number })[] = [];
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

const minimumTimelineCardMinutes = 60;

type ActivityInterval = ReturnType<typeof activityIntervals>[number];
type TimelineCard = ActivityInterval & { visualEnd: number };

export function activityTimelineCardEnd({ start, end }: Pick<ActivityInterval, "start" | "end">) {
  return Math.max(end, start + minimumTimelineCardMinutes);
}

export function placeActivityTimeline(intervals: ActivityInterval[], readableLanes: number) {
  const scheduledGroups: { end: number; blocks: ReturnType<typeof placeActivityBlocks<ActivityInterval>> }[] = [];
  for (const block of placeActivityBlocks(intervals)) {
    const group = scheduledGroups.at(-1);
    if (group && block.start < group.end) {
      group.blocks.push(block);
      group.end = Math.max(group.end, block.end);
    } else {
      scheduledGroups.push({ end: block.end, blocks: [block] });
    }
  }

  const cards = scheduledGroups.flatMap(({ blocks }) => {
    const first = blocks[0];
    const stack = blocks.length > 1 && (first.columns > readableLanes ||
      blocks.every(({ start }) => start === first.start));
    const intervals: TimelineCard[] = blocks.map(({ event, start, end }) => ({
      event, start, end, visualEnd: activityTimelineCardEnd({ start, end }),
    }));
    return stack
      ? [{ start: first.start, end: Math.max(...intervals.map(({ visualEnd }) => visualEnd)), blocks: intervals }]
      : intervals.map((interval) => ({ start: interval.start, end: interval.visualEnd, blocks: [interval] }));
  });

  // Place visual rectangles in separate lanes after deciding which events really overlap.
  return placeActivityBlocks(cards);
}
