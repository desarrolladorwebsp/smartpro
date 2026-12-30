"use client";

import { StaffAvatar, useStaffProfiles } from "./StaffProfiles";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import type { DashboardTask, TaskOverview } from "@/lib/tracking/dashboard";
import { InternalTaskDialog, useInternalUpdates } from "./InternalTaskDialog";
import { states } from "@/lib/tracking/plan";
import { usePublications, type CalendarPublications } from "./Publications";
import { networks } from "@/lib/tracking/publications";
import { placePublicationMarkers, publicationSlots } from "@/lib/work-activities/publication-timeline";
import { ListChecks, Bell, Megaphone, CalendarClock, ChevronDown, ChevronLeft, ChevronRight, SlidersHorizontal, Trash2, Video, Wallet, X } from "lucide-react";

import { DashboardPageHeader } from "@/components/admin/DashboardPageHeader";
import { ActivityConflictIcon, ActivityDetails, ActivityHoliday, ActivityLegend, ActivityLegendHelp, ActivityMonth, ActivityStatusIcon, CalendarCardClient, activityCardAppearance, activityConflictLabel, zoomCardClientName, type ActivityConflictLabel } from "@/components/admin/ActivityCalendarEntries";
import { ActivityEditor, activityEndpoint, eventTimeLabel, updateActivityArchive, updateActivitySchedule } from "@/components/admin/ActivityEditor";
import { ActivityAgendaEntry, ActivityMobileAgenda } from "@/components/admin/ActivityMobileAgenda";
import { useSearchParams } from "next/navigation";
import { saveAgendaMeeting } from "@/components/admin/AgendaMeetingActions";
import { CalendarOperationsDialog } from "./CalendarOperationsDialog";
import type { MeetingPlatform } from "@/lib/meeting-platform";
import { CalendarSlotDialog } from "./CalendarSlotDialog";
import { DeleteActivityDialog } from "./DashboardCalendar";
import type { CalendarClient, CalendarReminder, CalendarZoomMeeting } from "./calendar-types";
import { CollectionMarker, type CollectionMarkers } from "./CalendarCollectionRow";
import { calendarDuesByDate, type CalendarCollectionDue } from "@/lib/sales/collections";
import { ActivityScheduleDialog, type ActivityScheduleChange } from "@/components/admin/ActivityScheduleDialog";
import { DashboardFormModal } from "@/components/admin/dashboard-form";
import { useActivityScheduleGesture } from "@/components/admin/useActivityScheduleGesture";
import { announceCalendarChange, calendarUpdateChannel, parseCalendarDate } from "@/lib/calendar-slots";
import {
  activityBlocksSchedule, activityCalendarRange, activityDisplayRange, activityIntervals, activityStatusLabels, activityStatusOf,
  activityTimelineCardEnd, canAdjustActivitySchedule, hasActivityStatus, moveActivityCalendar, occupiedActivityMinutes, placeActivityTimeline,
  type ActivityCalendarView, type ActivityChoice, type ActivityEvent, type ActivityStatus, type ActivityTypeChoice,
} from "@/lib/work-activities/calendar";
import { chileanPublicHoliday } from "@/lib/work-activities/chilean-holidays";
import { type ActivityScheduleProposal } from "@/lib/work-activities/schedule-gesture";

