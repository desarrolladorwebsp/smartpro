"use client";

import { useEffect, useRef, useState } from "react";
import { CalendarClock, ChevronLeft, ChevronRight, SlidersHorizontal, Trash2, Video, X } from "lucide-react";

import { DashboardPageHeader } from "@/components/admin/DashboardPageHeader";
import { ActivityEditor, activityEndpoint, eventTimeLabel, updateActivityArchive } from "@/components/admin/ActivityEditor";
import { parseCalendarDate } from "@/lib/calendar-slots";
import {
  activityCalendarRange, activityIntervals, moveActivityCalendar, occupiedActivityMinutes, placeActivityBlocks,
  type ActivityCalendarView, type ActivityChoice, type ActivityEvent,
} from "@/lib/work-activities/calendar";

const views: ActivityCalendarView[] = ["Día", "Semana", "Mes"];
const fullDate = new Intl.DateTimeFormat("es-CL", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const dayLabel = new Intl.DateTimeFormat("es-CL", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const monthDate = new Intl.DateTimeFormat("es-CL", { month: "long", year: "numeric", timeZone: "UTC" });
const hourHeight = 56;
const agendaStartHour = 7;
const agendaEndHour = 20;
const hourLabel = (hour: number) => String(hour).padStart(2, "0") + ":00";
const button = "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-border bg-white px-3 text-sm font-semibold hover:border-primary/30 hover:bg-primary/5";
const agendaChannel = "smartpro-work-activities";

function announceAgendaChange() {
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel(agendaChannel);
  channel.postMessage("updated");
  channel.close();
}

function formatMinutes(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [hours ? hours + " h" : "", rest ? rest + " min" : ""].filter(Boolean).join(" ") || "0 min";
}

type Column = { key: string; day: string; label: string; executive?: string; occupied?: number; intervals: ReturnType<typeof activityIntervals> };
type OpenEditor = { start: string; event?: ActivityEvent; executive?: string };

function Timeline({ columns, view, selected, ready, startHour, endHour, names, clientNames, onCreate, onEdit, onDay }: {
  columns: Column[]; view: "Día" | "Semana"; selected: string; names: Map<string, string>; clientNames: Map<string, string>;
  ready: boolean; startHour: number; endHour: number;
  onCreate: (start: string, executive?: string) => void; onEdit: (event: ActivityEvent) => void; onDay: (date: string) => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const scrolledPeriod = useRef("");
  const hours = Array.from({ length: endHour - startHour }, (_, index) => hourLabel(startHour + index));
  const availableMinutes = hours.length * 60;
  const firstStart = Math.min(...columns.map(({ intervals }) => intervals[0]?.start ?? Infinity));
  useEffect(() => {
    const period = `${view}-${selected}-${startHour}`;
    if (!ready || !scroller.current || scrolledPeriod.current === period) return;
    const scrollHour = startHour === 0 ? (Number.isFinite(firstStart) ? Math.max(0, Math.floor(firstStart / 60) - 1) : agendaStartHour) : 0;
    scroller.current.scrollTop = scrollHour * hourHeight;
    scrolledPeriod.current = period;
  }, [view, selected, ready, startHour, firstStart]);

  if (!columns.length) return <p className="p-5 text-sm text-muted">No hay ejecutivos activos.</p>;
  return <div ref={scroller} className="max-h-[66dvh] overflow-auto overscroll-contain" aria-label="Agenda por hora" tabIndex={0}>
    <div className="grid" style={{ gridTemplateColumns: `62px repeat(${columns.length}, minmax(${view === "Día" ? 195 : 154}px, 1fr))` }}>
      <div className="sticky left-0 top-0 z-30 flex items-end border-b border-r border-border bg-slate-50 p-2 text-xs font-semibold text-muted">Hora</div>
      {columns.map((column) => <div key={column.key} className="sticky top-0 z-20 min-w-0 border-b border-r border-border bg-slate-50 px-2.5 py-2.5">
          {view === "Semana" ? <button type="button" className="font-semibold capitalize hover:text-primary" onClick={() => onDay(column.day)}>{column.label}</button>
            : <p className="truncate font-semibold">{column.label}</p>}
          {column.executive && <p className="text-xs text-muted">{column.occupied === undefined ? "Disponibilidad pendiente" :
            `${formatMinutes(column.occupied)} ocupadas · ${formatMinutes(availableMinutes - column.occupied)} libres`}</p>}
        </div>)}
      <div className="sticky left-0 z-10 border-r border-border bg-white">
        {hours.map((hour) => <div key={hour} style={{ height: hourHeight }} className="border-b border-border/75 px-2 pt-1 text-xs tabular-nums text-muted">{hour}</div>)}
        {endHour < 24 && <div className="px-2 py-1 text-xs tabular-nums text-muted">{hourLabel(endHour)}</div>}
      </div>
      {columns.map((column) => <div key={column.key} className="relative border-r border-border">
        {hours.map((hour) => <button key={hour} type="button" tabIndex={-1} style={{ height: hourHeight }}
          aria-label={`Agendar actividad el ${column.day} a las ${hour}`}
          onClick={() => onCreate(column.day + "T" + hour, column.executive)}
          className="block w-full border-b border-border/75 hover:bg-primary/5" />)}
        {placeActivityBlocks(column.intervals).map(({ event, start, end, column: position, columns: count }) => {
          const meeting = event.kind === "meeting";
          const style = {
            top: (start / 60 - startHour) * hourHeight,
            height: (end - start) * hourHeight / 60,
            left: `calc(${100 * position / count}% + 2px)`,
            width: `calc(${100 / count}% - 4px)`,
          };
          const assignees = event.assigneeIds.map((id) => names.get(id)).filter(Boolean).join(", ");
          const client = event.clientKey ? clientNames.get(event.clientKey) : "";
          const label = [meeting ? "Reunión" : "Actividad", event.title, eventTimeLabel(event), assignees, client].filter(Boolean).join(" · ");
          const classes = `absolute min-w-0 overflow-hidden rounded-md border-l-[3px] px-1.5 text-left text-xs leading-tight ${meeting
            ? "border-amber-500 bg-amber-100 text-amber-950" : "border-primary bg-primary/15 text-primary hover:bg-primary/25 focus-visible:outline-primary"}`;
          const content = <>
            <span className="flex min-w-0 items-center gap-1 font-bold">{meeting && <Video aria-hidden="true" size={12} className="shrink-0" />}<span className="truncate">{event.title}</span></span>
            {style.height >= 26 && <span className="block truncate tabular-nums">{eventTimeLabel(event)}</span>}
            {style.height >= 50 && <span className="block truncate">{[view === "Semana" ? assignees : null, client].filter(Boolean).join(" · ")}</span>}
          </>;
          return meeting
            ? <div key={event.kind + event.id} style={style} title={label} aria-label={label} className={classes}>{content}</div>
            : <button key={event.kind + event.id} type="button" style={style} title={label} aria-label={label} className={classes} onClick={() => onEdit(event)}>{content}</button>;
        })}
      </div>)}
    </div>
  </div>;
}

export function ActivityCalendar({ today, executives, clients, initialTypes, initialEvents }: {
  today: string; executives: ActivityChoice[]; clients: ActivityChoice[]; initialTypes: ActivityChoice[]; initialEvents: ActivityEvent[];
}) {
  const [view, setView] = useState<ActivityCalendarView>("Semana");
  const [selected, setSelected] = useState(today);
  const [showMeetings, setShowMeetings] = useState(false);
  const [showFullDay, setShowFullDay] = useState(false);
  const [showTrash, setShowTrash] = useState(false);
  const trashButton = useRef<HTMLButtonElement>(null);
  const closeTrashButton = useRef<HTMLButtonElement>(null);
  const [filter, setFilter] = useState<string[]>([]);
  const [types, setTypes] = useState(initialTypes);
  const [editing, setEditing] = useState<OpenEditor | null>(null);
  const [notice, setNotice] = useState("");
  const [restoreError, setRestoreError] = useState("");
  const [restoring, setRestoring] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const { from, to, days } = activityCalendarRange(selected, view);
  const query = new URLSearchParams({ from, to, ...(showTrash ? { archived: "1" } : { meetings: view === "Día" || showMeetings ? "1" : "0" }) }).toString();
  const [loaded, setLoaded] = useState<{ query: string; events: ActivityEvent[]; error?: string }>({ query, events: initialEvents });
  const names = new Map(executives.map(({ id, name }) => [id, name]));
  const clientNames = new Map(clients.map(({ id, name }) => [id, name]));
  const filteredExecutives = filter.length ? executives.filter(({ id }) => filter.includes(id)) : executives;
  const loadedPeriod = loaded.query === query;
  const ready = loadedPeriod && !loaded.error;
  const matching = (loadedPeriod ? loaded.events : []).filter((event) => showTrash || filter.length === 0 || event.assigneeIds.some((id) => filter.includes(id)));
  const visible = showMeetings ? matching : matching.filter(({ kind }) => kind === "activity");
  const startHour = showFullDay ? 0 : agendaStartHour;
  const endHour = showFullDay ? 24 : agendaEndHour;
  const hasOutsideHours = !showFullDay && visible.some(({ start, end }) => start.slice(0, 10) !== end.slice(0, 10) ||
    start.slice(11) < hourLabel(agendaStartHour) || end.slice(11) > hourLabel(agendaEndHour));
  const date = parseCalendarDate(selected)!;
  const period = view === "Mes" ? monthDate.format(date) : view === "Día" ? fullDate.format(date)
    : dayLabel.format(parseCalendarDate(days[0])!) + " – " + dayLabel.format(parseCalendarDate(days.at(-1)!)!);

  useEffect(() => {
    if (showTrash) closeTrashButton.current?.focus();
  }, [showTrash]);

  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel(agendaChannel);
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
        if (!controller.signal.aborted) setLoaded({ query, events: data.events });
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
    window.addEventListener("focus", load);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      controller.abort();
      window.removeEventListener("focus", load);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [query, refresh]);

  function openDay(day: string) {
    setSelected(day);
    setView("Día");
  }

  function closeTrash() {
    setShowTrash(false);
    setRestoreError("");
    requestAnimationFrame(() => trashButton.current?.focus());
  }

  async function restoreActivity(event: ActivityEvent) {
    if (restoring) return;
    setRestoring(event.id);
    setRestoreError("");
    setNotice("");
    try {
      await updateActivityArchive(event, false);
      announceAgendaChange();
      setLoaded((previous) => ({ ...previous, events: previous.events.filter(({ id }) => id !== event.id) }));
      setNotice("Actividad recuperada. Ya aparece en la agenda.");
    } catch (error) {
      setRestoreError(error instanceof Error ? error.message : "No se pudo recuperar la actividad.");
    } finally {
      setRestoring(null);
      setRefresh((n) => n + 1);
    }
  }

  const columns = showTrash || view === "Mes" ? [] : view === "Día" ? filteredExecutives.map(({ id, name }) => {
    const intervals = activityIntervals(matching.filter((event) => event.assigneeIds.includes(id)), selected, startHour * 60, endHour * 60);
    return { key: id, day: selected, label: name, executive: id, occupied: ready ? occupiedActivityMinutes(intervals) : undefined,
      intervals: showMeetings ? intervals : intervals.filter(({ event }) => event.kind === "activity") };
  }) : days.map((day) => ({ key: day, day, label: dayLabel.format(parseCalendarDate(day)!), intervals: activityIntervals(visible, day, startHour * 60, endHour * 60) }));

  return <div className="min-w-0 space-y-5">
    <DashboardPageHeader title="Actividades" eyebrow="Agenda del equipo"
      leading={<CalendarClock size={22} />}
      action={{ label: "Nueva actividad", onClick: () => setEditing({ start: selected + "T09:00" }) }} />
    <section aria-label="Calendario de actividades" className="min-w-0 rounded-[24px] border border-border bg-white shadow-sm">
      <div className="space-y-2 border-b border-border p-3 sm:p-4">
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
            <button ref={trashButton} type="button" className={button} onClick={() => setShowTrash(true)}>
              <Trash2 size={16} aria-hidden="true" /> Papelera
            </button>
            <details className="sm:relative">
              <summary className={button + " cursor-pointer list-none"}><SlidersHorizontal size={16} aria-hidden="true" /> Filtros
                {(filter.length > 0 || showMeetings || showFullDay) && <span className="rounded-full bg-primary/10 px-2 text-xs text-primary">{filter.length + Number(showMeetings) + Number(showFullDay)}</span>}
              </summary>
              <div className="absolute right-0 z-40 mt-2 w-64 max-w-full rounded-xl border border-border bg-white p-3 shadow-lg sm:max-w-[calc(100vw_-_3.5rem)]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold">Ejecutivos</p>
                  {filter.length > 0 && <button className="text-xs font-semibold text-primary" type="button" onClick={() => setFilter([])}>Mostrar todos</button>}
                </div>
                <div className="mt-1 max-h-40 space-y-1 overflow-y-auto">
                  {executives.map(({ id, name }) => <label className="flex min-h-8 items-center gap-2 text-sm" key={id}>
                    <input type="checkbox" className="accent-primary" checked={filter.includes(id)}
                      onChange={(e) => { const checked = e.target.checked; setFilter((current) => checked ? [...current, id] : current.filter((item) => item !== id)); }} />{name}
                  </label>)}
                </div>
                <button type="button" aria-pressed={showMeetings} onClick={() => setShowMeetings((current) => !current)}
                  className={`mt-2 flex min-h-10 w-full items-center gap-2 rounded-xl border px-3 text-sm font-semibold ${showMeetings ? "border-amber-300 bg-amber-50 text-amber-950" : "border-border hover:bg-slate-50"}`}>
                  <Video size={15} aria-hidden="true" /> Ver reuniones
                </button>
                <label className="mt-2 flex min-h-10 items-center gap-2 px-3 text-sm font-semibold">
                  <input type="checkbox" className="accent-primary" checked={showFullDay} onChange={(e) => setShowFullDay(e.target.checked)} /> Mostrar 24 horas
                </label>
              </div>
            </details>
          </div>}
        </div>
        {!showTrash && view === "Día" && <p className="text-xs text-muted">{showFullDay ? "Disponibilidad de 24 horas." : "Disponibilidad de 07:00 a 20:00."} Incluye las reuniones del Calendario.</p>}
        {!showTrash && view !== "Mes" && hasOutsideHours && <button type="button" className="text-sm font-semibold text-primary hover:underline"
          onClick={() => setShowFullDay(true)}>Ver horario completo</button>}
        {(notice || !loadedPeriod) && <p role="status" className="text-sm text-muted">{!loadedPeriod ? "Cargando…" : notice}</p>}
        {loadedPeriod && loaded.error && <p role="alert" className="text-sm text-rose-700">{loaded.error} <button type="button" className="font-semibold underline" onClick={() => setRefresh((n) => n + 1)}>Reintentar</button></p>}
      </div>
      {showTrash ? <div className="space-y-3 p-4">
        <div className="flex items-center justify-between gap-3">
          <h3 className="font-bold">Papelera de actividades</h3>
          <button ref={closeTrashButton} type="button" aria-label="Cerrar papelera" title="Cerrar papelera"
            className="inline-grid size-10 shrink-0 place-items-center rounded-xl border border-border text-muted hover:bg-slate-50 hover:text-foreground"
            onClick={closeTrash} disabled={restoring !== null}><X size={18} aria-hidden="true" /></button>
        </div>
        <p className="text-sm text-muted">Elige el periodo en el que estaba agendada la actividad para recuperarla.</p>
        {restoreError && <p role="alert" className="text-sm text-rose-700">{restoreError}</p>}
        {ready && matching.length === 0 && <p className="text-sm text-muted">Sin actividades eliminadas en este periodo.</p>}
        {matching.length > 0 && <ul className="divide-y divide-border">
          {matching.map((event) => <li key={event.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
            <div className="min-w-0">
              <p className="break-words font-semibold">{event.title}</p>
              <p className="text-sm text-muted">{fullDate.format(parseCalendarDate(event.start.slice(0, 10))!)} · {eventTimeLabel(event)}</p>
              <p className="text-sm text-muted">{event.assigneeIds.map((id) => names.get(id)).filter(Boolean).join(", ")}</p>
            </div>
            <button type="button" className={button} disabled={restoring !== null} aria-label={`Recuperar ${event.title}`} onClick={() => void restoreActivity(event)}>
              {restoring === event.id ? "Recuperando…" : "Recuperar"}
            </button>
          </li>)}
        </ul>}
      </div> : view === "Mes" ? <>
        <div className="grid grid-cols-7 border-b border-border bg-slate-50 text-center text-xs font-semibold text-muted">
          {["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"].map((label) => <div key={label} className="py-2">{label}</div>)}
        </div>
        <div className="grid grid-cols-7">
          {days.map((day) => {
            const events = activityIntervals(visible, day);
            const meetingCount = events.filter(({ event }) => event.kind === "meeting").length;
            const activityCount = events.length - meetingCount;
            const label = fullDate.format(parseCalendarDate(day)!);
            const activityLabel = activityCount === 1 ? "actividad" : "actividades";
            const meetingLabel = meetingCount === 1 ? "reunión" : "reuniones";
            return <button type="button" key={day} onClick={() => openDay(day)} aria-label={`${label}, ${activityCount} ${activityLabel}${showMeetings ? `, ${meetingCount} ${meetingLabel}` : ""}`}
              aria-current={day === today ? "date" : undefined}
              className={`flex min-h-[66px] min-w-0 flex-col items-start gap-1 border-b border-r border-border p-1.5 text-left text-xs hover:bg-primary/5 sm:p-2 ${day.slice(0, 7) === selected.slice(0, 7) ? "" : "bg-slate-50 text-muted"}`}>
              <span className={`grid size-6 place-items-center font-semibold ${day === today ? "rounded-full bg-primary text-white" : ""}`}>{Number(day.slice(8))}</span>
              {activityCount > 0 && <span className="max-w-full truncate rounded bg-primary/10 px-1 font-semibold text-primary">{activityCount} <span className="hidden sm:inline">{activityLabel}</span></span>}
              {meetingCount > 0 && <span className="max-w-full truncate rounded bg-amber-100 px-1 font-semibold text-amber-950">{meetingCount} <span className="hidden sm:inline">{meetingLabel}</span></span>}
            </button>;
          })}
        </div>
      </> : <Timeline columns={columns} view={view} selected={selected} ready={ready} startHour={startHour} endHour={endHour} names={names} clientNames={clientNames}
        onCreate={(start, executive) => setEditing({ start, executive })} onEdit={(event) => setEditing({ start: event.start, event })} onDay={openDay} />}
    </section>
    {editing && <ActivityEditor event={editing.event} initialStart={editing.start} initialAssignees={editing.executive ? [editing.executive] : filter}
      executives={executives} clients={clients} types={types} onClose={() => { setEditing(null); setRefresh((n) => n + 1); }}
      onTypeAdded={(added) => setTypes((current) => [...current.filter(({ id }) => id !== added.id), added].sort((a, b) => a.name.localeCompare(b.name, "es")))}
      onArchived={() => {
        announceAgendaChange();
        setLoaded((previous) => ({ ...previous, events: previous.events.filter(({ id, kind }) => kind !== "activity" || id !== editing.event?.id) }));
        setEditing(null);
        setNotice("Actividad movida a la papelera.");
        setRefresh((n) => n + 1);
      }}
      onSaved={(event) => {
        announceAgendaChange();
        setEditing(null);
        setSelected(event.start.slice(0, 10));
        setNotice("Actividad guardada.");
        setRefresh((n) => n + 1);
      }} />}
  </div>;
}
