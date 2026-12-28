"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { AlertTriangle, CalendarClock } from "lucide-react";

import { activityBlocksSchedule, activityEndpoint, meetingArchiveCancelsZoom, parseActivityTime, type ActivityChoice, type ActivityEvent, type ActivityStatus } from "@/lib/work-activities/calendar";
import { meetingLinkLabel } from "@/lib/meeting-platform";
import { AgendaMeetingRecipients } from "./AgendaMeetingActions";

export type ActivityScheduleChange = {
  event: ActivityEvent;
  start: string;
  end: string;
  mode: "move" | "resize" | "edit" | "archive";
  meetingStatus?: ActivityStatus;
};

type Overlap = { event: ActivityEvent; assigneeIds: string[] };

const dateFormat = new Intl.DateTimeFormat("es-CL", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

function dateLabel(value: string) {
  const parsed = parseActivityTime(value);
  return parsed ? dateFormat.format(parsed) : value.slice(0, 10);
}

function ScheduleInterval({ start, end }: { start: string; end: string }) {
  const startTime = <time dateTime={start}>{start.slice(11)}</time>;
  const endTime = <time dateTime={end}>{end.slice(11)}</time>;

  if (start.slice(0, 10) === end.slice(0, 10)) {
    return <>
      <span className="block capitalize">{dateLabel(start)}</span>
      <span className="block font-medium tabular-nums">{startTime}–{endTime}</span>
    </>;
  }

  return <>
    <span className="block">Desde el {dateLabel(start)} a las {startTime}</span>
    <span className="block">Hasta el {dateLabel(end)} a las {endTime}</span>
  </>;
}

export function ActivityScheduleDialog({ change, saving, error, editEndOnly = false, executives,
  assigneeIds = change.event.assigneeIds, onCancel, onConfirm }: {
  change: ActivityScheduleChange;
  saving: boolean;
  error?: string;
  editEndOnly?: boolean;
  executives: readonly ActivityChoice[];
  assigneeIds?: readonly string[];
  onCancel: () => void;
  onConfirm: (start: string, end: string, recipients: string[]) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const firstField = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const timeErrorId = useId();
  const archiving = change.mode === "archive";
  const provider = change.event.meeting?.joinUrl ? meetingLinkLabel(change.event.meeting.joinUrl) : "la plataforma de reuniones";
  const archiveCancels = archiving && change.event.kind === "meeting" && meetingArchiveCancelsZoom(change.event);
  const cancelling = change.meetingStatus === "cancelled";
  const removing = archiving || cancelling;
  const reactivating = Boolean(change.meetingStatus && !cancelling);
  const editable = change.mode === "edit" && !cancelling;
  const durationOnly = change.mode === "resize" || (editable && editEndOnly);
  const [start, setStart] = useState(change.start);
  const [end, setEnd] = useState(change.end);
  const [reviewing, setReviewing] = useState(!editable);
  const [selection, setSelection] = useState<{ mode: "none" | "select"; ids: string[] } | null>(null);
  const askingRecipients = change.event.kind === "meeting" && reviewing && (!archiving || archiveCancels);
  const recipientsReady = !askingRecipients || selection?.mode === "none" || Boolean(selection?.ids.length);
  const validTime = Boolean(parseActivityTime(start) && parseActivityTime(end) && end > start);
  const changed = archiving || Boolean(change.meetingStatus) || start !== change.event.start || end !== change.event.end;
  const [conflictResult, setConflictResult] = useState<{ query: string; overlaps: Overlap[]; failed?: boolean } | null>(null);
  const params = new URLSearchParams({ start, end, editing: change.event.id, editingKind: change.event.kind });
  assigneeIds.forEach((id) => params.append("assignee", id));
  const conflictQuery = reviewing && validTime && changed && assigneeIds.length && !removing &&
    (reactivating || activityBlocksSchedule(change.event)) ? params.toString() : "";
  const conflictCheck = conflictResult?.query === conflictQuery ? conflictResult : null;
  const checkingConflicts = Boolean(conflictQuery && !conflictCheck);
  const names = new Map(executives.map(({ id, name }) => [id, name]));
  const title = archiving ? (change.event.kind === "meeting" ? "Eliminar reunión" : "Eliminar actividad")
    : cancelling ? `Cancelar reunión de ${provider}` : reactivating ? `Reactivar reunión de ${provider}` : reviewing
    ? durationOnly ? "Confirmar cambio de duración" : "Confirmar cambio de horario"
    : durationOnly ? "Ajustar duración" : "Cambiar horario";

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  useEffect(() => {
    if (reviewing) cancel.current?.focus();
    else firstField.current?.focus();
  }, [reviewing]);

  useEffect(() => {
    if (!conflictQuery) return;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      setConflictResult({ query: conflictQuery, overlaps: [], failed: true });
      controller.abort();
    }, 2500);
    async function check() {
      try {
        const response = await fetch(activityEndpoint + "?" + conflictQuery, { signal: controller.signal });
        if (!response.ok) throw new Error();
        const data = await response.json() as { conflicts: Overlap[] };
        if (!controller.signal.aborted) setConflictResult({ query: conflictQuery, overlaps: data.conflicts });
      } catch {
        if (!controller.signal.aborted) setConflictResult({ query: conflictQuery, overlaps: [], failed: true });
      } finally {
        window.clearTimeout(timeout);
      }
    }
    void check();
    return () => { window.clearTimeout(timeout); controller.abort(); };
  }, [conflictQuery]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !validTime || !changed || !recipientsReady) return;
    if (reviewing) onConfirm(start, end, selection?.ids ?? []);
    else setReviewing(true);
  }

  return <dialog
    ref={dialog}
    aria-labelledby={titleId}
    aria-describedby={descriptionId}
    className="fixed inset-0 m-auto w-[calc(100%_-_1.5rem)] max-w-lg overflow-hidden rounded-[22px] border border-border bg-white text-foreground shadow-xl backdrop:bg-black/40"
    onCancel={(event) => {
      event.preventDefault();
      if (!saving) onCancel();
    }}
  >
    <form className="flex max-h-[90dvh] flex-col" onSubmit={submit}>
      <header className="flex shrink-0 items-center gap-3 border-b border-border bg-slate-50/60 p-4 sm:px-5">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
          <CalendarClock size={20} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h2 id={titleId} className="text-lg leading-tight font-bold tracking-tight">
            {title}
          </h2>
          <p id={descriptionId} className="mt-1 wrap-anywhere text-sm text-muted">{change.event.title}</p>
        </div>
      </header>
      <div className="space-y-3 overflow-y-auto px-4 py-4 sm:px-5">
        {reviewing ? <>
          <dl className={removing ? "text-sm" : "grid gap-2 text-sm sm:grid-cols-2"}>
            <div className="rounded-xl border border-border p-3">
              <dt className="mb-1 font-semibold text-muted">Horario actual</dt>
              <dd><ScheduleInterval start={change.event.start} end={change.event.end} /></dd>
            </div>
            {!removing && <div className="rounded-xl border border-primary/20 bg-primary/5 p-3">
              <dt className="mb-1 font-semibold text-primary">Nuevo horario</dt>
              <dd><ScheduleInterval start={start} end={end} /></dd>
            </div>}
          </dl>
          {checkingConflicts && <p role="status" className="text-xs text-muted">Revisando cruces del nuevo horario…</p>}
          {conflictCheck?.failed && <p role="status" className="text-sm text-amber-900">No se pudo revisar si el nuevo horario tiene cruces.</p>}
          {Boolean(conflictCheck?.overlaps.length) && <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
            <p className="flex items-center gap-2 font-semibold"><AlertTriangle size={16} aria-hidden="true" /> Cruce en el nuevo horario</p>
            <ul className="mt-1 space-y-2">
              {conflictCheck?.overlaps.map(({ event, assigneeIds: shared }) => <li key={event.kind + event.id}>
                <span className="block wrap-anywhere">{shared.flatMap((id) => names.get(id) ?? []).join(", ")} · {event.title}</span>
                <ScheduleInterval start={start > event.start ? start : event.start} end={end < event.end ? end : event.end} />
              </li>)}
            </ul>
            <p className="mt-2">Puedes confirmar el cambio de todas formas.</p>
          </div>}
          <p className="text-sm text-muted">{archiving
            ? "El evento saldrá del Calendario. Podrás recuperarlo desde la papelera."
            : cancelling ? `La reunión se cancelará en ${provider} y liberará el horario de los ejecutivos.`
            : reactivating ? `${provider} generará un nuevo enlace. El cambio quedará registrado en el historial.`
              : askingRecipients ? `El nuevo horario se actualizará en ${provider} y quedará registrado en el historial.`
                : "Al confirmar, el cambio quedará registrado en las notas de la actividad con tu nombre."}</p>
          {archiveCancels && <p className="text-sm text-muted">También se cancelará la cita en {provider}. Si recuperas la reunión, volverá al Calendario como cancelada.</p>}
          {askingRecipients && <AgendaMeetingRecipients meeting={change.event} value={selection} onChange={setSelection} disabled={saving} />}
          {error && <p role="alert" className="rounded-lg bg-rose-50 p-2 text-sm text-rose-800">{error}</p>}
        </> : <>
          {durationOnly ? <dl className="text-sm">
            <dt className="mb-1 font-semibold">Horario actual</dt>
            <dd className="text-muted"><ScheduleInterval start={change.event.start} end={change.event.end} /></dd>
          </dl> : <label className="block text-sm font-semibold">
            Inicio
            <input ref={firstField} type="datetime-local" required value={start} onChange={(event) => setStart(event.target.value)}
              className="dashboard-field mt-1" />
          </label>}
          <label className="block text-sm font-semibold">
            Término
            <input ref={durationOnly ? firstField : undefined} type="datetime-local" required value={end}
              onChange={(event) => setEnd(event.target.value)} aria-invalid={!validTime || undefined}
              aria-describedby={!validTime ? timeErrorId : undefined} className="dashboard-field mt-1" />
          </label>
          {!validTime && <p id={timeErrorId} className="text-sm text-rose-800">Ingresa un término posterior al inicio.</p>}
        </>}
      </div>
      <footer className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-border px-4 py-3 sm:px-5">
        {editable && reviewing && <button type="button" disabled={saving} onClick={() => setReviewing(false)}
          className="mr-auto min-h-10 rounded-xl px-3 text-sm font-semibold text-primary hover:bg-primary/5 disabled:opacity-50">
          Atrás
        </button>}
        <button ref={cancel} type="button" disabled={saving} onClick={onCancel}
          className="min-h-10 rounded-xl border border-border px-3 text-sm font-semibold hover:bg-slate-50 disabled:opacity-50">
          {removing ? "Volver" : "Cancelar"}
        </button>
        <button type="submit" disabled={saving || !validTime || !changed || !recipientsReady}
          className="min-h-10 rounded-xl bg-primary px-4 text-sm font-semibold text-white hover:bg-primary/90 disabled:opacity-50">
          {saving ? "Guardando…" : archiving ? "Mover a la papelera" : cancelling ? "Confirmar cancelación" : reviewing ? "Confirmar cambio" : "Revisar cambio"}
        </button>
      </footer>
    </form>
  </dialog>;
}
