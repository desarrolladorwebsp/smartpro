"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { AlertTriangle, Plus, Trash2, X } from "lucide-react";

import { activityTime, parseActivityTime, type ActivityChoice, type ActivityEvent } from "@/lib/work-activities/calendar";

export const activityEndpoint = "/api/actividades";
const secondary = "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-border px-3 text-sm font-semibold hover:bg-slate-50 disabled:opacity-50";
const dateFormat = new Intl.DateTimeFormat("es-CL", { day: "numeric", month: "short", timeZone: "UTC" });

export function eventTimeLabel(event: { start: string; end: string }) {
  if (event.start.slice(0, 10) === event.end.slice(0, 10)) return `${event.start.slice(11)}–${event.end.slice(11)}`;
  const format = (time: string) => dateFormat.format(parseActivityTime(time)!) + " " + time.slice(11);
  return `${format(event.start)} – ${format(event.end)}`;
}

type Conflict = { event: ActivityEvent; assigneeIds: string[] };
type Reply = { error?: string; type?: ActivityChoice; event?: ActivityEvent };

async function writeActivity(input: object, method: "POST" | "PATCH" = "POST") {
  const response = await fetch(activityEndpoint, {
    method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(input),
  });
  const data = await response.json() as Reply;
  if (!response.ok) throw new Error(data.error ?? "No se pudo guardar.");
  return data;
}

export function updateActivityArchive(event: ActivityEvent, archived: boolean) {
  return writeActivity({ id: event.id, version: event.version, archived }, "PATCH");
}