const views: ActivityCalendarView[] = ["Día", "Semana", "Mes"];
const eventFilters = [
  { value: "all", label: "Todo" },
  { value: "activity", label: "Actividades" },
  { value: "meeting", label: "Reuniones" },
  { value: "social", label: "Publicaciones" },
  { value: "internal", label: "Tareas internas" },
] as const;
const fullDate = new Intl.DateTimeFormat("es-CL", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const dayLabel = new Intl.DateTimeFormat("es-CL", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const monthDate = new Intl.DateTimeFormat("es-CL", { month: "long", year: "numeric", timeZone: "UTC" });
const agendaStartHour = 7;
const agendaEndHour = 20;
const hourColumnWidth = 62;
const weekColumnMinimum = 154;
const readableCardWidth = 118;
const timelineLaneMinimum = 104;
const timelineCardInset = 2;
const stackVerticalStep = 3;
const timelineCardSurface = "rounded-md ring-1 ring-inset";
const stackedCardEdge = "shadow-[0_0_0_1px_#fff,0_2px_4px_#0f172a1a]";
const hourLabel = (hour: number) => String(hour).padStart(2, "0") + ":00";
const button = "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-border bg-white px-3 text-sm font-semibold hover:border-primary/30 hover:bg-primary/5";

function formatMinutes(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [hours ? hours + " h" : "", rest ? rest + " min" : ""].filter(Boolean).join(" ") || "0 min";
}

type Column = { key: string; day: string; label: string; executive?: string; occupied?: number; intervals: ReturnType<typeof activityIntervals> };
type OpenEditor = { start: string; event?: ActivityEvent; executive?: string };
type CalendarSlot = { date: string; time?: string; executive?: string };
type PendingScheduleChange = ActivityScheduleChange & { columnKey?: string; editEndOnly?: boolean };

type TimelineGroup = ReturnType<typeof placeActivityTimeline>[number];
type TimelineCard = TimelineGroup["blocks"][number];

function groupCaption(group: TimelineGroup) {
  const count = group.blocks.length;
  const latestStart = group.blocks[count - 1].start;
  return group.blocks.every(({ end }) => latestStart < end)
    ? `${count} actividades simultáneas` : `${count} actividades en este tramo`;
}

function minuteLabel(minutes: number) {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

function groupTimeLabel(group: TimelineGroup) {
  return `${minuteLabel(group.start)}–${minuteLabel(Math.max(...group.blocks.map(({ end }) => end)))}`;
}

function stackCardPosition(block: TimelineCard, group: TimelineGroup, hourHeight: number, stagger: number) {
  const minutesToPixels = hourHeight / 60;
  return {
    top: (block.start - group.start) * minutesToPixels + timelineCardInset + stagger,
    bottom: (group.end - block.visualEnd) * minutesToPixels + timelineCardInset,
  };
}

function visibleStackLabel(
  card: ReturnType<typeof stackCardPosition>,
  higherCards: ReturnType<typeof stackCardPosition>[],
  stackHeight: number,
) {
  const end = stackHeight - card.bottom;
  let cursor = card.top;
  let label = { top: 0, height: 0 };
  for (const higher of higherCards.sort((a, b) => a.top - b.top)) {
    const gap = Math.min(end, higher.top) - cursor;
    if (gap > label.height) label = { top: cursor - card.top, height: gap };
    cursor = Math.max(cursor, stackHeight - higher.bottom);
  }
  return end - cursor > label.height ? { top: cursor - card.top, height: end - cursor } : label;
}

const stackEventKey = (event: ActivityEvent) => `${event.kind}:${event.id}`;

function Timeline({ posts, markers, columns, view, selected, ready, startHour, endHour, availableMinutes, names, clientById, types, getConflictLabel,
  pendingSchedule, onProposeSchedule, onEditSchedule, onCreate, onSelect, onDay }: {
  markers: CollectionMarkers;
  posts?: CalendarPublications;
  availableMinutes: number;
  columns: Column[]; view: "Día" | "Semana"; selected: string; names: Map<string, string>;
  clientById: ReadonlyMap<string, CalendarClient>;
  types: ReadonlyMap<string, ActivityTypeChoice>;
  ready: boolean; startHour: number; endHour: number;
  getConflictLabel: ActivityConflictLabel;
  pendingSchedule: PendingScheduleChange | null;
  onProposeSchedule: (proposal: ActivityScheduleProposal) => void;
  onEditSchedule: (event: ActivityEvent, endOnly?: boolean) => void;
  onCreate: (slot: CalendarSlot) => void; onSelect: (event: ActivityEvent) => void; onDay: (date: string) => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const scrolledPeriod = useRef("");
  const [timelineWidth, setTimelineWidth] = useState(0);
  const [openGroup, setOpenGroup] = useState<{ columnKey: string; start: number } | null>(null);
  const [frontSelection, setFrontSelection] = useState<{ columnKey: string; eventKey: string } | null>(null);
  const groupTrigger = useRef<HTMLButtonElement | null>(null);
  const groupHeading = useRef<HTMLHeadingElement>(null);
  const groupPanelId = useId();
  const hourHeight = view === "Día" ? 80 : 68;
  const gesture = useActivityScheduleGesture({ scroller, view, startHour, endHour, hourHeight, onPropose: onProposeSchedule });
  const preview = gesture.preview ?? (pendingSchedule?.columnKey ? pendingSchedule : null);
  const hours = Array.from({ length: endHour - startHour }, (_, index) => hourLabel(startHour + index));
  const firstStart = Math.min(...columns.map(({ intervals }) => intervals[0]?.start ?? Infinity),
    ...publicationSlots(posts?.byDay.get(selected) ?? []).map(slot => slot.start));
  const hasColumns = columns.length > 0;

  useEffect(() => {
    const viewport = scroller.current;
    if (!viewport) return;
    const measure = () => setTimelineWidth(viewport.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [hasColumns]);

  useEffect(() => {
    const period = `${view}-${selected}-${startHour}`;
    if (!ready || !scroller.current || scrolledPeriod.current === period) return;
    const scrollHour = startHour === 0 ? (Number.isFinite(firstStart) ? Math.max(0, Math.floor(firstStart / 60) - 1) : agendaStartHour) : 0;
    scroller.current.scrollTop = scrollHour * hourHeight;
    scrolledPeriod.current = period;
  }, [view, selected, ready, startHour, firstStart, hourHeight]);

  if (!hasColumns) return <p className="p-5 text-sm text-muted">No hay ejecutivos activos.</p>;
  const columnMinimum = view === "Día" ? 195 : weekColumnMinimum;
  const columnWidth = Math.max(columnMinimum, (timelineWidth - hourColumnWidth) / columns.length);
  const layouts = columns.map((column) => {
    const activities = placeActivityTimeline(column.intervals, Math.floor(columnWidth / readableCardWidth));
    const slots = publicationSlots(posts?.byDay.get(column.day) ?? [], column.executive);
    const { groups, markers: timedPosts } = placePublicationMarkers(activities, slots, hourHeight);
    const laneCount = Math.max(1, ...groups.map(({ columns }) => columns), ...timedPosts.map(({ columns }) => columns));
    return {
      column,
      holiday: chileanPublicHoliday(column.day),
      groups,
      timedPosts,
      width: Math.max(columnMinimum, laneCount * timelineLaneMinimum),
    };
  });
  const selectedLayout = layouts.find(({ column }) => column.key === openGroup?.columnKey);
  const selectedGroup = selectedLayout?.groups.find((group) => group.start === openGroup?.start && group.blocks.length > 1);

  function closeGroup() {
    setOpenGroup(null);
    groupTrigger.current?.focus();
  }

  function bringToFront(columnKey: string, event: ActivityEvent, frontButton = groupTrigger.current) {
    setFrontSelection({ columnKey, eventKey: stackEventKey(event) });
    setOpenGroup(null);
    requestAnimationFrame(() => frontButton?.focus({ preventScroll: true }));
  }

  function resizeGrip(event: ActivityEvent, column: Column, style?: CSSProperties) {
    return <button type="button" aria-label={`Ajustar duración de ${event.title}`} title="Arrastra para ajustar la duración"
      className="absolute inset-x-0 bottom-0 z-[1] flex h-3 max-h-[40%] cursor-ns-resize items-center justify-center rounded-b-md focus-visible:outline-2 focus-visible:outline-primary"
      style={style}
      onPointerDown={(e) => gesture.begin(e, event, column.key, "resize")}
      onClick={(e) => { if (!gesture.consumeClick(e)) onEditSchedule(event, true); }}>
      <span aria-hidden="true" className="w-5 rounded-full border-t-2 opacity-50 group-hover:opacity-90" />
    </button>;
  }

  return <>
    <div ref={scroller} className="min-h-0 flex-1 overflow-auto overscroll-contain" aria-label="Agenda por hora" tabIndex={0}>
      <div className="grid" style={{ gridTemplateColumns: `${hourColumnWidth}px ${layouts.map(({ width }) => `minmax(${width}px, 1fr)`).join(" ")}` }}>
        <div className="sticky left-0 top-0 z-30 flex items-end border-b border-r border-border bg-slate-50 p-2 text-xs font-semibold text-muted">Hora</div>
        {layouts.map(({ column, holiday }) => <div key={column.key} className={`sticky top-0 z-20 min-w-0 space-y-1 border-b border-r border-border px-2.5 py-2.5 ${holiday ? "bg-slate-100" : "bg-slate-50"}`}>
            {view === "Semana" ? <button type="button" className="font-semibold capitalize hover:text-primary" onClick={() => onDay(column.day)}>{column.label}</button>
              : <p className="truncate font-semibold"><StaffAvatar onlyPhoto id={column.executive} name={column.label} className="mr-1 size-6 align-middle"/>{column.label}</p>}
            {view === "Semana" && holiday && <ActivityHoliday name={holiday} />}
            {view === "Semana" && markers.get(column.day)}
            {column.executive && <p className="text-xs text-muted">{column.occupied === undefined ? "Disponibilidad pendiente" :
              `${formatMinutes(column.occupied)} ocupadas · ${formatMinutes(availableMinutes - column.occupied)} libres`}</p>}
          </div>)}
        <div className="sticky left-0 z-10 border-r border-border bg-white">
          {hours.map((hour) => <div key={hour} style={{ height: hourHeight }} className="border-b border-border/75 px-2 pt-1 text-xs tabular-nums text-muted">{hour}</div>)}
          <div className="h-9 px-2 py-1 text-xs tabular-nums text-muted">{hourLabel(endHour)}</div>
        </div>
        {layouts.map(({ column, groups, timedPosts, holiday }) => {
          const display = activityDisplayRange(column.day, startHour * 60, endHour * 60);
          const previewBlock = preview && (view === "Semana" || preview.columnKey === column.key) ? activityIntervals(
            [{ ...preview.event, start: preview.start, end: preview.end }], column.day, startHour * 60, endHour * 60,
          )[0] : undefined;
          return <div key={column.key} data-activity-schedule-day={column.day} data-activity-schedule-column={column.key}
            className={`relative border-r border-border ${holiday ? "bg-slate-100" : ""}`}>
            {hours.map((hour) => <button key={hour} type="button" tabIndex={-1} style={{ height: hourHeight }}
              aria-label={`Agregar al calendario el ${column.day} a las ${hour}`} aria-haspopup="dialog"
              onClick={() => onCreate({ date: column.day, time: hour, executive: column.executive })}
              className="block w-full cursor-pointer border-b border-border/75 hover:bg-primary/5" />)}
            {timedPosts.map(({ slot, column: lane, columns: count }) =>
              <div key={"post-" + slot.start} className="@container/post absolute min-w-0 px-0.5" style={{
                top: (slot.start - startHour * 60) * hourHeight / 60 + timelineCardInset,
                left: `${100 * lane / count}%`, width: `${100 / count}%`,
              }}>
                {posts?.marker(column.day, slot.rows)}
              </div>)}
            {groups.map((group) => {
              const laneStyle = {
                left: `calc(${100 * group.column / group.columns}% + 2px)`,
                width: `calc(${100 / group.columns}% - 4px)`,
              };
              if (group.blocks.length > 1) {
                const expanded = selectedGroup === group;
                const caption = groupCaption(group);
                const conflicts = [...new Set(group.blocks.flatMap(({ event }) => getConflictLabel(event, column.executive, display) ?? []))].join(" · ");
                const time = groupTimeLabel(group);
                const height = (group.end - group.start) * hourHeight / 60;
                const selection = frontSelection?.columnKey === column.key
                  ? group.blocks.find(({ event }) => stackEventKey(event) === frontSelection.eventKey)
                  : undefined;
                const frontBlock = selection ?? group.blocks[0];
                const front = frontBlock.event;
                const frontClient = clientById.get(front.clientKey ?? "");
                const frontClientName = front.meeting ? zoomCardClientName(frontClient) : frontClient?.name;
                const frontServicesId = `${groupPanelId}-${column.key}-${front.id}-services`;
                const frontStatus = activityStatusOf(front);
                const backCards = group.blocks.filter((block) => block !== frontBlock).slice(0, 3).reverse();
                const step = Math.min(7, Math.floor(height / (backCards.length + 4)));
                const offset = backCards.length * step;
                const layers = [...backCards, frontBlock];
                const positions = layers.map((block, index) => {
                  const sameStartBelow = layers.slice(0, index).filter(({ start }) => start === block.start).length;
                  return stackCardPosition(block, group, hourHeight, sameStartBelow * stackVerticalStep);
                });
                const frontPosition = positions[backCards.length];
                const backPositions = positions.slice(0, backCards.length);
                const frontHeight = height - frontPosition.top - frontPosition.bottom;
                const adjustable = canAdjustActivitySchedule(front);
                const hasGrip = adjustable && front.end <= display.end;
                const { Icon, style: frontColors } = activityCardAppearance(front, types.get(front.typeId ?? ""));
                const gripHeight = hasGrip ? Math.min(12, frontHeight * 0.4) : 0;
                // Keep room for the title, time and client in the shortest stacks.
                const gripPadding = Math.min(gripHeight, Math.max(0, frontHeight - 48));
                const stackCount = <span className="shrink-0 rounded bg-white/70 px-1 font-bold tabular-nums">+{group.blocks.length - 1}</span>;
                return <div key={group.start} className="group absolute isolate min-w-0 focus-within:z-10"
                  style={{ ...laneStyle, top: (group.start / 60 - startHour) * hourHeight, height }}>
                  {backCards.map(({ event }, index) => {
                    const { Icon, style } = activityCardAppearance(event, types.get(event.typeId ?? ""));
                    const position = backPositions[index];
                    const label = visibleStackLabel(position, [...backPositions.slice(index + 1), frontPosition], height);
                    const time = eventTimeLabel(event);
                    const status = activityStatusOf(event);
                    const client = clientById.get(event.clientKey ?? "");
                    const servicesId = `${groupPanelId}-${column.key}-${event.id}-services`;
                    const description = [event.title, time, event.meeting ? zoomCardClientName(client) : client?.name, hasActivityStatus(event) && (event.briefing?.status || activityStatusLabels[status])].filter(Boolean).join(" · ");
                    const adjustable = canAdjustActivitySchedule(event);
                    const previewing = adjustable && preview?.event.id === event.id;
                    const left = index * step;
                    return <button key={stackEventKey(event)} type="button"
                      aria-label={`Traer al frente: ${description}`} title={adjustable ? `${description} · Arrastra para mover` : description}
                      aria-describedby={label.height >= 46 && client?.serviceInterests?.length ? servicesId : undefined}
                      className={`absolute overflow-hidden text-left text-xs leading-tight ${timelineCardSurface} ring-black/15 ${stackedCardEdge} hover:brightness-95 focus-visible:outline-2 focus-visible:outline-primary ${adjustable ? "cursor-grab select-none active:cursor-grabbing" : ""} ${previewing ? "opacity-40" : ""}`}
                      style={{ ...style, ...position, left, right: offset - left }}
                      onPointerDown={adjustable ? (e) => gesture.begin(e, event, column.key, "move") : undefined}
                      onClick={(e) => {
                        if (adjustable && gesture.consumeClick(e)) return;
                        bringToFront(column.key, event,
                          e.currentTarget.parentElement?.querySelector<HTMLButtonElement>("[data-activity-stack-front]") ?? null);
                      }}>
                      {label.height >= 22 && <span className="pointer-events-none absolute inset-x-0 flex min-w-0 flex-col justify-center px-1.5" style={label} aria-hidden="true">
                        <span className="flex min-w-0 items-start gap-1 font-bold">
                          <Icon size={13} className="mt-px shrink-0" />
                          <span className={`min-w-0 flex-1 ${!event.meeting && label.height >= 52 ? "line-clamp-2" : "truncate"}`}>{event.title}</span>
                          {hasActivityStatus(event) && <ActivityStatusIcon status={status} label={event.briefing?.status || undefined} compact />}
                        </span>
                        {label.height >= 36 && <span className="truncate tabular-nums">{time}</span>}
                        {(event.meeting || client) && label.height >= 46 && <CalendarCardClient client={client} servicesId={servicesId} compact />}
                      </span>}
                    </button>;
                  })}
                  <button type="button"
                    data-activity-stack-front=""
                    className={`absolute right-0 flex flex-col justify-center overflow-hidden px-1.5 text-left text-xs leading-tight ${timelineCardSurface} ${stackedCardEdge} hover:brightness-95 focus-visible:outline-2 focus-visible:outline-primary motion-safe:transition-opacity
                      ${selection ? "ring-primary/65" : "ring-black/15"} ${adjustable ? "cursor-grab select-none active:cursor-grabbing" : ""}
                      ${adjustable && preview?.event.id === front.id ? "opacity-40" : ""}`}
                    style={{ ...frontColors, ...frontPosition, left: offset, paddingBottom: gripPadding }}
                    aria-expanded={expanded} aria-controls={expanded ? groupPanelId : undefined}
                    title={[adjustable ? `Arrastra «${front.title}» para moverla` : `${caption} · ${time}`, frontClientName].filter(Boolean).join(" · ")}
                    aria-label={[caption, column.label, time, conflicts, `Al frente: ${front.title}`, frontClientName, hasActivityStatus(front) && (front.briefing?.status || activityStatusLabels[frontStatus])].filter(Boolean).join(" · ")}
                    aria-describedby={frontClient?.serviceInterests?.length ? frontServicesId : undefined}
                    onPointerDown={adjustable ? (e) => gesture.begin(e, front, column.key, "move") : undefined}
                    onClick={(e) => {
                      if (gesture.consumeClick(e)) return;
                      if (expanded) { closeGroup(); return; }
                      groupTrigger.current = e.currentTarget;
                      setOpenGroup({ columnKey: column.key, start: group.start });
                      requestAnimationFrame(() => groupHeading.current?.focus());
                    }}>
                    <span className="flex w-full min-w-0 items-center gap-1 font-bold" aria-hidden="true">
                      <Icon size={13} className="shrink-0" />
                      <span className="flex-1 truncate">{front.title}</span>
                      {conflicts && <ActivityConflictIcon label={conflicts} />}
                      {hasActivityStatus(front) && <ActivityStatusIcon status={frontStatus} label={front.briefing?.status || undefined} compact />}
                    </span>
                    <span className="flex w-full items-center justify-between gap-1 tabular-nums" aria-hidden="true">
                      <span className="min-w-0 truncate">{eventTimeLabel(front)}</span>
                      <span className="flex shrink-0 items-center gap-1">
                        {stackCount}
                        <ChevronDown size={12} className={expanded ? "rotate-180" : ""} />
                      </span>
                    </span>
                    {(front.meeting || frontClient) && <CalendarCardClient client={frontClient} servicesId={frontServicesId} compact />}
                  </button>
                  {hasGrip && resizeGrip(front, column, { left: offset, bottom: frontPosition.bottom, height: gripHeight, color: frontColors.color })}
                </div>;
              }
              const [{ event, start, visualEnd }] = group.blocks;
              const { Icon, label: typeLabel, style: colors } = activityCardAppearance(event, types.get(event.typeId ?? ""));
              const height = (visualEnd - start) * hourHeight / 60;
              const style = {
                top: (start / 60 - startHour) * hourHeight,
                height,
                ...laneStyle,
              };
              const assignees = event.assigneeIds.map((id) => names.get(id)).filter(Boolean).join(", ");
              const client = clientById.get(event.clientKey ?? "");
              const showClient = Boolean(event.meeting || client);
              const servicesId = `${groupPanelId}-${column.key}-${event.id}-services`;
              const time = eventTimeLabel(event);
              const status = activityStatusOf(event);
              const conflict = getConflictLabel(event, column.executive, display);
              const label = [event.title, typeLabel, time, event.meeting ? zoomCardClientName(client) : client?.name, assignees, hasActivityStatus(event) && (event.briefing?.status || activityStatusLabels[status]), conflict].filter(Boolean).join(" · ");
              const adjustable = canAdjustActivitySchedule(event);
              const hasGrip = adjustable && event.end <= display.end;
              const previewing = adjustable && preview?.event.id === event.id;
              return <div key={event.kind + event.id} style={style} className={`group absolute min-w-0 motion-safe:transition-opacity ${previewing ? "opacity-40" : ""}`}>
                <button type="button" title={adjustable ? `${label} · Arrastra para mover` : label} aria-label={label} aria-describedby={client?.serviceInterests?.length ? servicesId : undefined}
                  style={{ ...colors, insetBlock: timelineCardInset }}
                  className={`absolute inset-x-0 flex min-w-0 flex-col justify-center overflow-hidden ${timelineCardSurface} ring-black/15 px-1.5 text-left text-xs leading-tight hover:brightness-95 focus-visible:outline-2 focus-visible:outline-primary ${adjustable ? "cursor-grab select-none active:cursor-grabbing" : ""} ${hasGrip ? "pb-2" : ""}`}
                  onPointerDown={adjustable ? (e) => gesture.begin(e, event, column.key, "move") : undefined}
                  onClick={(e) => { if (!adjustable || !gesture.consumeClick(e)) onSelect(event); }}>
                  <span className="flex w-full min-w-0 items-center gap-1 font-bold">
                    <Icon aria-hidden="true" size={12} className="shrink-0" />
                    <span className="flex-1 truncate">{event.title}</span>
                    {conflict && <ActivityConflictIcon label={conflict} />}
                    {hasActivityStatus(event) && <ActivityStatusIcon status={status} label={event.briefing?.status || undefined} compact />}
                  </span>
                  <span className="w-full tabular-nums">{time}</span>
                  {showClient && <CalendarCardClient client={client} servicesId={servicesId} compact />}
                  {view === "Semana" && assignees && (!showClient || height >= 92) && <span className="w-full truncate">{event.assigneeIds.slice(0,3).map(id => <StaffAvatar key={id} id={id} name={names.get(id) ?? ""} onlyPhoto className="mr-0.5 size-3.5 align-middle"/>)}{assignees}</span>}
                </button>
                {hasGrip && resizeGrip(event, column, { bottom: timelineCardInset, color: colors.color })}
              </div>;
            })}
            {previewBlock && <div aria-hidden="true"
              className="pointer-events-none absolute inset-x-0.5 z-10 overflow-hidden rounded-md border-2 border-primary/60 bg-violet-100 px-2 py-1 text-xs leading-tight text-violet-950 shadow-sm motion-safe:transition-[top,height] motion-safe:duration-150"
              style={{
                top: (previewBlock.start / 60 - startHour) * hourHeight + timelineCardInset,
                height: (activityTimelineCardEnd(previewBlock) - previewBlock.start) * hourHeight / 60 - 2 * timelineCardInset,
              }}>
              <p className="truncate font-bold">{previewBlock.event.title}</p>
              <p className="truncate tabular-nums">{eventTimeLabel(previewBlock.event)}</p>
            </div>}
          </div>;
        })}
      </div>
    </div>
    {selectedGroup && selectedLayout && <section id={groupPanelId} aria-labelledby={`${groupPanelId}-title`}
      className="max-h-[min(32dvh,50%)] shrink-0 space-y-3 overflow-y-auto overscroll-contain border-t border-border p-4"
      onKeyDown={(e) => { if (e.key === "Escape") closeGroup(); }}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 id={`${groupPanelId}-title`} ref={groupHeading} tabIndex={-1} className="font-bold outline-none">{groupCaption(selectedGroup)}</h3>
          <p className="text-sm text-muted first-letter:uppercase">{selectedLayout.column.label} · {groupTimeLabel(selectedGroup)}</p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" className={button} onClick={() => { setOpenGroup(null); onDay(selectedLayout.column.day); }}>Ver día</button>
          <button type="button" className={button} aria-label="Cerrar grupo de actividades" onClick={closeGroup}><X size={16} aria-hidden="true" /></button>
        </div>
      </div>
      {selectedGroup.blocks.some(({ event }) => canAdjustActivitySchedule(event)) &&
        <p className="text-sm text-muted">Arrastra una tarjeta visible para moverla. Para ajustar su duración, haz clic en ella en la cuadrícula para traerla al frente.</p>}
      <ul className="grid gap-2 xl:grid-cols-2">
        {selectedGroup.blocks.map(({ event }) => <li key={event.kind + event.id} className="min-w-0">
          <ActivityAgendaEntry event={event} type={types.get(event.typeId ?? "")} assignees={event.assigneeIds.flatMap((id) => names.get(id) ?? [])}
            client={clientById.get(event.clientKey ?? "")}
            conflictLabel={getConflictLabel(event, undefined, activityDisplayRange(selectedLayout.column.day, startHour * 60, endHour * 60))}
            onSelect={onSelect} />
        </li>)}
      </ul>
    </section>}
  </>;
}

type CalendarEditor = { platform?: MeetingPlatform; mode: "zoom" | "reminder"; date: string; time?: string; event?: CalendarReminder | CalendarZoomMeeting };

export function ActivityCalendar({ tasks, taskOptions, today, initialDate, initialClient, initialMeeting, openNewMeeting, executives, clients: initialClients,
  agencies, initialTypes, initialEvents, zoomConfigured, meetConfigured, meetings, reminders, collectionDues, showCollectionExecutive,
  executiveId, initiallyOnlyMyMeetings }: {
  tasks: DashboardTask[]; taskOptions: TaskOverview["options"];
  today: string; initialDate: string; initialClient: string; initialMeeting?: CalendarZoomMeeting; openNewMeeting: boolean;
  executives: ActivityChoice[]; clients: CalendarClient[]; agencies: ActivityChoice[];
  initialTypes: ActivityTypeChoice[]; initialEvents: ActivityEvent[];
  zoomConfigured: boolean;
  meetConfigured?: boolean; meetings: CalendarZoomMeeting[]; reminders: CalendarReminder[];
  collectionDues: CalendarCollectionDue[]; showCollectionExecutive: boolean;
  executiveId: string; initiallyOnlyMyMeetings: boolean;
}) {
  const router = useRouter();
  const [view, setView] = useState<ActivityCalendarView>("Semana");
  const [selected, setSelected] = useState(initialDate);
  const [eventFilter, setEventFilter] = useState<(typeof eventFilters)[number]["value"]>("all");
  const [network, setNetwork] = useState("");
  const notifyTasks = useInternalUpdates();
  const [taskDay, setTaskDay] = useState("");
  const [taskDialog, setTaskDialog] = useState<{ slot: CalendarSlot } | { task: DashboardTask } | null>(null);
  const [creationSlot, setCreationSlot] = useState<CalendarSlot | null>(null);
  const [calendarEditor, setCalendarEditor] = useState<CalendarEditor | null>(() => initialMeeting || openNewMeeting
    ? { mode: "zoom", date: initialDate, event: initialMeeting } : null);
  const [collectionDay, setCollectionDay] = useState<string | null>(null);
  const [operations, setOperations] = useState<"collections" | "reminders" | null>(null);
  const [reminderToDelete, setReminderToDelete] = useState<CalendarReminder | null>(null);
  const [addedContacts, setAddedContacts] = useState<Record<string, CalendarClient["contacts"]>>({});
  const [showFullDay, setShowFullDay] = useState(false);
  const [showMobileTimeline, setShowMobileTimeline] = useState(false);
  const mobileTimelineId = useId();
  const [showTrash, setShowTrash] = useState(false);
  const trashButton = useRef<HTMLButtonElement>(null);
  const closeTrashButton = useRef<HTMLButtonElement>(null);
  const [filter, setFilter] = useState<string[]>([]);
  const [agencyFilter, setAgencyFilter] = useState<(string | null)[]>([]);
  const [clientFilter, setClientFilter] = useState(initialClient);
  const [onlyMyMeetings, setOnlyMyMeetings] = useState(initiallyOnlyMyMeetings);
  const [types, setTypes] = useState(initialTypes);
  const [editing, setEditing] = useState<OpenEditor | null>(null);
  const initialEventId = useSearchParams().get("evento");
  const [detail, setDetail] = useState<ActivityEvent | null>(() =>
    initialEvents.find(e => e.kind === "meeting" && e.id === initialEventId && (e.meeting || e.briefing)) ?? null);
  const [pendingSchedule, setPendingSchedule] = useState<PendingScheduleChange | null>(null);
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [scheduleError, setScheduleError] = useState("");
  const writingSchedule = useRef(false);
  const scheduleRequest = useRef<{ key: string; id: string } | null>(null);
  const [notice, setNotice] = useState("");
  const [restoreError, setRestoreError] = useState("");
  const [restoring, setRestoring] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const { from, to, days } = activityCalendarRange(selected, view);
  const query = new URLSearchParams({ from, to, ...(showTrash ? { archived: "1" } : {}) }).toString();
  const [loaded, setLoaded] = useState<{ query: string; events: ActivityEvent[]; error?: string }>({ query, events: initialEvents });
  const names = new Map(executives.map(({ id, name }) => [id, name]));
  const clients = initialClients.map((client) => ({ ...client, contacts: [...client.contacts,
    ...(addedContacts[client.id] ?? []).filter(({ id }) => !client.contacts.some((contact) => contact.id === id))] }));
  const clientById = new Map(clients.map((client) => [client.id, client]));
  const agencyNames = new Map(agencies.map(({ id, name }) => [id, name]));
  const typeById = new Map(types.map((type) => [type.id, type]));
  const getConflictLabel: ActivityConflictLabel = (event, executive, display) => activityConflictLabel(event, names, executive, display);
  const filteredExecutives = filter.length ? executives.filter(({ id }) => filter.includes(id)) : executives;
  const loadedPeriod = loaded.query === query;
  const ready = loadedPeriod && !loaded.error;
  const matching = (loadedPeriod ? loaded.events : []).filter((event) => showTrash || filter.length === 0 || event.assigneeIds.some((id) => filter.includes(id)));
  const visible = matching.filter(isVisible);
  const duesByDate = calendarDuesByDate(collectionDues, clientFilter, filter, agencyFilter);
  const filteredDues = [...duesByDate.values()].flat();
  const overdueCount = filteredDues.filter(due => due.status === "OVERDUE").length;
  const posts = usePublications({ clients, client: clientFilter, owners: filter, date: selected, from, to, network,
    onDate(date, client, owner) {
      setSelected(date);
      if (eventFilter !== "social") setEventFilter("all");
      setNetwork("");
      if (clientFilter && clientFilter !== client) setClientFilter("");
      if (filter.length && !filter.includes(owner)) setFilter([]);
    },
    initialDay: useSearchParams().get("publicaciones") === "1" ? initialDate : undefined });
  const tasksByDay = new Map<string, DashboardTask[]>();
  if (!showTrash && !clientFilter && !agencyFilter.length && (eventFilter === "all" || eventFilter === "internal")) {
    for (const task of tasks) {
      if (task.due < from || task.due >= to || (filter.length && !task.owners.some(o => filter.includes(o.id)))) continue;
      const rows = tasksByDay.get(task.due) ?? [];
      rows.push(task);
      tasksByDay.set(task.due, rows);
    }
  }
  const postDays = new Set<string>();
  const { birthdays } = useStaffProfiles();
  const markers = new Map<string, React.ReactElement>();
  const calendarPosts = !showTrash && (eventFilter === "all" || eventFilter === "social") ? posts : undefined;
  if (!showTrash) {
    for (const day of days) {
      const dues = eventFilter === "all" && duesByDate.get(day);
      if (dues) markers.set(day, <CollectionMarker dues={dues} onOpen={() => {
        setCollectionDay(day);
        setOperations("collections");
      }} />);
      if (eventFilter === "all" && !onlyMyMeetings && !clientFilter && !agencyFilter.length) {
        const people = birthdays.filter(b => b.day === day.slice(5) && (!filter.length || filter.includes(b.id)))
          .map(b => names.get(b.id)).filter(Boolean);
        if (people.length) {
          const label = "Cumpleaños de " + people.join(", ");
          markers.set(day, <div className="min-w-0 space-y-1">{markers.get(day)}
            <div title={label} className="rounded-lg bg-pink-50 px-1.5 py-1 text-xs font-semibold text-pink-800 wrap-anywhere">
              <span aria-hidden="true">🎂 </span><span className="sr-only">Cumpleaños de </span>{people.join(", ")}
            </div>
          </div>);
        }
      }
      const dueTasks = tasksByDay.get(day);
      if (dueTasks?.length) {
        const first = dueTasks[0];
        const label = dueTasks.length === 1 ? "1 tarea interna" : dueTasks.length + " tareas internas";
        const summary = dueTasks.map(t => [t.dueTime, t.title].filter(Boolean).join(" ")).join(" · ");
        markers.set(day, <div className="min-w-0 space-y-1">{markers.get(day)}
          <button type="button" className="flex w-full min-w-0 cursor-pointer items-center gap-1 rounded-lg bg-teal-50 px-1.5 py-1 text-left text-xs font-semibold text-teal-900 hover:bg-teal-100"
            onClick={() => dueTasks.length === 1 ? setTaskDialog({ task: first }) : setTaskDay(day)}
            aria-label={label + " del " + day + ". " + summary} title={summary}>
            <ListChecks size={14} className="shrink-0"/><span className="truncate">{dueTasks.length === 1 ? summary : label}</span>
          </button>
        </div>);
      }
      const marker = view === "Mes" && calendarPosts?.marker(day);
      if (marker) {
        postDays.add(day);
        markers.set(day, <div className="min-w-0 space-y-1">{markers.get(day)}{marker}</div>);
      }
    }
  }
  const activeFilters = filter.length + agencyFilter.length + Number(Boolean(clientFilter)) + Number(showFullDay) + Number(onlyMyMeetings) +
    Number(eventFilter !== "all") + Number(Boolean(network));
  const mobileTimeline = view === "Día" && showMobileTimeline;
  const workStart = showFullDay ? 0 : agendaStartHour;
  const workEnd = showFullDay ? 24 : agendaEndHour;
  // Extend the grid for early/late posts without extending anyone's working hours.
  const postHours = view === "Mes" ? [] : (calendarPosts?.rows ?? []).map(row => Number(row.time.slice(0,2)));
  const startHour = Math.min(workStart, ...postHours);
  const endHour = Math.max(workEnd, ...postHours.map(hour => hour + 1));
  const hasOutsideHours = !showFullDay && visible.some(({ start, end }) => start.slice(0, 10) !== end.slice(0, 10) ||
    start.slice(11) < hourLabel(startHour) || end.slice(11) > hourLabel(endHour));
  const date = parseCalendarDate(selected)!;
  const dayHoliday = view === "Día" ? chileanPublicHoliday(selected) : undefined;
  const period = view === "Mes" ? monthDate.format(date) : view === "Día" ? fullDate.format(date)
    : dayLabel.format(parseCalendarDate(days[0])!) + " – " + dayLabel.format(parseCalendarDate(days.at(-1)!)!);

  useEffect(() => {
    if (showTrash) closeTrashButton.current?.focus();
  }, [showTrash]);

  const awaitingClient = !showTrash && visible.some(event => event.kind === "meeting" && event.status === "pending");
  const hasPendingInvitations = meetings.some(({ clientInvitationStatus }) => clientInvitationStatus === "PENDING");
  useEffect(() => {

    const refreshDetails = () => router.refresh();
    window.addEventListener("focus", refreshDetails);
    const timer = hasPendingInvitations ? window.setInterval(refreshDetails, 15_000) : undefined;
    return () => {
      window.removeEventListener("focus", refreshDetails);
      if (timer !== undefined) window.clearInterval(timer);
    };
  }, [hasPendingInvitations, router]);

  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel(calendarUpdateChannel);
    channel.onmessage = () => setRefresh((value) => value + 1);
    return () => channel.close();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let loading = false;
    async function load() {
      if (loading || controller.signal.aborted) return;
      loading = true;
      try {
        const response = await fetch(activityEndpoint + "?" + query, { signal: controller.signal });
        const data = await response.json() as { events?: ActivityEvent[]; error?: string };
        if (!response.ok || !data.events) throw new Error(data.error ?? "No se pudo cargar la agenda.");
        if (!controller.signal.aborted) {
          const events = data.events;
          setLoaded({ query, events });
          setDetail(current => current?.kind === "meeting" && current.status === "pending"
            ? events.find(event => event.kind === "meeting" && event.id === current.id && event.status === "confirmed") ?? current
            : current);
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : "No se pudo cargar la agenda.";
        if (!controller.signal.aborted) setLoaded((previous) => ({ query, events: previous.query === query ? previous.events : [], error: message }));
      } finally {
        loading = false;
      }
    }
    function refreshWhenVisible() {
      if (document.visibilityState === "visible") void load();
    }
    void load();
    const poll = awaitingClient ? window.setInterval(refreshWhenVisible, 30_000) : undefined;
    window.addEventListener("focus", load);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      controller.abort();
      window.clearInterval(poll);
      window.removeEventListener("focus", load);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [query, refresh, awaitingClient]);

  function openDay(day: string) {
    setSelected(day);
    setView("Día");
  }

  function isVisible(event: ActivityEvent) {
    const agencies = event.agencyIds ?? [];
    const matchesAgency = agencyFilter.length === 0 || (hasActivityStatus(event) &&
      (agencies.length ? agencies.some((id) => agencyFilter.includes(id)) : agencyFilter.includes(null)));
    return (eventFilter === "all" || event.kind === eventFilter) &&
      (!onlyMyMeetings || event.kind !== "meeting" || event.assigneeIds.includes(executiveId)) &&
      (!clientFilter || event.clientKey === clientFilter) &&
      matchesAgency;
  }

  function toggleAgency(id: string | null, checked: boolean) {
    setAgencyFilter((current) => checked ? [...current, id] : current.filter((item) => item !== id));
  }

  function clearFilters() {
    setEventFilter("all");
    setNetwork("");
    setFilter([]);
    setAgencyFilter([]);
    setClientFilter("");
    setOnlyMyMeetings(false);
    setShowFullDay(false);
  }

  function closeTrash() {
    setShowTrash(false);
    setRestoreError("");
    requestAnimationFrame(() => trashButton.current?.focus());
  }

  function proposeSchedule(change: PendingScheduleChange) {
    scheduleRequest.current = null;
    setScheduleError("");
    setPendingSchedule(change);
  }

  function editSchedule(event: ActivityEvent, editEndOnly = false) {
    setDetail(null);
    proposeSchedule({ event, start: event.start, end: event.end, mode: "edit", editEndOnly });
  }

  function reviewMeetingStatus(event: ActivityEvent, meetingStatus: ActivityStatus) {
    setDetail(null);
    proposeSchedule({ event, start: event.start, end: event.end, mode: "edit", meetingStatus });
  }

  function reviewArchive(event: ActivityEvent) {
    setDetail(null);
    proposeSchedule({ event, start: event.start, end: event.end, mode: "archive" });
  }

  async function confirmSchedule(start: string, end: string, recipients: string[]) {
    if (!pendingSchedule || writingSchedule.current) return;
    const { event, meetingStatus, mode } = pendingSchedule;
    const archiving = mode === "archive";
    const key = JSON.stringify([start, end, recipients]);
    let request = scheduleRequest.current;
    if (!request || request.key !== key) {
      request = { key, id: crypto.randomUUID() };
      scheduleRequest.current = request;
    }
    writingSchedule.current = true;
    setSavingSchedule(true);
    setScheduleError("");
    try {
      const meetingChange = event.kind === "meeting" ? await saveAgendaMeeting(event, {
        ...(archiving ? { archived: true } : {
          status: meetingStatus, schedule: meetingStatus === "cancelled" ? undefined : { start, end },
        }),
        recipients, requestId: request.id,
      }) : null;
      if (archiving) {
        if (!meetingChange) await updateActivityArchive(event, true);
        removeArchivedEvent(event, meetingChange?.notificationFailed);
        setPendingSchedule(null);
        return;
      }
      const saved = meetingChange?.event ?? await updateActivitySchedule(event, start, end, request.id);
      setLoaded((current) => ({
        ...current,
        events: current.events.map((item) => item.kind === saved.kind && item.id === saved.id ? saved : item),
      }));
      setSelected(saved.start.slice(0, 10));
      setPendingSchedule(null);
      const message = meetingStatus === "cancelled" ? "Reunión cancelada. Se liberó el horario."
        : meetingStatus ? "Reunión reactivada. El cambio quedó registrado en el historial."
          : meetingChange ? "Horario de la reunión actualizado. El cambio quedó registrado en el historial."
            : "Horario actualizado. El cambio quedó registrado en Notas.";
      setNotice([message, meetingChange?.accessNotice, meetingChange?.notificationFailed && "Algunos avisos no se pudieron enviar."].filter(Boolean).join(" "));
      announceCalendarChange();
      setRefresh((value) => value + 1);
      if (meetingChange) router.refresh();
    } catch (error) {
      setScheduleError(error instanceof Error ? error.message : archiving ? "No se pudo mover el evento a la papelera." : "No se pudo actualizar el horario.");
      if (event.meeting) setPendingSchedule((current) => current ? { ...current, columnKey: undefined } : current);
    } finally {
      writingSchedule.current = false;
      setSavingSchedule(false);
    }
  }

  function activityStatusChanged(updated: ActivityEvent) {
    function merge(event: ActivityEvent) {
      if (event.kind !== updated.kind || event.id !== updated.id) return event;
      if (event.kind === "activity" && (event.version ?? "") > (updated.version ?? "")) return event;
      return { ...updated, conflicts: activityBlocksSchedule(updated) ? event.conflicts : undefined };
    }

    setDetail((current) => current ? merge(current) : current);
    setLoaded((current) => ({ ...current, events: current.events.map(merge) }));
    announceCalendarChange();
    setRefresh((value) => value + 1);
  }

  function removeFromCurrentList(event: ActivityEvent) {
    setLoaded((previous) => ({ ...previous, events: previous.events.filter(({ id, kind }) => id !== event.id || kind !== event.kind) }));
  }

  function removeArchivedEvent(event: ActivityEvent, notificationFailed?: boolean) {
    announceCalendarChange();
    removeFromCurrentList(event);
    const label = event.kind === "meeting" ? "Reunión" : "Actividad";
    setNotice(`${label} movida a la papelera.${notificationFailed ? " Algunos avisos no se pudieron enviar." : ""}`);
    setRefresh((n) => n + 1);
    if (event.kind === "meeting") router.refresh();
  }

  async function restoreActivity(event: ActivityEvent) {
    if (restoring) return;
    setRestoring(stackEventKey(event));
    setRestoreError("");
    setNotice("");
    try {
      if (event.kind === "meeting") {
        await saveAgendaMeeting(event, { archived: false, requestId: crypto.randomUUID() });
        router.refresh();
      } else {
        await updateActivityArchive(event, false);
      }
      announceCalendarChange();
      removeFromCurrentList(event);
      setNotice(event.kind === "meeting" ? "Reunión recuperada en el calendario." : "Actividad recuperada en el calendario.");
    } catch (error) {
      setRestoreError(error instanceof Error ? error.message : "No se pudo recuperar el evento.");
    } finally {
      setRestoring(null);
      setRefresh((n) => n + 1);
    }
  }

  const columns = showTrash || view === "Mes" ? [] : view === "Día" ? filteredExecutives.map(({ id, name }) => {
    const assigned = matching.filter(event => event.assigneeIds.includes(id));
    const work = activityIntervals(assigned.filter(activityBlocksSchedule), selected, workStart * 60, workEnd * 60);
    return { key: id, day: selected, label: name, executive: id, occupied: ready ? occupiedActivityMinutes(work) : undefined,
      intervals: activityIntervals(assigned.filter(isVisible), selected, startHour * 60, endHour * 60) };
  }) : days.map((day) => ({ key: day, day, label: dayLabel.format(parseCalendarDate(day)!), intervals: activityIntervals(visible, day, startHour * 60, endHour * 60) }));
  const detailConflicts = detail && (loadedPeriod ? loaded.events.find(
    (event) => event.kind === detail.kind && event.id === detail.id,
  ) ?? detail : detail).conflicts;

  return <div className="flex min-h-0 min-w-0 flex-1 flex-col">
    <DashboardPageHeader icon="actividades" title="Calendario" eyebrow="Agenda del equipo"
      action={{ label: "Nuevo", onClick: () => setCreationSlot({ date: selected }) }} />
    <section aria-label="Calendario de actividades, reuniones y publicaciones" className="flex min-h-0 min-w-0 flex-1 flex-col bg-white">
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <div className="shrink-0 space-y-2 border-b border-border px-3 py-2">
          <div className="relative flex flex-wrap items-center gap-2 sm:gap-x-2.5">
            <h2 className="min-w-0 basis-full text-lg font-bold capitalize sm:min-w-40 sm:flex-1 sm:basis-40">{period}</h2>
            <div className="flex max-w-full flex-wrap items-center gap-1.5">
              <button type="button" aria-label="Periodo anterior" className={button} onClick={() => setSelected(moveActivityCalendar(selected, view, -1))}><ChevronLeft size={17} /></button>
              <button type="button" aria-label="Periodo siguiente" className={button} onClick={() => setSelected(moveActivityCalendar(selected, view, 1))}><ChevronRight size={17} /></button>
              <button type="button" className={button} onClick={() => setSelected(today)}>Hoy</button>
              <input type="date" aria-label="Ir a fecha" value={selected} onChange={(e) => { if (parseCalendarDate(e.target.value)) setSelected(e.target.value); }}
                className="min-h-10 min-w-0 rounded-xl border border-border bg-white px-2 text-sm" />
            </div>
            <div role="group" aria-label="Vista de actividades" className="flex shrink-0 rounded-xl border border-border bg-slate-50 p-1">
              {views.map((item) => <button type="button" key={item} aria-pressed={view === item} onClick={() => setView(item)}
                className={`min-h-9 rounded-lg px-2.5 text-sm font-semibold sm:px-3 ${view === item ? "bg-white text-primary shadow-sm" : "text-muted hover:text-foreground"}`}>{item}</button>)}
            </div>
            {!showTrash && <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
              <button type="button" className={button} onClick={() => { setCollectionDay(null); setOperations("collections"); }}>
                <Wallet size={16} aria-hidden="true" /> Cobros
                {overdueCount > 0 && <span className="rounded-full bg-rose-100 px-2 py-0.5 text-xs text-rose-900">{overdueCount} vencido{overdueCount === 1 ? "" : "s"}</span>}
              </button>
              <button type="button" className={button} onClick={() => setOperations("reminders")}>
                <Bell size={16} aria-hidden="true" /> Recordatorios
              </button>
              <button type="button" className={button} onClick={() => posts.open()}>
                <Megaphone size={16} aria-hidden="true" /> Publicaciones
                <span className="rounded-full bg-primary/10 px-2 text-xs text-primary">{posts.rows.length}</span>
              </button>
              <button ref={trashButton} type="button" className={button} onClick={() => setShowTrash(true)}>
                <Trash2 size={16} aria-hidden="true" /> Papelera
              </button>
              <details className="sm:relative">
                <summary className={button + " cursor-pointer list-none"}><SlidersHorizontal size={16} aria-hidden="true" /> Filtros
                  {activeFilters > 0 && <span className="rounded-full bg-primary/10 px-2 text-xs text-primary">{activeFilters}</span>}
                </summary>
                <div className="absolute right-0 z-40 mt-2 max-h-[min(28rem,55dvh)] w-64 max-w-full overflow-y-auto rounded-xl border border-border bg-white p-3 shadow-lg sm:max-w-[calc(100vw_-_3.5rem)]">
                  <fieldset className="mb-3 space-y-2 border-b border-border pb-3">
                    <legend className="text-sm font-semibold">Tipo de evento</legend>
                    <div className="grid grid-cols-2 rounded-xl border border-border bg-slate-50 p-1">
                      {eventFilters.map(({ value, label }) => <button key={value} type="button" aria-pressed={eventFilter === value}
                        onClick={() => {
                          setEventFilter(value);
                          if (value !== "social") setNetwork("");
                          if (value === "internal") { setClientFilter(""); setAgencyFilter([]); }
                        }}
                        className="min-h-9 rounded-lg px-1 text-xs font-semibold text-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary aria-pressed:bg-white aria-pressed:text-primary aria-pressed:shadow-sm">
                        {label}
                      </button>)}
                    </div>
                    {eventFilter === "social" && <label className="block text-sm font-semibold">Red social
                      <select className="mt-1 block min-h-9 w-full rounded-lg border border-border bg-white px-2 text-sm font-normal"
                        value={network} onChange={event => setNetwork(event.target.value)}>
                        <option value="">Todas las redes</option>
                        {networks.map(name => <option key={name}>{name}</option>)}
                      </select>
                    </label>}
                  </fieldset>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold">Ejecutivos</p>
                    {filter.length > 0 && <button className="text-xs font-semibold text-primary" type="button" onClick={() => setFilter([])}>Mostrar todos</button>}
                  </div>
                  <div className="mt-1 max-h-40 space-y-1 overflow-y-auto">
                    {executives.map(({ id, name }) => <label className="flex min-h-8 items-center gap-2 text-sm" key={id}>
                      <input type="checkbox" className="accent-primary" checked={filter.includes(id)}
                        onChange={(e) => { const checked = e.target.checked; setFilter((current) => checked ? [...current, id] : current.filter((item) => item !== id)); }} /><StaffAvatar id={id} name={name} onlyPhoto className="size-6"/>{name}
                    </label>)}
                  </div>
                  <fieldset className="mt-2 border-t border-border pt-2">
                    <legend className="text-sm font-semibold">Agencias</legend>
                    {agencyFilter.length > 0 && <button type="button" onClick={() => setAgencyFilter([])}
                      className="text-xs font-semibold text-primary hover:underline">Mostrar todas las agencias</button>}
                    <div className="max-h-28 space-y-1 overflow-y-auto">
                      {agencies.map(({ id, name, active }) => <label key={id} className="flex min-h-8 items-center gap-2 text-sm">
                        <input type="checkbox" className="accent-primary" checked={agencyFilter.includes(id)}
                          onChange={(event) => toggleAgency(id, event.target.checked)} />{name}
                        {active === false && <span className="text-xs text-muted">(inactiva)</span>}
                      </label>)}
                      <label className="flex min-h-8 items-center gap-2 text-sm">
                        <input type="checkbox" className="accent-primary" checked={agencyFilter.includes(null)}
                          onChange={(event) => toggleAgency(null, event.target.checked)} />Sin agencia
                      </label>
                    </div>
                  </fieldset>
                  <label className="mt-2 flex min-h-10 items-center gap-2 px-3 text-sm font-semibold">
                    <input type="checkbox" className="accent-primary" checked={showFullDay} onChange={(e) => setShowFullDay(e.target.checked)} /> Mostrar 24 horas
                  </label>
                  <div className="mt-2 border-t border-border pt-2">
                    <button type="button" onClick={clearFilters} disabled={activeFilters === 0}
                      className={button + " w-full text-primary disabled:opacity-50"}>
                      Limpiar filtros
                    </button>
                  </div>
                </div>
              </details>
              <ActivityLegendHelp />
            </div>}
          </div>
          {!showTrash && view === "Día" && <>
            <button type="button" aria-controls={mobileTimelineId} aria-expanded={mobileTimeline}
              className="block min-h-9 text-sm font-semibold text-primary hover:underline lg:hidden"
              onClick={() => setShowMobileTimeline((current) => !current)}>
              {mobileTimeline ? "Volver a la agenda" : "Ver disponibilidad por ejecutivo"}
            </button>
            <p className={`text-xs text-muted ${mobileTimeline ? "" : "hidden lg:block"}`}>
              {showFullDay ? "Disponibilidad de 24 horas." : "Disponibilidad de 07:00 a 20:00."}
            </p>
          </>}
          {!showTrash && view !== "Mes" && hasOutsideHours && <button type="button" className="text-sm font-semibold text-primary hover:underline"
            onClick={() => setShowFullDay(true)}>Ver horario completo</button>}
          {(notice || !loadedPeriod) && <p role="status" className="text-sm text-muted">{!loadedPeriod ? "Cargando…" : notice}</p>}
          {loadedPeriod && loaded.error && <p role="alert" className="text-sm text-rose-700">{loaded.error} <button type="button" className="font-semibold underline" onClick={() => setRefresh((n) => n + 1)}>Reintentar</button></p>}
        </div>
        <div className="flex min-h-36 flex-1 flex-col">
          {showTrash ? <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
            <div className="flex items-center justify-between gap-3">
              <h3 className="font-bold">Papelera del calendario</h3>
              <button ref={closeTrashButton} type="button" aria-label="Cerrar papelera" title="Cerrar papelera"
                className="inline-grid size-10 shrink-0 place-items-center rounded-xl border border-border text-muted hover:bg-slate-50 hover:text-foreground"
                onClick={closeTrash} disabled={restoring !== null}><X size={18} aria-hidden="true" /></button>
            </div>
            <p className="text-sm text-muted">Elige el periodo en que se programó la actividad o reunión para recuperarla.</p>
            {restoreError && <p role="alert" className="text-sm text-rose-700">{restoreError}</p>}
            {ready && matching.length === 0 && <p className="text-sm text-muted">Sin actividades ni reuniones eliminadas en este periodo.</p>}
            {matching.length > 0 && <ul className="divide-y divide-border">
              {matching.map((event) => <li key={stackEventKey(event)} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div className="min-w-0">
                  <p className="break-words font-semibold">{event.title}</p>
                  <p className="text-sm text-muted">{event.kind === "meeting" ? "Reunión en línea" : "Actividad"} · {fullDate.format(parseCalendarDate(event.start.slice(0, 10))!)} · {eventTimeLabel(event)}</p>
                  <p className="text-sm text-muted">{event.assigneeIds.map((id) => names.get(id)).filter(Boolean).join(", ")}</p>
                </div>
                <button type="button" className={button} disabled={restoring !== null} aria-label={`Recuperar ${event.title}`} onClick={() => void restoreActivity(event)}>
                  {restoring === stackEventKey(event) ? "Recuperando…" : "Recuperar"}
                </button>
              </li>)}
            </ul>}
            </div> : view === "Mes" ? <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain max-lg:[@media(max-height:640px)]:overflow-visible">
              <ActivityMonth postDays={postDays} duesByDate={eventFilter === "all" ? duesByDate : new Map()} markers={markers} key={selected.slice(0, 7)} days={days} today={today} selected={selected} events={visible}
                types={typeById} clientById={clientById} ready={ready} getConflictLabel={getConflictLabel} onSelect={setDetail} onSelectDay={setSelected} onOpenDay={openDay} />
            </div>
            : <>
              <div id={mobileTimelineId} className={`min-h-0 flex-1 flex-col ${mobileTimeline ? "flex" : "hidden lg:flex"}`}>
                {dayHoliday && <div className="shrink-0 border-b border-border px-3 py-2 sm:px-4"><ActivityHoliday name={dayHoliday} /></div>}
                {view === "Día" && markers.has(selected) && <div className="shrink-0 border-b border-border px-3 py-1.5">{markers.get(selected)}</div>}
                <Timeline posts={calendarPosts} availableMinutes={(workEnd - workStart) * 60} markers={markers} columns={columns} view={view} selected={selected} ready={ready} startHour={startHour} endHour={endHour} names={names} clientById={clientById}
                  types={typeById} getConflictLabel={getConflictLabel} pendingSchedule={pendingSchedule}
                  onProposeSchedule={(proposal) => proposeSchedule({ ...proposal, mode: proposal.action })} onEditSchedule={editSchedule}
                  onCreate={setCreationSlot} onSelect={setDetail} onDay={openDay} />
              </div>
              {!mobileTimeline && <ActivityMobileAgenda posts={calendarPosts} markers={markers} days={days} events={visible} types={typeById} names={names} clientById={clientById} ready={ready}
                startMinute={startHour * 60} endMinute={endHour * 60} getConflictLabel={getConflictLabel} onSelect={setDetail} />}
            </>}
        </div>
      </div>
      {!showTrash && eventFilter === "social" && posts.legend}
      {!showTrash && eventFilter !== "social" && <ActivityLegend showMeetings={eventFilter !== "activity"} showConflicts={visible.some((event) => event.conflicts?.length)} />}
    </section>
    {posts.drawer}
    {posts.modal}
    {taskDay && <DashboardFormModal eyebrow="Tareas internas" title={fullDate.format(parseCalendarDate(taskDay)!)} onClose={() => setTaskDay("")}>
      <div className="divide-y divide-border overflow-y-auto p-3">
        {tasksByDay.get(taskDay)?.map(task => <button key={task.id} type="button"
          className="block w-full cursor-pointer rounded-xl p-3 text-left text-sm hover:bg-teal-50"
          onClick={() => { setTaskDay(""); setTaskDialog({ task }); }}>
          <strong className="wrap-anywhere">{task.dueTime && task.dueTime + " · "}{task.title}</strong>
          <span className="block text-xs text-muted">{states[task.status]} · {task.owners.map(o => o.name).join(", ")}</span>
        </button>)}
      </div>
    </DashboardFormModal>}
    {taskDialog && <InternalTaskDialog today={today} options={taskOptions}
      initial={"slot" in taskDialog ? { kind: "create" } : { kind: "state", task: taskDialog.task }}
      slot={"slot" in taskDialog ? taskDialog.slot : undefined}
      onClose={() => setTaskDialog(null)} onSaved={(message, due) => {
        if (due) {
          setSelected(due); setClientFilter(""); setAgencyFilter([]); setFilter([]);
          if (eventFilter !== "internal") setEventFilter("all");
          setNetwork("");
        }
        setTaskDialog(null); setNotice(message); notifyTasks();
      }}/>}
    {creationSlot && <DashboardFormModal eyebrow="Calendario" title="Agregar al calendario" onClose={() => setCreationSlot(null)}>
      <div className="grid grid-cols-1 gap-2 p-4 sm:grid-cols-2">
        <button type="button" className={button} onClick={() => {
          setCreationSlot(null);
          setEditing({ start: creationSlot.date + "T" + (creationSlot.time ?? "09:00"), executive: creationSlot.executive });
        }}><CalendarClock size={16} aria-hidden="true" /> Actividad interna</button>
        {([
          { platform: "zoom", label: "Reunión de Zoom", enabled: zoomConfigured },
          { platform: "meet", label: "Reunión de Meet", enabled: meetConfigured },
        ] as const).map(({ platform, label, enabled }) => (
          <button key={platform} type="button" className={`${button} disabled:opacity-50`}
            disabled={!enabled}
            onClick={() => {
              setCreationSlot(null);
              setCalendarEditor({ mode: "zoom", platform, date: creationSlot.date, time: creationSlot.time });
            }}>
            <Video size={16} aria-hidden="true" /> {label}
          </button>
        ))}
        <button type="button" className={button} onClick={() => {
          setCreationSlot(null);
          setCalendarEditor({ mode: "reminder", date: creationSlot.date, time: creationSlot.time });
        }}><Bell size={16} aria-hidden="true" /> Recordatorio</button>
        <button type="button" className={button} onClick={() => {
          setTaskDialog({ slot: creationSlot });
          setCreationSlot(null);
        }}><ListChecks size={16} aria-hidden="true" /> Tarea interna</button>
        <button type="button" className={button} onClick={() => {
          setCreationSlot(null);
          posts.create(creationSlot);
        }}><Megaphone size={16} aria-hidden="true" /> Publicación en redes</button>
      </div>
    </DashboardFormModal>}
    {detail && <ActivityDetails event={detail} type={typeById.get(detail.typeId ?? "")} client={clientById.get(detail.clientKey ?? "")} clients={clients}
      meetingDetails={meetings.find(({ id }) => id === detail.id)}
      executives={detail.assigneeIds.flatMap((id) => names.get(id) ?? [])} agencies={(detail.agencyIds ?? []).flatMap((id) => agencyNames.get(id) ?? [])}
      conflicts={detailConflicts ?? []} executiveNames={names}
      onStatusChange={activityStatusChanged} onArchive={() => reviewArchive(detail)}
      onClientChange={(updated) => { activityStatusChanged(updated); router.refresh(); }}
      onClose={() => setDetail(null)} onEdit={() => { setDetail(null); setEditing({ start: detail.start, event: detail }); }}
      onEditMeeting={(meeting) => { setDetail(null); setCalendarEditor({ mode: "zoom", date: meeting.date, event: meeting }); }}
      onReschedule={() => editSchedule(detail)} onReviewMeetingStatus={(status) => reviewMeetingStatus(detail, status)} />}
    {operations && <CalendarOperationsDialog kind={operations} from={from} to={to} period={period} collectionDay={collectionDay} client={clientFilter}
      clients={clients} reminders={reminders} dues={filteredDues} showExecutive={showCollectionExecutive}
      onClose={() => { setCollectionDay(null); setOperations(null); }}
      onEditReminder={(reminder) => {
        setOperations(null);
        setCalendarEditor({ mode: "reminder", date: reminder.date, event: reminder });
      }}
      onDeleteReminder={(reminder) => { setOperations(null); setReminderToDelete(reminder); }} />}
    {reminderToDelete && <DeleteActivityDialog activity={reminderToDelete} participants={executives}
      clientEmail={reminderToDelete.notificationTargets?.clientEmail ?? clientById.get(reminderToDelete.clientKey ?? "")
        ?.contacts.find(({ id }) => id === reminderToDelete.contactId)?.email ?? ""}
      onClose={() => { setReminderToDelete(null); setOperations("reminders"); }}
      onDeleted={(_, message) => {
        setReminderToDelete(null);
        setOperations("reminders");
        setNotice(["Recordatorio eliminado.", message].filter(Boolean).join(" "));
        router.refresh();
      }} />}
    {calendarEditor && <CalendarSlotDialog initialMode={calendarEditor.mode} initialPlatform={calendarEditor.platform} date={calendarEditor.date} initialTime={calendarEditor.time} today={today}
      editing={calendarEditor.event} zoomConfigured={zoomConfigured} meetConfigured={meetConfigured} clients={clients} participants={executives} agencies={agencies}
      initialClientKey={clientFilter} onClose={() => setCalendarEditor(null)}
      onContactAdded={(id, contact) => setAddedContacts((current) => ({ ...current, [id]: [...(current[id] ?? []), contact] }))}
      onSaved={(reminder, message) => {
        setCalendarEditor(null);
        setSelected(reminder.date);
        setOperations("reminders");
        setNotice([calendarEditor.event ? "Recordatorio actualizado." : "Recordatorio guardado.", message].filter(Boolean).join(" "));
        router.refresh();
      }}
      onMeetingSaved={(meeting, message) => {
        announceCalendarChange();
        setSelected(meeting.date);
        setNotice([calendarEditor.event ? "Reunión actualizada." : "Reunión agendada.", message].filter(Boolean).join(" "));
        setRefresh((n) => n + 1);
        router.refresh();
      }} />}
    {pendingSchedule && <ActivityScheduleDialog change={pendingSchedule} editEndOnly={pendingSchedule.editEndOnly}
      executives={executives} saving={savingSchedule} error={scheduleError} onCancel={() => { if (!writingSchedule.current) setPendingSchedule(null); }}
      onConfirm={(start, end, recipients) => void confirmSchedule(start, end, recipients)} />}
    {editing && <ActivityEditor event={editing.event} initialStart={editing.start} initialAssignees={editing.executive ? [editing.executive] : filter}
      executives={executives} clients={clients} agencies={agencies} types={types} onClose={() => { setEditing(null); setRefresh((n) => n + 1); }}
      onTypeAdded={(added) => setTypes((current) => [...current.filter(({ id }) => id !== added.id), added].sort((a, b) => a.name.localeCompare(b.name, "es")))}
      onArchived={() => {
        if (editing.event) removeArchivedEvent(editing.event);
        setEditing(null);
      }}
      onSaved={(event) => {
        announceCalendarChange();
        setEditing(null);
        setSelected(event.start.slice(0, 10));
        setNotice("Actividad guardada.");
        setRefresh((n) => n + 1);
      }} />}
  </div>;
}
