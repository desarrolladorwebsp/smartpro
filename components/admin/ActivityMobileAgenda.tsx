import { StaffAvatar } from "./StaffProfiles";
import type { CollectionMarkers } from "./CalendarCollectionRow";
import type { CalendarPublications } from "./Publications";
import { publicationSlots } from "@/lib/work-activities/publication-timeline";
import { AlertTriangle } from "lucide-react";
import { useId } from "react";

import { ActivityHoliday, ActivityStatusIcon, CalendarCardClient, activityCardAppearance, zoomCardClientName, type ActivityConflictLabel } from "@/components/admin/ActivityCalendarEntries";
import { eventTimeLabel } from "@/components/admin/ActivityEditor";
import type { CalendarClient } from "./calendar-types";
import { parseCalendarDate } from "@/lib/calendar-slots";
import { activityDisplayRange, activityIntervals, activityStatusLabels, activityStatusOf, hasActivityStatus, type ActivityEvent, type ActivityTypeChoice } from "@/lib/work-activities/calendar";
import { chileanPublicHoliday } from "@/lib/work-activities/chilean-holidays";

const dateLabel = new Intl.DateTimeFormat("es-CL", {
  weekday: "long",
  day: "numeric",
  month: "long",
  timeZone: "UTC",
});

export function ActivityAgendaEntry({ event, type, assignees, client, conflictLabel, onSelect }: {
  event: ActivityEvent;
  type?: ActivityTypeChoice;
  assignees: string[];
  client?: CalendarClient;
  conflictLabel?: string;
  onSelect: (event: ActivityEvent) => void;
}) {
  const { Icon, label, style } = activityCardAppearance(event, type);
  const servicesId = useId();
  const time = eventTimeLabel(event);
  const status = activityStatusOf(event);
  const statusLabel = hasActivityStatus(event) ? event.briefing?.status || activityStatusLabels[status] : "";
  const people = assignees.join(", ") || "Sin ejecutivo asignado";

  return <button
    type="button"
    style={style}
    aria-label={[event.title, label, time, event.meeting ? zoomCardClientName(client) : client?.name, people, statusLabel, conflictLabel].filter(Boolean).join(" · ")}
    aria-describedby={event.meeting && client?.serviceInterests?.length ? servicesId : undefined}
    onClick={() => onSelect(event)}
    className="flex min-h-11 w-full min-w-0 items-start gap-2 rounded-lg px-3 py-2.5 text-left leading-snug hover:brightness-95 focus-visible:outline-2 focus-visible:outline-primary"
  >
    <Icon size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
    <span className="flex min-w-0 flex-1 flex-col gap-1 wrap-anywhere">
      <span className="text-sm font-semibold">{event.title}</span>
      <span className="text-xs tabular-nums">{label} · {time}</span>
      {event.meeting && <CalendarCardClient client={client} servicesId={servicesId} />}
      <span className="text-xs">{event.assigneeIds.slice(0,3).map(id => <StaffAvatar key={id} id={id} name="" onlyPhoto className="mr-1 size-5 align-middle"/>)}{people}{!event.meeting && client && ` · ${client.name}`}</span>
      {conflictLabel && <span className="inline-flex w-fit max-w-full items-start gap-1 rounded bg-rose-100 px-1.5 py-0.5 text-xs font-semibold text-rose-900">
        <AlertTriangle size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
        {conflictLabel}
      </span>}
    </span>
    {hasActivityStatus(event) && <ActivityStatusIcon status={status} label={event.briefing?.status || undefined} />}
  </button>;
}

function minuteLabel(minute: number) {
  return `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
}

export function ActivityMobileAgenda({ posts, markers, days, events, types, names, clientById, startMinute, endMinute, ready, getConflictLabel, onSelect }: {
  posts?: CalendarPublications;
  markers: CollectionMarkers;
  days: readonly string[];
  events: ActivityEvent[];
  types: ReadonlyMap<string, ActivityTypeChoice>;
  names: ReadonlyMap<string, string>;
  clientById: ReadonlyMap<string, CalendarClient>;
  startMinute: number;
  endMinute: number;
  ready: boolean;
  getConflictLabel: ActivityConflictLabel;
  onSelect: (event: ActivityEvent) => void;
}) {
  const agenda = days.flatMap((day) => {
    const groups = new Map<number, ActivityEvent[]>();
    for (const { event, start } of activityIntervals(events, day, startMinute, endMinute)) {
      const group = groups.get(start);
      if (group) group.push(event);
      else groups.set(start, [event]);
    }
    const slots = new Map(publicationSlots(posts?.byDay.get(day) ?? []).map(slot => [slot.start, slot.rows]));
    const times = [...new Set([...groups.keys(), ...slots.keys()])].sort((a,b) => a-b);
    const holiday = chileanPublicHoliday(day);
    return times.length || holiday || markers.has(day) ? [{ day, holiday, groups, times, slots, display: activityDisplayRange(day, startMinute, endMinute) }] : [];
  });

  return <section aria-label="Agenda cronológica" aria-busy={!ready || undefined} className="min-h-0 flex-1 divide-y divide-border overflow-y-auto overscroll-contain [@media(max-height:640px)]:overflow-visible lg:hidden">
    {ready && !agenda.length && <p className="p-4 text-sm text-muted">Sin actividades en el horario seleccionado.</p>}
    {agenda.map(({ day, holiday, groups, times, slots, display }) => <section key={day} className={`space-y-4 p-3 sm:px-4 ${holiday ? "bg-slate-100" : ""}`}>
      <div className="space-y-1">
        <h3 className="text-sm font-bold capitalize"><time dateTime={day}>{dateLabel.format(parseCalendarDate(day)!)}</time></h3>
        {holiday && <ActivityHoliday name={holiday} />}
        {markers.get(day)}
      </div>
      {ready && !times.length && days.length === 1 && <p className="text-sm text-muted">Sin actividades en el horario seleccionado.</p>}
      {times.map(hour => {
        const group = groups.get(hour) ?? [];
        const slot = slots.get(hour);
        return <div key={hour} className="space-y-2">
        <h4 className="flex flex-wrap items-baseline gap-x-2 text-sm font-semibold tabular-nums">
          <time dateTime={`${day}T${minuteLabel(hour)}`}>{minuteLabel(hour)}</time>
          {group.length > 1 && <span className="text-xs font-medium text-muted">{group.length} en agenda</span>}
        </h4>
        <ul className="space-y-1.5">
          {group.map((event) => <li key={`${event.kind}:${event.id}`}>
            <ActivityAgendaEntry
              event={event}
              type={types.get(event.typeId ?? "")}
              assignees={event.assigneeIds.flatMap((id) => names.get(id) ?? [])}
              client={clientById.get(event.clientKey ?? "")}
              conflictLabel={getConflictLabel(event, undefined, display)}
              onSelect={onSelect}
            />
          </li>)}
          {slot && <li>{posts?.marker(day, slot)}</li>}
        </ul>
      </div>})}
    </section>)}
  </section>;
}
