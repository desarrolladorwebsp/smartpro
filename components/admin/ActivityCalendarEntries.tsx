import { useEffect, useId, useRef, useState } from "react";
import { AlertTriangle, CalendarClock, CalendarOff, Check, Clapperboard, Clock3, Film, FolderUp, ListTodo, Radio, StickyNote, Video, X, type LucideIcon } from "lucide-react";

import { activityEndpoint, eventTimeLabel } from "@/components/admin/ActivityEditor";
import { ActivityNotes } from "@/components/admin/ActivityNotes";
import { parseCalendarDate } from "@/lib/calendar-slots";
import {
  activityCategories, activityCategoryLabels, activityCategoryStyles, activityDisplayRange, activityIntervals, visibleActivityConflicts,
  type ActivityCategory, type ActivityEvent, type ActivityScheduleConflict, type ActivityTypeChoice,
} from "@/lib/work-activities/calendar";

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
const meetingColors = { background: "#F1EDF8", foreground: "#51416B" };
const pendingColors = { background: "#FFD54F", foreground: "#5A3E00" };
const confirmedColors = { background: "#6EE7A0", foreground: "#0F5132" };
const executiveList = new Intl.ListFormat("es-CL");

function background({ background, foreground }: { background: string; foreground: string }) {
  return { backgroundColor: background, color: foreground };
}

export function activityCardAppearance(event: ActivityEvent, type?: ActivityTypeChoice) {
  if (event.kind === "meeting") return { Icon: Video, label: "Reunión de Zoom", style: background(meetingColors) };
  const category = type?.category ?? "other";
  return { Icon: categoryIcons[category], label: type?.name ?? "Actividad", style: background(activityCategoryStyles[category]) };
}

