"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ChevronDown, Copy, Plus, Trash2, X } from "lucide-react";
import {
  asMinutes, duration, monthDue, states, type DraftTask, type Mutation,
  type PlanData, type SavePlan, type State, type Task, type TaskEntry,
} from "@/lib/tracking/plan";

import { PersonIdentity } from "./TrackingUI";

export type Editor = { kind: "project" | "create" } | { kind: "edit" | "state" | "log" | "note" | "trash" | "restore"; task: Task; complete?: boolean };
type Props = {
  context?: string;
  internal?: { date?: string; time?: string; owner?: string; selfOnly: boolean };
  children?: ReactNode;
  originId?:string; editor: Editor; data: Pick<PlanData, "projects" | "areas" | "people" | "today" | "clientKey">; project: string; area: string; savePlan: SavePlan;
  onClose: () => void; onSaved: (message: string, projectId?: string, due?: string) => void;
};
const titles = { trash: "Mover a la papelera", restore: "Restaurar tarea", project: "Crear proyecto", create: "Nueva tarea", edit: "Editar tarea", state: "Estado y entrega", log: "Registrar horas", note: "Agregar anotación" };
const input = "mt-1 block h-10 w-full min-w-0 rounded-xl border border-border bg-white px-3 text-sm font-normal";
const label = "block min-w-0 text-xs font-semibold text-slate-700";
const link = "inline-flex cursor-pointer items-center gap-1 rounded-lg p-1.5 text-sm font-semibold text-primary hover:bg-violet-50";

function Hours({ value, change }: { value: string; change: (value: string) => void }) {
  return <input required inputMode="decimal" pattern="[0-9]{1,5}([.,][0-9]{1,2})?" className={input}
    placeholder="Ej. 1,5" value={value} onChange={event => change(event.target.value)} />;
}

function LoggedTime({ task }: { task: Task }) {
  const { estimatedMinutes, loggedMinutes } = task;
  const remaining = estimatedMinutes - loggedMinutes;
  const percent = estimatedMinutes > 0 ? Math.min(100, loggedMinutes / estimatedMinutes * 100) : 0;
  const total = duration(loggedMinutes) + " de " + duration(estimatedMinutes);
  return <section className="space-y-2.5 rounded-2xl bg-violet-50 p-4">
    <h4 className="font-bold wrap-anywhere">{task.title}</h4>
    <div role="progressbar" aria-label="Horas registradas" aria-valuenow={Math.round(percent)} aria-valuetext={total}
      className="h-2 overflow-hidden rounded-full bg-violet-200">
      <div className="h-full rounded-full bg-primary" style={{ width: percent + "%" }}/>
    </div>
    <div className="flex flex-wrap justify-between gap-1 text-[13px] font-semibold tabular-nums">
      <span>{total}</span>
      {remaining < 0 ? <span className="text-red-700">+{duration(-remaining)} sobre la estimación</span>
        : <span>{duration(remaining)} {remaining === 60 ? "pendiente" : "pendientes"}</span>}
    </div>
  </section>;
}

function LogHistory({ entries }: { entries: TaskEntry[] }) {
  return <details className="group text-sm">
    <summary className="flex w-fit cursor-pointer list-none items-center gap-1 py-1 font-semibold text-primary hover:underline">
      Ver historial ({entries.length}) <ChevronDown size={16} className="group-open:rotate-180" aria-hidden/>
    </summary>
    {!entries.length && <p className="mt-2 text-muted">Aún no hay horas registradas.</p>}
    <ul className="mt-2 divide-y divide-border border-t border-border">
      {entries.map(entry => <li key={entry.id} className="py-3">
        <div className="flex items-center justify-between gap-2">
          <PersonIdentity userId={entry.actorId} name={entry.author} size="medium"
            subtitle={<time dateTime={entry.date}>{entry.date.split("-").reverse().join("/")}</time>}/>
          <strong className="shrink-0 tabular-nums">{duration(entry.minutes)}</strong>
        </div>
        <p className="mt-1 pl-10 whitespace-pre-wrap text-slate-700 wrap-anywhere">{entry.description}</p>
      </li>)}
    </ul>
  </details>;
}

