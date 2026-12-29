import { meetingLinkLabel, meetingPlatform } from "@/lib/meeting-platform";
import type { CollectionMarkers } from "./CalendarCollectionRow";
import { useEffect, useId, useRef, useState } from "react";
import { AlertTriangle, CalendarClock, CalendarOff, Check, Clapperboard, Clock3, Film, FolderUp, Info, ListTodo, Megaphone, Radio, StickyNote, Trash2, Video, Wallet, X, type LucideIcon } from "lucide-react";

import { activityEndpoint, eventTimeLabel } from "@/components/admin/ActivityEditor";
import { ActivityNotes } from "@/components/admin/ActivityNotes";
import { AgendaMeetingClientEditor, AgendaMeetingHistory, saveAgendaMeeting } from "@/components/admin/AgendaMeetingActions";
import { ClientServiceIcons } from "./ClientServiceInterests";
import { CalendarInvitationActions } from "./DashboardCalendar";
import type { CalendarClient, CalendarZoomMeeting } from "./calendar-types";
import { parseCalendarDate } from "@/lib/calendar-slots";
import {
  activityCategories, activityCategoryLabels, activityCategoryStyles, activityDisplayRange, activityIntervals, activityStatuses, activityStatusLabels,
  activityStatusOf, canAdjustActivitySchedule, hasActivityStatus, meetingHasEnded, visibleActivityConflicts, type ActivityCategory, type ActivityEvent, type ActivityScheduleConflict, type ActivityStatus, type ActivityTypeChoice,
} from "@/lib/work-activities/calendar";
import { chileanPublicHoliday } from "@/lib/work-activities/chilean-holidays";