export function ActivityStatusIcon({ pending, compact = false }: { pending?: boolean; compact?: boolean }) {
  const Icon = pending ? Clock3 : Check;
  const label = pending ? "Por confirmar" : "Confirmada";
  return <span role="img" aria-label={label} title={label}
    className={`inline-grid shrink-0 place-items-center ${compact ? "size-3.5 rounded-sm" : "size-5 rounded-md"}`}
    style={background(pending ? pendingColors : confirmedColors)}>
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

function LegendItem({ Icon, label, colors }: { Icon: LucideIcon; label: string; colors: typeof meetingColors }) {
  return <li className="inline-flex items-center gap-1.5 text-xs text-muted">
    <span className="grid size-5 place-items-center rounded-md" style={background(colors)}><Icon size={13} aria-hidden="true" /></span>
    {label}
  </li>;
}

export function ActivityLegend({ showMeetings, showConflicts }: { showMeetings: boolean; showConflicts: boolean }) {
  return <ul aria-label="Colores de las actividades" className="flex flex-wrap gap-x-4 gap-y-2 border-t border-border px-3 py-3 sm:px-4">
    {activityCategories.map((category) => <LegendItem key={category} Icon={categoryIcons[category]} label={activityCategoryLabels[category]}
      colors={activityCategoryStyles[category]} />)}
    <li className="inline-flex items-center gap-1.5 text-xs text-muted">
      <span aria-hidden="true" className="inline-flex"><ActivityStatusIcon pending /></span> Por confirmar
    </li>
    <li className="inline-flex items-center gap-1.5 text-xs text-muted">
      <span aria-hidden="true" className="inline-flex"><ActivityStatusIcon /></span> Confirmada
    </li>
    {showConflicts && <li className="inline-flex items-center gap-1.5 text-xs text-muted">
      <span aria-hidden="true" className="inline-flex"><ActivityConflictIcon label="Cruce de horario" /></span> Cruce de horario
    </li>}
    {showMeetings && <LegendItem Icon={Video} label="Reunión de Zoom" colors={meetingColors} />}
  </ul>;
}

function ActivityCard({ event, type, inMonth, conflictLabel, onSelect }: {
  event: ActivityEvent; type?: ActivityTypeChoice; inMonth?: boolean; conflictLabel?: string; onSelect: (event: ActivityEvent) => void;
}) {
  const { Icon, label, style } = activityCardAppearance(event, type);
  const time = eventTimeLabel(event);
  const statusLabel = event.kind === "activity" ? (event.pending ? "Por confirmar" : "Confirmada") : "";
  const description = [event.title, label, time, statusLabel, conflictLabel].filter(Boolean).join(" · ");
  return <button type="button" aria-label={description} title={description} style={style}
    className={`flex w-full min-w-0 items-start gap-1.5 rounded-lg text-left leading-snug hover:brightness-95 focus-visible:outline-2 focus-visible:outline-primary ${inMonth ? "px-1.5 py-1.5 text-xs" : "min-h-11 px-3 py-2 text-sm"}`}
    onClick={() => onSelect(event)}>
    <Icon size={14} className="mt-px shrink-0" aria-hidden="true" />
    <span className="flex min-w-0 flex-1 flex-col gap-1">
      <span className={`font-semibold ${inMonth ? "line-clamp-2 break-words" : "wrap-anywhere"}`}>{event.title}</span>
      {!inMonth && <span className="text-xs">{label} · {time}</span>}
    </span>
    <span className="grid shrink-0 gap-1">
      {event.kind === "activity" && <ActivityStatusIcon pending={event.pending} compact={inMonth} />}
      {conflictLabel && <ActivityConflictIcon label={conflictLabel} />}
    </span>
  </button>;
}

export function ActivityMonth({ days, today, selected, events, types, ready, getConflictLabel, onSelect, onSelectDay, onOpenDay }: {
  days: string[]; today: string; selected: string; events: ActivityEvent[]; types: ReadonlyMap<string, ActivityTypeChoice>; ready: boolean;
  getConflictLabel: ActivityConflictLabel;
  onSelect: (event: ActivityEvent) => void; onSelectDay: (date: string) => void; onOpenDay: (date: string) => void;
}) {
  const [overflowDay, setOverflowDay] = useState<string | null>(null);
  const agenda = useRef<HTMLHeadingElement>(null);
  const overflowTrigger = useRef<HTMLButtonElement | null>(null);
  const agendaId = useId();
  const listDay = overflowDay ?? selected;
  const listEvents = activityIntervals(events, listDay);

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
        const extra = entries.length - monthLimit;
        return <div key={day} className={`min-w-0 border-b border-r border-border p-0.5 @min-[680px]:min-h-[120px] @min-[680px]:p-1.5 [&:nth-child(7n)]:border-r-0 [&:nth-last-child(-n+7)]:border-b-0 ${inMonth ? "bg-white data-[selected=true]:bg-primary/5" : "bg-slate-200 text-slate-600"}`}
          data-selected={isSelected}>
          <button type="button" onClick={() => { setOverflowDay(null); onSelectDay(day); }}
            aria-label={`${label}, ${entries.length} en la agenda`} aria-pressed={isSelected} aria-current={isToday ? "date" : undefined}
            className={`flex min-h-10 w-full flex-col items-center justify-center gap-0.5 rounded-md text-xs font-semibold @min-[680px]:hidden ${isSelected || isToday ? "bg-primary/10 text-primary" : ""}`}>
            {Number(day.slice(8))}
            {entries.length > 0 && <span className="text-[10px] tabular-nums text-muted">{entries.length}</span>}
          </button>
          <button type="button" onClick={() => onOpenDay(day)} aria-label={`Abrir el día ${label}`} aria-current={isToday ? "date" : undefined}
            className={`mb-1 hidden size-7 rounded-full text-xs font-semibold hover:bg-primary/10 @min-[680px]:block ${isToday ? "bg-primary text-white hover:text-primary" : ""}`}>
            {Number(day.slice(8))}
          </button>
          <div className="hidden space-y-1 @min-[680px]:block">
            {entries.slice(0, monthLimit).map(({ event }) =>
              <ActivityCard key={event.kind + event.id} event={event} type={types.get(event.typeId ?? "")} inMonth conflictLabel={getConflictLabel(event, undefined, display)} onSelect={onSelect} />)}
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
      {ready && listEvents.length === 0 && <p className="text-sm text-muted">Sin actividades para este día.</p>}
      <div className="grid gap-1.5">
        {listEvents.map(({ event }) => <ActivityCard key={event.kind + event.id} event={event} type={types.get(event.typeId ?? "")}
          conflictLabel={getConflictLabel(event, undefined, activityDisplayRange(listDay))} onSelect={onSelect} />)}
      </div>
    </div>
  </div>;
}

export function ActivityDetails({ event, type, client, executives, agencies, conflicts, executiveNames, onClose, onEdit, onReschedule, onConfirmed }: {
  event: ActivityEvent; type?: ActivityTypeChoice; client?: string; executives: string[]; agencies: string[];
  conflicts: ActivityScheduleConflict[]; executiveNames: ReadonlyMap<string, string>;
  onClose: () => void; onEdit: () => void; onReschedule: () => void; onConfirmed: (event: ActivityEvent) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const addNote = useRef<HTMLButtonElement>(null);
  const noteInput = useRef<HTMLTextAreaElement>(null);
  const [compose, setCompose] = useState(false);
  const [confirmation, setConfirmation] = useState<{ status: "idle" | "saving" | "confirmed" | "error"; error?: string }>({ status: "idle" });
  const titleId = useId();
  const notesId = useId();
  const confirming = confirmation.status === "saving";
  const { Icon, label, style } = activityCardAppearance(event, type);
  const date = dateLabel.format(parseCalendarDate(event.start.slice(0, 10))!);
  const overlapDetails = [...new Set(conflicts.map((conflict) => [
    conflictNames(conflict.assigneeIds, executiveNames),
    eventTimeLabel(conflict),
    conflict.kind === "meeting" ? "Reunión de Zoom" : "Otra actividad",
  ].filter(Boolean).join(" · ")))];
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  async function confirmActivity() {
    if (event.kind !== "activity" || !event.pending || !event.version || confirming) return;
    setConfirmation({ status: "saving" });
    try {
      const response = await fetch(activityEndpoint, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "confirm", id: event.id, version: event.version }),
      });
      const result = await response.json().catch(() => null) as { event?: ActivityEvent; error?: string } | null;
      if (!response.ok || !result?.event) {
        setConfirmation({ status: "error", error: result?.error || "No se pudo confirmar la actividad." });
        return;
      }
      setConfirmation({ status: "confirmed" });
      onConfirmed(result.event);
      addNote.current?.focus();
    } catch {
      setConfirmation({ status: "error", error: "No se pudo confirmar la actividad." });
    }
  }

  return <dialog ref={dialog} aria-labelledby={titleId}
    className="fixed inset-0 m-auto w-[calc(100%_-_1.5rem)] max-w-lg overflow-hidden rounded-[22px] border border-border bg-white text-foreground shadow-xl backdrop:bg-black/40"
    onCancel={(e) => { e.preventDefault(); onClose(); }}>
    <div className="flex max-h-[90dvh] flex-col">
      <header className="flex shrink-0 items-start gap-3 border-b border-border bg-slate-50/60 px-4 py-4 sm:px-5">
        <span style={style} className="grid size-11 shrink-0 place-items-center rounded-xl"><Icon size={21} aria-hidden="true" /></span>
        <div className="min-w-0 flex-1 self-center">
          <div className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1">
            <span style={{ color: style.color }} className="max-w-full wrap-anywhere text-[11px] font-bold tracking-wide uppercase">{label}</span>
            {event.kind === "activity" && <ActivityStatusIcon pending={event.pending} />}
          </div>
          <h2 id={titleId} className="wrap-anywhere text-lg leading-tight font-bold tracking-tight sm:text-xl">{event.title}</h2>
        </div>
        <button type="button" aria-label="Cerrar detalle" onClick={onClose}
          className="grid size-9 shrink-0 place-items-center rounded-lg border border-border bg-white text-muted hover:bg-slate-100">
          <X size={18} aria-hidden="true" />
        </button>
      </header>
      <div className="min-h-0 overflow-y-auto">
        <dl className="grid gap-x-5 gap-y-3 px-4 py-4 text-sm sm:grid-cols-2 sm:px-5">
          <div className="sm:col-span-2">
            <dt className="font-semibold">Fecha y hora</dt>
            <dd className="capitalize text-muted">{date} · {eventTimeLabel(event)}</dd>
          </div>
          {client && <div className="sm:col-span-2"><dt className="font-semibold">Cliente</dt><dd className="wrap-anywhere text-muted">{client}</dd></div>}
          <div><dt className="font-semibold">Ejecutivos</dt><dd className="wrap-anywhere text-muted">{executives.join(", ") || "Sin ejecutivos disponibles"}</dd></div>
          {event.kind === "activity" && <div><dt className="font-semibold">Agencias</dt><dd className="wrap-anywhere text-muted">{agencies.join(", ") || "Sin agencia asociada"}</dd></div>}
        </dl>
        {overlapDetails.length > 0 && <div className="mx-4 mb-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900 sm:mx-5">
          <AlertTriangle className="mt-0.5 shrink-0" size={17} aria-hidden="true" />
          <div className="min-w-0">
            <h3 className="font-semibold">Cruce de horario</h3>
            <ul className="mt-1 space-y-1 wrap-anywhere">
              {overlapDetails.map((line) => <li key={line}>{line}</li>)}
            </ul>
          </div>
        </div>}
        {event.kind === "activity" && <ActivityNotes key={event.id} activityId={event.id} sectionId={notesId}
          compose={compose} inputRef={noteInput} onFinish={() => { setCompose(false); addNote.current?.focus(); }} />}
      </div>
      <span className="sr-only" role="status">{confirmation.status === "confirmed" ? "Actividad confirmada." : ""}</span>
      {confirmation.error && <p role="alert" className="border-t border-border px-4 py-2 text-sm text-rose-700 sm:px-5">{confirmation.error}</p>}
      {event.kind === "activity" && <footer className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-border bg-white px-4 py-3 sm:px-5">
        {event.pending && <button type="button"
          aria-busy={confirming} disabled={confirming} onClick={() => void confirmActivity()}
          className="inline-flex min-h-10 items-center rounded-xl px-4 text-sm font-semibold hover:brightness-95 disabled:opacity-60"
          style={background(pendingColors)}>
          {confirming ? "Confirmando…" : "Confirmar"}
        </button>}
        <button type="button" ref={addNote} aria-expanded={compose} aria-controls={notesId}
          onClick={() => { if (compose) noteInput.current?.focus(); else setCompose(true); }}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-border px-3 text-sm font-semibold text-primary hover:bg-primary/5">
          <StickyNote size={16} aria-hidden="true" /> Agregar nota
        </button>
        {event.version && <button type="button" onClick={onReschedule}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-border px-3 text-sm font-semibold text-primary hover:bg-primary/5">
          <CalendarClock size={16} aria-hidden="true" /> Cambiar horario
        </button>}
        <button type="button" onClick={onEdit}
          className="inline-flex min-h-10 items-center rounded-xl bg-primary px-4 text-sm font-semibold text-white hover:bg-primary/90">Editar actividad</button>
      </footer>}
    </div>
  </dialog>;
}