export function ActivityEditor({ event, initialStart, initialAssignees, executives, clients, types, onTypeAdded, onClose, onSaved, onArchived }: {
  event?: ActivityEvent; initialStart: string; initialAssignees: string[];
  executives: ActivityChoice[]; clients: ActivityChoice[]; types: ActivityChoice[];
  onTypeAdded: (type: ActivityChoice) => void; onClose: () => void;
  onSaved: (event: ActivityEvent) => void; onArchived: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const deleteButton = useRef<HTMLButtonElement>(null);
  const writing = useRef(false);
  const [id] = useState(() => event?.id ?? crypto.randomUUID());
  const dialogTitle = useId();
  const [title, setTitle] = useState(event?.title ?? "");
  const [start, setStart] = useState(event?.start ?? initialStart);
  const [end, setEnd] = useState(() => event?.end ?? activityTime(new Date(parseActivityTime(initialStart)!.getTime() + 3_600_000)));
  const [assigneeIds, setAssigneeIds] = useState(() => (event?.assigneeIds ?? initialAssignees).filter((id) => executives.some((person) => person.id === id)));
  const [clientKey, setClientKey] = useState(event?.clientKey ?? "");
  const [typeId, setTypeId] = useState(event?.typeId ?? "");
  const [addingType, setAddingType] = useState(false);
  const [typeName, setTypeName] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<{ query: string; conflicts: Conflict[]; error?: boolean } | null>(null);
  const validTime = Boolean(parseActivityTime(start) && parseActivityTime(end) && end > start);
  const params = new URLSearchParams({ start, end });
  assigneeIds.forEach((assignee) => params.append("assignee", assignee));
  if (event) params.set("editing", event.id);
  const query = validTime && assigneeIds.length ? params.toString() : "";
  const currentResult = result?.query === query ? result : null;

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  useEffect(() => {
    if (!query) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(activityEndpoint + "?" + query, { signal: controller.signal });
        if (!response.ok) throw new Error();
        const body = await response.json() as { conflicts: Conflict[] };
        if (!controller.signal.aborted) setResult({ query, conflicts: body.conflicts });
      } catch {
        if (!controller.signal.aborted) setResult({ query, conflicts: [], error: true });
      }
    }, 180);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [query]);

  function chooseType(id: string, choice?: ActivityChoice) {
    const previousType = types.find((type) => type.id === typeId);
    if (!title.trim() || previousType?.name === title) setTitle(choice?.name ?? "");
    setTypeId(id);
  }

  async function saveType() {
    if (writing.current || !typeName.trim()) return;
    writing.current = true;
    setBusy(true);
    setError("");
    try {
      const { type } = await writeActivity({ kind: "type", name: typeName });
      if (!type) throw new Error("No se pudo agregar el tipo.");
      onTypeAdded(type);
      chooseType(type.id, type);
      setTypeName("");
      setAddingType(false);
    } catch (error) {
      setError(error instanceof Error ? error.message : "No se pudo agregar el tipo.");
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }

  async function save(eventForm: FormEvent) {
    eventForm.preventDefault();
    if (writing.current || !validTime || !assigneeIds.length || !title.trim() || addingType || confirmArchive) return;
    writing.current = true;
    setBusy(true);
    setError("");
    try {
      const saved = await writeActivity({ kind: "activity", id, version: event?.version ?? null,
        title, start, end, assigneeIds, clientKey: clientKey || null, typeId: typeId || null });
      if (!saved.event) throw new Error("No se pudo guardar la actividad.");
      onSaved(saved.event);
    } catch (error) {
      setError(error instanceof Error ? error.message : "No se pudo guardar la actividad.");
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }

  function returnToEditor() {
    setConfirmArchive(false);
    setError("");
    requestAnimationFrame(() => deleteButton.current?.focus());
  }

  async function archive() {
    if (!event || writing.current) return;
    writing.current = true;
    setBusy(true);
    setError("");
    try {
      await updateActivityArchive(event, true);
      onArchived();
    } catch (error) {
      setError(error instanceof Error ? error.message : "No se pudo eliminar la actividad.");
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby={dialogTitle} onCancel={(e) => {
      e.preventDefault();
      if (busy) return;
      if (confirmArchive) returnToEditor();
      else onClose();
    }}
      className="fixed inset-0 m-auto w-[calc(100%_-_1.5rem)] max-w-xl overflow-hidden rounded-[22px] border border-border bg-white text-foreground shadow-xl backdrop:bg-black/40">
      <form onSubmit={save} className="flex max-h-[90dvh] flex-col">
        <header className="flex shrink-0 items-center justify-between gap-4 border-b border-border px-5 py-3">
          <h2 id={dialogTitle} className="text-lg font-bold">{event ? "Editar actividad" : "Nueva actividad"}</h2>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Cerrar" className="grid size-9 place-items-center rounded-lg text-muted hover:bg-slate-100"><X size={18} /></button>
        </header>
        <div inert={confirmArchive} className="min-h-0 space-y-4 overflow-y-auto p-5">
          <div className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
            <label className="text-sm font-semibold">Tipo de actividad
              <select value={typeId} onChange={(e) => chooseType(e.target.value, types.find((type) => type.id === e.target.value))} className="dashboard-field mt-1">
                <option value="">Personalizada</option>
                {types.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
              </select>
            </label>
            <button type="button" className={secondary} disabled={busy || addingType} onClick={() => setAddingType(true)}><Plus size={15} /> Agregar a la lista</button>
          </div>
          {addingType && <div className="space-y-2 rounded-xl border border-border p-3">
            <label className="block text-sm font-semibold">Nombre del nuevo tipo
              <input autoFocus value={typeName} onChange={(e) => setTypeName(e.target.value)} maxLength={80} className="dashboard-field mt-1" />
            </label>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={secondary} disabled={busy || !typeName.trim()} onClick={() => void saveType()}>Guardar tipo</button>
              <button type="button" className={secondary} disabled={busy} onClick={() => setAddingType(false)}>Cancelar tipo</button>
            </div>
          </div>}
          <label className="block text-sm font-semibold">Título
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ej. Grabación en Axessia" required maxLength={160} className="dashboard-field mt-1" />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="min-w-0 text-sm font-semibold">Inicio
              <input type="datetime-local" required value={start} className="dashboard-field mt-1"
                onChange={(e) => {
                  const next = e.target.value;
                  const parsed = parseActivityTime(next);
                  if (parsed) {
                    const original = parseActivityTime(start);
                    const finish = parseActivityTime(end);
                    const duration = original && finish ? Math.max(60_000, finish.getTime() - original.getTime()) : 3_600_000;
                    setEnd(activityTime(new Date(parsed.getTime() + duration)));
                  }
                  setStart(next);
                }} />
            </label>
            <label className="min-w-0 text-sm font-semibold">Término
              <input type="datetime-local" required value={end} onChange={(e) => setEnd(e.target.value)} className="dashboard-field mt-1" />
            </label>
          </div>
          {start && end && !validTime && <p className="text-sm text-rose-700">El término debe ser posterior al inicio.</p>}
          <fieldset>
            <legend className="text-sm font-semibold">Ejecutivos asignados</legend>
            <div className="mt-1 grid max-h-36 gap-1 overflow-y-auto rounded-xl border border-border p-2 sm:grid-cols-2">
              {executives.map(({ id, name }) => <label key={id} className="flex min-h-8 items-center gap-2 break-words text-sm">
                <input type="checkbox" checked={assigneeIds.includes(id)} className="accent-primary" onChange={(e) => {
                  const checked = e.target.checked;
                  setAssigneeIds((current) => checked ? [...current, id] : current.filter((item) => item !== id));
                }} /> {name}
              </label>)}
            </div>
          </fieldset>
          <label className="block text-sm font-semibold">Cliente <span className="font-normal text-muted">(opcional)</span>
            <select value={clientKey} onChange={(e) => setClientKey(e.target.value)} className="dashboard-field mt-1">
              <option value="">Sin cliente</option>
              {clients.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
          {query && !currentResult && <p role="status" className="text-xs text-muted">Revisando cruces de horario…</p>}
          {currentResult?.error && <p role="status" className="text-sm text-amber-900">No se pudo revisar el horario; puedes guardar la actividad.</p>}
          {Boolean(currentResult?.conflicts.length) && <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
            <p className="flex items-center gap-2 font-bold"><AlertTriangle size={16} /> Cruce de horario</p>
            <ul className="mt-1 space-y-1">{currentResult?.conflicts.map(({ event, assigneeIds }) => <li key={event.kind + event.id}>
              {assigneeIds.map((id) => executives.find((person) => person.id === id)?.name).filter(Boolean).join(", ")} · {event.title} · {eventTimeLabel(event)}
            </li>)}</ul>
            <p className="mt-1">Puedes guardar la actividad igual.</p>
          </div>}
          {!confirmArchive && error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
        </div>
        <footer className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-border px-5 py-3">
          {confirmArchive && <div className="w-full text-sm">
            <p className="font-semibold">¿Eliminar esta actividad?</p>
            <p className="text-muted">Puedes recuperarla desde la papelera del periodo en que estaba agendada.</p>
            {error && <p role="alert" className="mt-2 text-rose-700">{error}</p>}
          </div>}
          {event && !confirmArchive && <button ref={deleteButton} type="button" disabled={busy} onClick={() => { setError(""); setConfirmArchive(true); }}
            className={secondary + " mr-auto text-rose-700"}><Trash2 size={16} aria-hidden="true" /> Eliminar</button>}
          {confirmArchive ? <>
            <button type="button" autoFocus disabled={busy} onClick={returnToEditor} className={secondary}>Volver a editar</button>
            <button type="button" disabled={busy} onClick={() => void archive()}
              className="min-h-10 rounded-xl bg-rose-700 px-4 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Eliminando…" : "Mover a la papelera"}</button>
          </> : <>
            <button type="button" onClick={onClose} disabled={busy} className={secondary}>Cancelar</button>
            <button type="submit" disabled={busy || !title.trim() || !validTime || !assigneeIds.length || addingType}
              className="min-h-10 rounded-xl bg-primary px-4 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Guardando…" : "Guardar actividad"}</button>
          </>}
        </footer>
      </form>
    </dialog>
  );
}