const weekdays = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const monthLimit = 5;
const dateLabel = new Intl.DateTimeFormat("es-CL", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const categoryIcons: Record<ActivityCategory, LucideIcon> = {
  recording: Video,
  "new-recording": Clapperboard,
  editing: Film,
  delivery: FolderUp,
  publication: Radio,
  closure: CalendarOff,
  other: ListTodo,
};
const meetingColors = { background: "#C8E1FF", foreground: "#153F70" };
const podcastTypeId = "record-podcast";
const podcastColors = { background: "#F8D4CF", foreground: "#752E35" };
const statusAppearance: Record<ActivityStatus, { Icon: LucideIcon; background: string; foreground: string }> = {
  pending: { Icon: Clock3, background: "#FFD54F", foreground: "#5A3E00" },
  cancelled: { Icon: X, background: "#FEE2E2", foreground: "#B91C1C" },
  confirmed: { Icon: Check, background: "#E2E8F0", foreground: "#475569" },
  completed: { Icon: Check, background: "#6EE7A0", foreground: "#0F5132" },
};
const executiveList = new Intl.ListFormat("es-CL");

export function zoomCardClientName(client: CalendarClient | undefined) {
  return client?.name || "Sin cliente asociado";
}

export function CalendarCardClient({ client, servicesId, compact }: {
  client?: CalendarClient; servicesId: string; compact?: boolean;
}) {
  const name = zoomCardClientName(client);
  const services = client?.serviceInterests ?? [];
  return <span className="@container flex w-full min-w-0 items-start gap-1 text-xs leading-tight">
    {services.length > 0 && <span className={`flex min-w-0 shrink-0 ${compact ? "" : "max-w-1/2"}`}>
      <ClientServiceIcons services={services} descriptionId={servicesId} compact={compact} />
    </span>}
    <span className={`min-w-0 ${compact ? "truncate" : "wrap-anywhere"}`} title={name}>{name}</span>
  </span>;
}

function background({ background, foreground }: { background: string; foreground: string }) {
  return { backgroundColor: background, color: foreground };
}

export function activityCardAppearance(event: ActivityEvent, type?: ActivityTypeChoice) {
  if (event.briefing && !event.meeting) return { Icon: CalendarClock, label: "Reunión · " + event.briefing.modality, style: background(meetingColors) };
  if (event.kind === "meeting") return event.meeting
    ? { Icon: Video, label: "Reunión de " + meetingLinkLabel(event.meeting.joinUrl), style: background(meetingColors) }
    : { Icon: CalendarClock, label: "Bloque reservado", style: background(activityCategoryStyles.closure) };
  const category = type?.category ?? "other";
  const isPodcast = event.typeId === podcastTypeId || type?.name.toLocaleLowerCase("es-CL") === "grabar podcast";
  const colors = isPodcast ? podcastColors : activityCategoryStyles[category];
  return { Icon: categoryIcons[category], label: type?.name ?? "Actividad", style: background(colors) };
}

export function ActivityStatusIcon({ status, label = activityStatusLabels[status], compact = false }: { status: ActivityStatus; label?: string; compact?: boolean }) {
  const { Icon, ...colors } = statusAppearance[status];
  return <span role="img" aria-label={label} title={label}
    className={`inline-grid shrink-0 place-items-center ${compact ? "size-3.5 rounded-sm" : "size-5 rounded-md"}`}
    style={background(colors)}>
    <Icon size={compact ? 10 : 13} strokeWidth={2.5} aria-hidden="true" />
  </span>;
}

function conflictNames(ids: Iterable<string>, names: ReadonlyMap<string, string>) {
  return executiveList.format([...ids].flatMap((id) => names.get(id) ?? []));
}

export type ActivityConflictLabel = (event: ActivityEvent, executive?: string,
  display?: Pick<ActivityEvent, "start" | "end">) => string | undefined;

export function activityConflictLabel(event: ActivityEvent, names: ReadonlyMap<string, string>, executive?: string,
  display?: Pick<ActivityEvent, "start" | "end">) {
  const ids = new Set(visibleActivityConflicts(event, display).flatMap(({ assigneeIds }) => assigneeIds));
  if (executive && !ids.has(executive)) return;
  if (!ids.size) return;
  const people = conflictNames(executive ? [executive] : ids, names);
  return people ? `Cruce de horario: ${people}` : "Cruce de horario";
}

export function ActivityConflictIcon({ label }: { label: string }) {
  return <span role="img" aria-label={label} title={label}
    className="inline-grid size-4 shrink-0 place-items-center rounded-sm bg-rose-100 text-rose-900">
    <AlertTriangle size={12} strokeWidth={2.5} aria-hidden="true" />
  </span>;
}

export function ActivityHoliday({ name }: { name: string }) {
  return <p className="flex w-fit max-w-full items-start gap-1.5 rounded-md bg-slate-200 px-1.5 py-1 text-xs leading-tight font-semibold text-slate-800">
    <CalendarOff size={13} aria-hidden="true" className="mt-px shrink-0" />
    <span className="min-w-0 wrap-anywhere"><span className="sr-only">Feriado nacional: </span>{name}</span>
  </p>;
}

function LegendItem({ Icon, label, colors }: { Icon: LucideIcon; label: string; colors: typeof meetingColors }) {
  return <li className="inline-flex items-center gap-1.5 text-xs text-muted">
    <span className="grid size-5 place-items-center rounded-md" style={background(colors)}><Icon size={13} aria-hidden="true" /></span>
    {label}
  </li>;
}

type LegendItemsProps = { showMeetings: boolean; showConflicts: boolean };

function ActivityLegendItems({ showMeetings, showConflicts }: LegendItemsProps) {
  return <>
    {activityCategories.map((category) => <LegendItem key={category} Icon={categoryIcons[category]} label={activityCategoryLabels[category]}
      colors={activityCategoryStyles[category]} />)}
    <LegendItem Icon={categoryIcons.recording} label="Grabar podcast" colors={podcastColors} />
    {activityStatuses.map((status) => <li key={status} className="inline-flex items-center gap-1.5 text-xs text-muted">
      <span aria-hidden="true" className="inline-flex"><ActivityStatusIcon status={status} /></span> {activityStatusLabels[status]}
    </li>)}
    {showConflicts && <li className="inline-flex items-center gap-1.5 text-xs text-muted">
      <span aria-hidden="true" className="inline-flex"><ActivityConflictIcon label="Cruce de horario" /></span> Cruce de horario
    </li>}
    {showMeetings && <LegendItem Icon={Video} label="Reuniones" colors={meetingColors} />}
  </>;
}

export function ActivityLegend(props: LegendItemsProps) {
  return <ul aria-label="Colores de las actividades" className="hidden max-h-[25dvh] shrink-0 flex-wrap content-start gap-x-4 gap-y-1 overflow-y-auto border-t border-border bg-white px-4 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] lg:flex">
    <ActivityLegendItems {...props} />
  </ul>;
}

export function ActivityLegendHelp() {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  return <>
    <button type="button" aria-label="Ver leyenda de Agenda" title="Ver leyenda de Agenda" aria-haspopup="dialog"
      className="inline-grid size-11 shrink-0 place-items-center rounded-xl border border-border bg-white text-primary hover:bg-primary/5 lg:hidden"
      onClick={() => dialog.current?.showModal()}>
      <Info size={19} aria-hidden="true" />
    </button>
    <dialog ref={dialog} aria-labelledby={titleId}
      className="fixed inset-0 m-auto w-[calc(100%_-_1.5rem)] max-w-sm overflow-hidden rounded-[22px] border border-border bg-white text-foreground shadow-xl backdrop:bg-black/40">
      <div className="flex max-h-[85dvh] flex-col">
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-border px-4 py-2">
          <h2 id={titleId} className="min-w-0 text-lg font-bold tracking-tight">Leyenda de Agenda</h2>
          <button type="button" aria-label="Cerrar leyenda" autoFocus onClick={() => dialog.current?.close()}
            className="inline-grid size-11 shrink-0 place-items-center rounded-xl text-muted hover:bg-slate-100 hover:text-foreground">
            <X size={19} aria-hidden="true" />
          </button>
        </header>
        <ul className="grid min-h-0 gap-2 overflow-y-auto overscroll-contain p-4 [&>li]:text-sm">
          <ActivityLegendItems showMeetings showConflicts />
        </ul>
      </div>
    </dialog>
  </>;
}

function ActivityCard({ event, type, client, inMonth, conflictLabel, onSelect }: {
  event: ActivityEvent; type?: ActivityTypeChoice; client?: CalendarClient; inMonth?: boolean; conflictLabel?: string; onSelect: (event: ActivityEvent) => void;
}) {
  const servicesId = useId();
  const { Icon, label, style } = activityCardAppearance(event, type);
  const time = eventTimeLabel(event);
  const status = activityStatusOf(event);
  const statusLabel = hasActivityStatus(event) ? event.briefing?.status || activityStatusLabels[status] : "";
  const description = [event.title, label, time, event.meeting && zoomCardClientName(client), statusLabel, conflictLabel].filter(Boolean).join(" · ");
  return <button type="button" aria-label={description} aria-describedby={event.meeting && client?.serviceInterests?.length ? servicesId : undefined} title={description} style={style}
    className={`flex w-full min-w-0 items-start gap-1.5 rounded-lg text-left leading-snug hover:brightness-95 focus-visible:outline-2 focus-visible:outline-primary ${inMonth ? "px-1.5 py-1.5 text-xs" : "min-h-11 px-3 py-2 text-sm"}`}
    onClick={() => onSelect(event)}>
    <Icon size={14} className="mt-px shrink-0" aria-hidden="true" />
    <span className="flex min-w-0 flex-1 flex-col gap-1">
      <span className={`font-semibold ${inMonth ? "line-clamp-2 break-words" : "wrap-anywhere"}`}>{event.title}</span>
      {(!inMonth || event.meeting) && <span className="text-xs tabular-nums">{inMonth ? time : `${label} · ${time}`}</span>}
      {event.meeting && <CalendarCardClient client={client} servicesId={servicesId} />}
    </span>
    <span className="grid shrink-0 gap-1">
      {hasActivityStatus(event) && <ActivityStatusIcon status={status} label={event.briefing?.status || undefined} compact={inMonth} />}
      {conflictLabel && <ActivityConflictIcon label={conflictLabel} />}
    </span>
  </button>;
}

export function ActivityMonth({ postDays, duesByDate, markers, days, today, selected, events, types, clientById, ready, getConflictLabel, onSelect, onSelectDay, onOpenDay }: {
  postDays: ReadonlySet<string>; duesByDate: ReadonlyMap<string, unknown>;
  markers: CollectionMarkers;
  days: string[]; today: string; selected: string; events: ActivityEvent[]; types: ReadonlyMap<string, ActivityTypeChoice>; ready: boolean;
  clientById: ReadonlyMap<string, CalendarClient>;
  getConflictLabel: ActivityConflictLabel;
  onSelect: (event: ActivityEvent) => void; onSelectDay: (date: string) => void; onOpenDay: (date: string) => void;
}) {
  const [overflowDay, setOverflowDay] = useState<string | null>(null);
  const agenda = useRef<HTMLHeadingElement>(null);
  const overflowTrigger = useRef<HTMLButtonElement | null>(null);
  const agendaId = useId();
  const listDay = overflowDay ?? selected;
  const listEvents = activityIntervals(events, listDay);
  const listHoliday = chileanPublicHoliday(listDay);

  function openList(day: string, trigger: HTMLButtonElement) {
    overflowTrigger.current = trigger;
    setOverflowDay(day);
    requestAnimationFrame(() => agenda.current?.focus());
  }

  function closeList() {
    setOverflowDay(null);
    overflowTrigger.current?.focus();
  }

  return <div className="@container">
    <div className="grid grid-cols-7 border-b border-border bg-slate-50 text-center text-xs font-semibold text-muted">
      {weekdays.map((label) => <div key={label} className="border-r border-border py-2 last:border-r-0">{label}</div>)}
    </div>
    <div className="grid grid-cols-7">
      {days.map((day) => {
        const entries = activityIntervals(events, day);
        const display = activityDisplayRange(day);
        const label = dateLabel.format(parseCalendarDate(day)!);
        const isToday = day === today;
        const isSelected = day === listDay;
        const inMonth = day.slice(0, 7) === selected.slice(0, 7);
        const holiday = chileanPublicHoliday(day);
        const extra = entries.length - monthLimit;
        const background = inMonth ? (holiday ? "bg-slate-100" : "bg-white data-[selected=true]:bg-primary/5") : "bg-slate-200 text-slate-600";
        return <div key={day} className={`min-w-0 border-b border-r border-border p-0.5 @min-[680px]:min-h-[120px] @min-[680px]:p-1.5 [&:nth-child(7n)]:border-r-0 [&:nth-last-child(-n+7)]:border-b-0 ${background}`}
          data-selected={isSelected}>
          <button type="button" onClick={() => { setOverflowDay(null); onSelectDay(day); }}
            aria-label={`${label}${holiday ? `, feriado nacional: ${holiday}` : ""}, ${entries.length} en la agenda${duesByDate.has(day) ? ", con cobros" : ""}${postDays.has(day) ? ", con publicaciones" : ""}`} aria-pressed={isSelected} aria-current={isToday ? "date" : undefined}
            className={`flex min-h-10 w-full flex-col items-center justify-center gap-0.5 rounded-md text-xs font-semibold @min-[680px]:hidden ${isSelected || isToday ? "bg-primary/10 text-primary" : ""}`}>
            {Number(day.slice(8))}
            {(holiday || entries.length > 0 || markers.has(day)) && <span className="inline-flex items-center gap-0.5 text-slate-700">
              {postDays.has(day) && <Megaphone size={12} className="text-primary" aria-hidden="true" />}
              {duesByDate.has(day) && <Wallet size={12} className="text-teal-800" aria-hidden="true" />}
              {holiday && <CalendarOff size={10} aria-hidden="true" />}
              {entries.length > 0 && <span className="text-[10px] tabular-nums">{entries.length}</span>}
            </span>}
          </button>
          <button type="button" onClick={() => onOpenDay(day)} aria-label={`Abrir el día ${label}`} aria-current={isToday ? "date" : undefined}
            className={`mb-1 hidden size-7 rounded-full text-xs font-semibold hover:bg-primary/10 @min-[680px]:block ${isToday ? "bg-primary text-white hover:text-primary" : ""}`}>
            {Number(day.slice(8))}
          </button>
          <div className="hidden space-y-1 @min-[680px]:block">
            {holiday && <ActivityHoliday name={holiday} />}
            {markers.get(day)}
            {entries.slice(0, monthLimit).map(({ event }) =>
              <ActivityCard key={event.kind + event.id} event={event} type={types.get(event.typeId ?? "")} client={clientById.get(event.clientKey ?? "")}
                inMonth conflictLabel={getConflictLabel(event, undefined, display)} onSelect={onSelect} />)}
            {extra > 0 && <button type="button" onClick={(e) => openList(day, e.currentTarget)}
              aria-expanded={overflowDay === day} aria-controls={agendaId}
              className="min-h-7 rounded px-1 text-left text-xs font-semibold text-primary hover:underline">Ver {extra} más</button>}
          </div>
        </div>;
      })}
    </div>
    <div id={agendaId} className={`space-y-2 border-t border-border px-3 py-4 sm:px-4 ${overflowDay ? "" : "@min-[680px]:hidden"}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 ref={agenda} tabIndex={-1} className="text-sm font-bold capitalize outline-none">
          {dateLabel.format(parseCalendarDate(listDay)!)}
        </h3>
        <div className="flex items-center gap-2">
          <button type="button" className="min-h-8 px-2 text-sm font-semibold text-primary hover:underline" onClick={() => onOpenDay(listDay)}>Ver horario</button>
          {overflowDay && <button type="button" className="grid size-8 place-items-center rounded-lg text-muted hover:bg-slate-50"
            aria-label="Cerrar agenda del día" onClick={closeList}><X size={16} aria-hidden="true" /></button>}
        </div>
      </div>
      {listHoliday && <ActivityHoliday name={listHoliday} />}
      {markers.get(listDay)}
      {ready && listEvents.length === 0 && <p className="text-sm text-muted">Sin actividades para este día.</p>}
      <div className="grid gap-1.5">
        {listEvents.map(({ event }) => <ActivityCard key={event.kind + event.id} event={event} type={types.get(event.typeId ?? "")}
          client={clientById.get(event.clientKey ?? "")} conflictLabel={getConflictLabel(event, undefined, activityDisplayRange(listDay))} onSelect={onSelect} />)}
      </div>
    </div>
  </div>;
}

export function ActivityDetails({ event, type, client, clients, meetingDetails, executives, agencies, conflicts, executiveNames, onClose, onEdit, onEditMeeting, onReschedule, onStatusChange, onClientChange, onReviewMeetingStatus, onArchive }: {
  event: ActivityEvent; type?: ActivityTypeChoice; client?: CalendarClient; clients: CalendarClient[]; meetingDetails?: CalendarZoomMeeting; executives: string[]; agencies: string[];
  conflicts: ActivityScheduleConflict[]; executiveNames: ReadonlyMap<string, string>;
  onClose: () => void; onEdit: () => void; onReschedule: () => void; onStatusChange: (event: ActivityEvent) => void;
  onClientChange: (event: ActivityEvent) => void;
  onEditMeeting: (meeting: CalendarZoomMeeting) => void;
  onReviewMeetingStatus: (status: ActivityStatus) => void;
  onArchive: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const addNote = useRef<HTMLButtonElement>(null);
  const noteInput = useRef<HTMLTextAreaElement>(null);
  const [compose, setCompose] = useState(false);
  const [editingClient, setEditingClient] = useState(false);
  const [clientSaved, setClientSaved] = useState(false);
  const editClientButton = useRef<HTMLButtonElement>(null);
  const [statusSave, setStatusSave] = useState<{ saving?: ActivityStatus; feedback?: string; error?: string }>({});
  const titleId = useId();
  const notesId = useId();
  const servicesId = useId();
  const clientEditorId = useId();
  const status = activityStatusOf(event);
  const { Icon, label } = activityCardAppearance(event, type);
  const isActivity = event.kind === "activity";
  const isZoom = Boolean(event.meeting);
  const headerTone = isZoom ? "border-sky-200 bg-sky-50 text-sky-900"
    : isActivity ? "border-violet-200 bg-violet-50 text-violet-900" : "border-border bg-slate-50 text-slate-700";
  const iconTone = isZoom ? "bg-sky-100 text-sky-700"
    : isActivity ? "bg-violet-100 text-violet-700" : "bg-slate-200 text-slate-700";
  const canUpdateDetails = isActivity || isZoom;
  const notesEndpoint = `${activityEndpoint}/${isZoom ? "reuniones/" : ""}${encodeURIComponent(event.id)}/notas`;
  const date = dateLabel.format(parseCalendarDate(event.start.slice(0, 10))!);
  const contact = client?.contacts.find(({ id }) => id === event.contactId);
  const invitation = event.meeting?.joinUrl ? {
    ...meetingDetails,
    id: event.id, title: event.title, date: event.start.slice(0, 10), time: event.start.slice(11),
    clientKey: event.clientKey ?? null, contactId: event.contactId ?? null,
    duration: (Date.parse(event.end + "Z") - Date.parse(event.start + "Z")) / 60_000, joinUrl: event.meeting.joinUrl,
  } : null;
  const editableMeeting = event.meeting?.canEdit && meetingDetails ? invitation : null;
  const canReschedule = canAdjustActivitySchedule(event);
  const actionClassName = "inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-border px-3 text-sm font-semibold text-primary hover:bg-primary/5";
  const overlapDetails = [...new Set(conflicts.map((conflict) => [
    conflictNames(conflict.assigneeIds, executiveNames),
    eventTimeLabel(conflict),
    conflict.kind === "meeting" ? "Reunión" : "Otra actividad",
  ].filter(Boolean).join(" · ")))];
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  async function changeActivityStatus(next: ActivityStatus) {
    if (!event.version || statusSave.saving || next === status) return;
    if (event.meeting && !meetingHasEnded(event.end) &&
      (next === "cancelled" || (!event.meeting.joinUrl && (next === "pending" || next === "confirmed")))) {
      onReviewMeetingStatus(next);
      return;
    }
    setStatusSave({ saving: next });
    try {
      if (event.meeting) {
        const saved = await saveAgendaMeeting(event, { status: next, requestId: crypto.randomUUID() });
        onStatusChange(saved.event);
        setStatusSave({ feedback: "Estado actualizado." });
        return;
      }
      const response = await fetch(activityEndpoint, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "status", id: event.id, version: event.version, status: next }),
      });
      const result = await response.json().catch(() => null) as { event?: ActivityEvent; error?: string } | null;
      if (!response.ok || !result?.event) {
        setStatusSave({ error: result?.error || "No se pudo guardar el estado." });
        return;
      }
      onStatusChange(result.event);
      setStatusSave({ feedback: "Estado actualizado." });
    } catch (error) {
      setStatusSave({ error: error instanceof Error ? error.message : "No se pudo guardar el estado." });
    }
  }

  return <dialog ref={dialog} aria-labelledby={titleId}
    className="fixed inset-0 m-auto w-[calc(100%_-_1.5rem)] max-w-lg overflow-hidden rounded-[22px] border border-border bg-white text-foreground shadow-xl backdrop:bg-black/40"
    onCancel={(e) => { e.preventDefault(); onClose(); }}>
    <div className="flex max-h-[90dvh] flex-col">
      <header className={`flex shrink-0 items-start gap-3 border-b px-4 py-4 sm:px-5 ${headerTone}`}>
        <span className={`grid size-11 shrink-0 place-items-center rounded-xl ${iconTone}`}><Icon size={21} aria-hidden="true" /></span>
        <div className="min-w-0 flex-1 self-center">
          <div className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="max-w-full wrap-anywhere text-[11px] font-bold tracking-wide uppercase">{label}</span>
            {hasActivityStatus(event) && <ActivityStatusIcon status={status} label={event.briefing?.status || undefined} />}
          </div>
          <h2 id={titleId} className="wrap-anywhere text-lg leading-tight font-bold tracking-tight text-foreground sm:text-xl">{event.title}</h2>
        </div>
        <button type="button" aria-label="Cerrar detalle" onClick={onClose}
          className="grid size-9 shrink-0 place-items-center rounded-lg border border-border bg-white text-muted hover:bg-slate-100">
          <X size={18} aria-hidden="true" />
        </button>
      </header>
      <div className="min-h-0 overflow-y-auto overscroll-contain">
        <dl className="grid gap-x-5 gap-y-3 px-4 py-4 text-sm sm:grid-cols-2 sm:px-5">
          <div className="sm:col-span-2">
            <dt className="font-semibold">Fecha y hora</dt>
            <dd className="capitalize text-muted">{date} · {eventTimeLabel(event)}</dd>
          </div>
          {overlapDetails.length > 0 && <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-rose-900 sm:col-span-2">
            <dt className="flex items-center gap-2 font-semibold"><AlertTriangle size={17} aria-hidden="true" /> Cruce de horario</dt>
            <dd><ul className="mt-1 space-y-1 wrap-anywhere">
              {overlapDetails.map((line) => <li key={line}>{line}</li>)}
            </ul></dd>
          </div>}
          {(isZoom || client) && <div className="sm:col-span-2"><dt className="font-semibold">Cliente</dt>
            <dd>
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <div className="flex flex-wrap items-center gap-1.5 wrap-anywhere text-muted"
                  aria-describedby={client?.serviceInterests?.length ? servicesId : undefined}>
                  {client?.name ?? (event.clientKey ? "Cliente no disponible" : "Sin cliente asociado")}
                  {client && <ClientServiceIcons services={client.serviceInterests ?? []} descriptionId={servicesId} />}
                  {contact && <span>· {contact.name}</span>}
                </div>
                {isZoom && event.version && <button type="button" ref={editClientButton} aria-expanded={editingClient}
                  aria-controls={clientEditorId} disabled={editingClient}
                  onClick={() => { setEditingClient(true); setClientSaved(false); }}
                  className="min-h-9 rounded-lg border border-border px-2.5 text-xs font-semibold text-primary hover:bg-primary/5">
                  {event.clientKey ? "Cambiar cliente" : "Asociar cliente"}
                </button>}
              </div>
              <div id={clientEditorId}>
                {editingClient && <AgendaMeetingClientEditor event={event} clients={clients}
                  onCancel={() => { setEditingClient(false); requestAnimationFrame(() => editClientButton.current?.focus()); }}
                  onSaved={(link, version) => {
                    onClientChange({ ...event, ...link, version });
                    setEditingClient(false);
                    setClientSaved(true);
                    requestAnimationFrame(() => editClientButton.current?.focus());
                  }} />}
              </div>
              {clientSaved && <p role="status" className="mt-1 text-xs text-muted">Cliente actualizado. El cambio quedó en el historial.</p>}
            </dd>
          </div>}
          {event.meeting?.reason && <div className="sm:col-span-2"><dt className="font-semibold">Motivo interno</dt><dd className="whitespace-pre-wrap wrap-anywhere text-muted">{event.meeting.reason}</dd></div>}
          <div><dt className="font-semibold">Ejecutivos</dt><dd className="wrap-anywhere text-muted">{executives.join(", ") || "Sin ejecutivos disponibles"}</dd></div>
          {hasActivityStatus(event) && <div><dt className="font-semibold">Agencias</dt><dd className="wrap-anywhere text-muted">{agencies.join(", ") || "Sin agencia asociada"}</dd></div>}
        </dl>
        {event.briefing && <div className="flex items-center justify-between gap-3 px-5 pb-4 text-sm">
          <span>{event.briefing.status || activityStatusLabels[status]}</span>
          <a className={actionClassName} href={event.briefing.href}>Ver en Briefings</a>
        </div>}
        {invitation && <div className="mx-4 mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-sky-200 bg-sky-50/60 px-3 py-2 sm:mx-5">
          <a href={invitation.joinUrl} target="_blank" rel="noopener noreferrer"
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-sky-700 px-3 text-sm font-semibold text-white hover:bg-sky-800">
            <Video size={16} aria-hidden="true" /> Abrir {meetingLinkLabel(invitation.joinUrl)}
          </a>
          <CalendarInvitationActions meeting={invitation} />
          <p className="w-full text-xs leading-5 text-sky-950">
            {meetingPlatform(invitation.joinUrl) === "meet" ? "Entra con tu propia cuenta. Comparte el enlace únicamente con los participantes." : "Entra con tu propia cuenta o como invitado. Si Zoom ofrece «Cambiar», cancela para no desconectar al otro ejecutivo."}
          </p>
        </div>}
        {event.version && canUpdateDetails && <div className="border-t border-border px-4 py-3 sm:px-5">
          <label className="block text-sm font-semibold">Estado
            <select className="dashboard-field mt-1" value={statusSave.saving ?? status} disabled={Boolean(statusSave.saving)}
              onChange={(e) => void changeActivityStatus(e.target.value as ActivityStatus)}>
              {activityStatuses.map((value) => <option key={value} value={value}>{activityStatusLabels[value]}</option>)}
            </select>
          </label>
          {statusSave.error && <p role="alert" className="mt-1 text-xs text-rose-700">{statusSave.error}</p>}
          <p role="status" className="text-xs text-muted empty:hidden">{statusSave.saving ? "Guardando estado…" : statusSave.feedback}</p>
        </div>}
        {(isActivity || isZoom) && <ActivityNotes key={notesEndpoint} endpoint={notesEndpoint} sectionId={notesId}
          compose={compose} inputRef={noteInput} onFinish={() => { setCompose(false); addNote.current?.focus(); }} />}
        {event.meeting && <AgendaMeetingHistory event={event} />}
      </div>
      {canUpdateDetails && <footer className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-border bg-white px-4 py-3 sm:px-5">
        <button type="button" ref={addNote} aria-expanded={compose} aria-controls={notesId}
          onClick={() => { if (compose) noteInput.current?.focus(); else setCompose(true); }}
          className={actionClassName}>
          <StickyNote size={16} aria-hidden="true" /> Agregar nota
        </button>
        {canReschedule && <button type="button" onClick={onReschedule} disabled={Boolean(statusSave.saving)}
          className={actionClassName}>
          <CalendarClock size={16} aria-hidden="true" /> Cambiar horario
        </button>}
        {event.version && <button type="button" onClick={onArchive} disabled={Boolean(statusSave.saving)}
          className={actionClassName + " text-rose-700"}>
          <Trash2 size={16} aria-hidden="true" /> {isActivity ? "Eliminar actividad" : "Eliminar reunión"}
        </button>}
        {(isActivity || editableMeeting) && <button type="button"
          onClick={editableMeeting ? () => onEditMeeting(editableMeeting) : onEdit} disabled={Boolean(statusSave.saving)}
          className="inline-flex min-h-10 items-center rounded-xl bg-primary px-4 text-sm font-semibold text-white hover:bg-primary/90">
          {isActivity ? "Editar actividad" : "Editar reunión"}
        </button>}
      </footer>}
    </div>
  </dialog>;
}