function TaskHistory({ task, clientKey, compact }: { task: Task; clientKey: string; compact?: boolean }) {
  const [entries, setEntries] = useState<TaskEntry[] | null>(task.entryCount ? null : []);
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (!task.entryCount) return;
    const controller = new AbortController();
    const url = "/api/clients/" + encodeURIComponent(clientKey) + "/task-entries?task=" + encodeURIComponent(task.id);
    fetch(url, { cache: "no-store", signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error();
      const rows = await response.json();
      if (!controller.signal.aborted) setEntries(rows);
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [task.id, task.entryCount, clientKey, attempt]);
  if (failed) return <p role="alert" className="text-sm">No se pudo cargar el historial.{" "}
    <button type="button" className={link} onClick={() => { setFailed(false); retry(v => v + 1); }}>Reintentar</button></p>;
  if (!entries) return <p role="status" className="text-sm text-muted">Cargando horas…</p>;
  if (compact) return <LogHistory entries={entries}/>;
  return <section className="space-y-2">
    <h4 className="text-sm font-semibold">Horas registradas</h4>
    {entries.map(entry => <div key={entry.id} className="border-t border-border pt-2 text-xs">
      <strong>{entry.author} · {entry.date} · {duration(entry.minutes)}</strong>
      <p className="mt-1 whitespace-pre-wrap break-words text-muted">{entry.description}</p>
    </div>)}
  </section>;
}

export function PlanDialog({ context, internal, children, originId, editor, data, area, project, savePlan, onClose, onSaved }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const task = "task" in editor ? editor.task : null;
  const [projectId, setProjectId] = useState(task?.projectId || project || data.projects[0]?.id || "");
  const [months, setMonths] = useState("1");
  const [recurring, setRecurring] = useState(false);
  const [status, setStatus] = useState<State>(editor.kind === "state" && editor.complete ? "DONE" : task?.status ?? "PENDING");
  const [hours, setHours] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const blank = (): DraftTask => ({ title: "", areaId: area || data.areas[0].id, due: internal?.date ?? data.today, dueTime: internal?.time, hours: "", owners: internal?.owner ? [internal.owner] : [] });
  const [rows, setRows] = useState<DraftTask[]>(() => [task ? {
    title: task.title, areaId: task.areaId, due: task.due, dueTime: task.dueTime ?? "", hours: String(Number((task.estimatedMinutes / 60).toFixed(2))).replace(".", ","),
    owners: task.owners.map(o => o.id).filter(id => data.people.some(u => u.id === id)),
  } : blank()]);
  const planning = editor.kind === "edit" || editor.kind === "create";
  const count = recurring ? Number(months) : 1;
  const total = rows.length * count;
  const excess = task ? task.loggedMinutes + (asMinutes(hours) || 0) - task.estimatedMinutes : 0;
  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    return () => modal.close();
  }, []);
  function update(index: number, values: Partial<DraftTask>) {
    setRows(prev => prev.map((row, i) => i === index ? { ...row, ...values } : row));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current) return;
    const form = new FormData(event.currentTarget);
    const text = (field: string) => String(form.get(field) ?? "").trim();
    if (planning && rows.some(row => !row.owners.length || !row.title.trim() || !asMinutes(row.hours))) {
      setError("Indica un nombre, horas positivas y al menos un responsable por tarea.");
      return;
    }
    let cmd: Mutation;
    if (editor.kind === "project") cmd = { kind: "project", name: text("name") };
    else if (editor.kind === "create") cmd = { kind: "create", originId, projectId, rows, months: count };
    else if (task) {
      const target = { id: task.id, version: task.version };
      if (editor.kind === "edit") cmd = { kind: "edit", ...target, projectId, row: rows[0] };
      else if (editor.kind === "trash" || editor.kind === "restore") cmd = { kind: editor.kind, ...target };
      else if (editor.kind === "log") cmd = { kind: "log", ...target, hours, date: text("date"), description: text("description") };
      else if (editor.kind === "note") cmd = { kind: "note", ...target, description: text("description") };
      else cmd = { kind: "state", ...target, status, deliveryUrl: text("url") };
    } else return;
    busy.current = true;
    setSaving(true);
    setError("");
    try {
      const result = await savePlan(cmd);
      if (result.error) { setError(result.error); return; }
      const messages = {
        trash: "Tarea movida a la papelera. Puedes restaurarla desde Papelera.",
        restore: "Tarea restaurada con el estado «" + states[status] + "».",
        note: internal ? "Anotación guardada en la tarea interna." : "Anotación guardada en el historial del cliente.",
        create: total === 1 ? (internal ? "Tarea interna creada." : "Tarea creada.") : total + " tareas creadas.", log: "Horas registradas.",
        state: status === "DONE" ? (internal ? "Tarea completada. Puedes verla en Internas cerradas." : "Entrega registrada en Completadas.") : "Estado actualizado.",
        edit: "Tarea actualizada.", project: "Proyecto creado. Ya puedes agregar tareas.",
      };
      onSaved(messages[cmd.kind], result.projectId, planning ? rows[0].due : undefined);
    } catch {
      setError("No se pudo confirmar el cambio. Recarga la ficha antes de volver a intentar.");
    } finally { busy.current = false; setSaving(false); }
  }

  return (
    <dialog ref={dialog} aria-labelledby="plan-title" onCancel={event => { event.preventDefault(); if (!saving) onClose(); }}
      className={"m-auto w-[calc(100%-1.5rem)] rounded-3xl bg-white text-foreground shadow-2xl backdrop:bg-slate-950/40 " + (planning ? "max-w-3xl" : "max-w-lg")}>
      <form onSubmit={submit} className="flex max-h-[90dvh] flex-col">
        <div className="flex items-center justify-between gap-2 border-b border-border px-5 py-4">
          <div className="min-w-0">
            <h3 className="text-xl font-bold tracking-tight" id="plan-title">{internal && planning ? editor.kind === "edit" ? "Editar tarea interna" : "Nueva tarea interna" : titles[editor.kind]}</h3>
            {context && <p className="text-sm text-muted wrap-anywhere">{context}</p>}
          </div>
          <button type="button" className={link} aria-label="Cerrar" disabled={saving} onClick={onClose}><X size={19} /></button>
        </div>
        <div className="min-h-0 space-y-4 overflow-y-auto p-5">
          {editor.kind === "project" && <label className={label}>Nombre del proyecto<input required className={input} name="name" maxLength={160} /></label>}
          {planning && <>
            {!internal && <label className={label}>Proyecto<select required disabled={!!originId && !!project} className={input} value={projectId} onChange={event => setProjectId(event.target.value)}>
              {data.projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select></label>}
            {rows.map((row, i) => (
              <fieldset key={i} className="space-y-3 rounded-2xl border border-border bg-slate-50/70 p-3">
                <div className="flex items-center justify-between">
                  <strong className="text-sm">Tarea {i + 1}</strong>
                  {editor.kind === "create" && <div>
                    <button type="button" className={link} disabled={rows.length >= 50} onClick={() => setRows([...rows, { ...row }])}><Copy size={14} /> Duplicar</button>
                    {rows.length > 1 && <button type="button" className={link} aria-label={"Quitar tarea " + (i + 1)} onClick={() => setRows(rows.filter((_, n) => n !== i))}><Trash2 size={15} /></button>}
                  </div>}
                </div>
                <label className={label}>Tarea o entregable<input required maxLength={180} className={input} value={row.title} onChange={e => update(i, { title: e.target.value })} /></label>
                <div className={internal ? "grid gap-3 sm:grid-cols-2" : "grid gap-3 sm:grid-cols-3"}>
                  <label className={label}>Área<select className={input} value={row.areaId} onChange={e => update(i, { areaId: e.target.value })}>
                    {data.areas.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}
                  </select></label>
                  <label className={label}>Vencimiento<input type="date" required className={input} value={row.due} onChange={e => update(i, { due: e.target.value })} /></label>
                  {internal && <label className={label}>Hora de vencimiento (opcional)<input type="time" className={input} value={row.dueTime ?? ""} onChange={e => update(i, { dueTime: e.target.value })}/></label>}
                  <label className={label}>Horas estimadas<Hours value={row.hours} change={value => update(i, { hours: value })} /></label>
                </div>
                <fieldset>
                  <legend className={label}>Responsables</legend>
                  <div className="mt-1.5 flex max-h-32 flex-wrap gap-1.5 overflow-auto">
                    {data.people.map(user => <label key={user.id} className="flex cursor-pointer items-center gap-1.5 rounded-full border border-border bg-white px-3 py-1.5 text-xs has-checked:border-violet-400 has-checked:bg-violet-50 has-checked:text-primary">
                      <input type="checkbox" disabled={internal?.selfOnly} className="accent-primary" checked={row.owners.includes(user.id)}
                        onChange={e => update(i, { owners: e.target.checked ? [...row.owners, user.id] : row.owners.filter(id => id !== user.id) })} />{user.name}
                    </label>)}
                  </div>
                </fieldset>
              </fieldset>
            ))}
            {editor.kind === "create" && <>
              <button type="button" className={link} disabled={rows.length >= 50} onClick={() => setRows([...rows, blank()])}><Plus size={16} /> Agregar otra tarea</button>
              <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" className="accent-primary" checked={recurring}
                onChange={e => { setRecurring(e.target.checked); setMonths("3"); }} /> Repetir mensualmente</label>
              {recurring && <div className="space-y-2">
                <label className={label}>Meses, incluido el primero<input className={input} required type="number" min={2} max={36} value={months} onChange={e => setMonths(e.target.value)} /></label>
                {count >= 2 && count <= 36 && rows.map((row,i) => row.due && <p key={i} className="text-xs text-muted">
                  Tarea {i+1} · {row.due} a {monthDue(row.due, count - 1)}
                </p>)}
                <p className="text-xs text-muted">Si el mes es más corto, se usa su último día. Cada fecha genera una tarea independiente.</p>
              </div>}
            </>}
          </>}
          {task && !planning && <>
            {editor.kind === "trash" || editor.kind === "restore" ? <>
              <div className="rounded-xl bg-soft-background p-3">
                <p className="font-bold wrap-anywhere">{task.title}</p>
                <p className="text-sm">{states[task.status]} · {duration(task.loggedMinutes)} registradas</p>
              </div>
              <p className="text-sm">{editor.kind === "trash"
                ? internal ? "Se retirará de Resumen y Calendario para todos sus responsables. Se conservarán el historial, las horas y la entrega." : "La tarea se quitará del plan y del resumen de todos sus responsables. Se conservarán las horas, el historial y la entrega. Las publicaciones vinculadas seguirán programadas."
                : "La tarea volverá al plan con el mismo estado, responsables, vencimiento, historial y horas registradas."}</p>
              {!!task.entryCount && <TaskHistory key={task.id} task={task} clientKey={data.clientKey} compact/>}
            </> : editor.kind === "note" ? <>
              <strong className="block wrap-anywhere">{task.title}</strong>
              <label className={label}>Nota interna<textarea required maxLength={2000} name="description"
                className={input + " h-28! py-2"} placeholder="Escribe la anotación…"/></label>
              <p className="text-sm text-muted">{internal ? "La nota quedará en el historial de esta tarea." : "Se guardará en el historial del cliente, vinculada a esta tarea."} No suma horas ni cambia el estado.</p>
            </> : editor.kind === "log" ? <>
              <LoggedTime task={task}/>
              <div className="grid gap-3 min-[420px]:grid-cols-2">
                <label className={label}>Fecha<input type="date" className={input} name="date" required max={data.today} defaultValue={data.today} /></label>
                <label className={label}>Horas trabajadas<Hours value={hours} change={setHours} /></label>
              </div>
              <label className={label}>Trabajo que realizaste<textarea className={input + " h-24! py-2"} required maxLength={2000} name="description" placeholder="Describe tu avance…" /></label>
              {excess > 0 && hours && <p role="status" className="text-sm font-semibold text-red-700">
                Con este registro superarás la estimación en {duration(excess)}.
              </p>}
              <TaskHistory key={task.id} task={task} clientKey={data.clientKey} compact/>
            </> : <>
              <div className="rounded-xl bg-soft-background p-3">
                <p className="break-words font-bold">{task.title}</p>
                <p className="text-sm">{duration(task.loggedMinutes)} registradas de {duration(task.estimatedMinutes)} estimadas</p>
                {excess > 0 && <p className="text-sm font-bold text-red-600">+{duration(excess)} sobre la estimación</p>}
              </div>
              <label className={label}>Estado<select className={input} value={status} onChange={e => setStatus(e.target.value as State)}>
                {Object.entries(states).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </select></label>
              <label className={label}>Enlace de entrega (opcional)<input type="url" name="url" maxLength={2048} className={input} defaultValue={task.deliveryUrl} placeholder="https://" /></label>
              {status === "DONE" && <p className="text-sm text-muted">{task.delivered ? "Entrega registrada el " + task.delivered : "Al guardar se registrará la fecha de entrega."}</p>}
            </>}
            {children}
            {editor.kind === "state" && !!task.entryCount && <TaskHistory key={task.id} task={task} clientKey={data.clientKey} />}
          </>}
        </div>
        <div className="border-t border-border p-4">
          {error && <p role="alert" className="mb-2 text-sm text-red-700">{error}</p>}
          <div className="flex justify-end gap-3">
            <button type="button" className={link} disabled={saving} onClick={onClose}>Cancelar</button>
            <button type="submit" disabled={saving} className={"cursor-pointer rounded-xl px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 " + (editor.kind === "trash" ? "bg-rose-700" : "bg-primary")}>
              {saving ? "Guardando…" : editor.kind === "trash" || editor.kind === "restore" ? titles[editor.kind]
                : editor.kind === "create" ? (total > 1 ? "Crear " + total + " tareas" : "Crear tarea") : editor.kind === "project" ? "Crear proyecto" : editor.kind === "log" ? "Guardar horas" : "Guardar"}
            </button>
          </div>
        </div>
      </form>
    </dialog>
  );
}
