"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ChevronDown, CircleCheck, ClockPlus, ListChecks, NotebookPen, RotateCcw, Trash2 } from "lucide-react";
import { loadDashboardTrash, saveDashboardTask } from "@/app/dashboard/(overview)/task-actions";
import type { DashboardTask, TaskOverview } from "@/lib/tracking/dashboard";
import { duration, states } from "@/lib/tracking/plan";
import { PersonIdentity, ResultCount, StatusBadge, panel } from "./TrackingUI";
import { PlanDialog } from "./WorkPlanDialog";

const priorities = {
  late: ["Vencida", "bg-rose-600", "text-rose-800"],
  today: ["Hoy", "bg-orange-500", "text-orange-800"],
  soon: ["Próxima", "bg-amber-400", "text-amber-900"],
  later: ["Futura", "bg-slate-400", "text-slate-600"],
};
const counters = [
  ["open", "Abiertas", "bg-violet-50 text-violet-800"],
  ["late", "Vencidas", "bg-rose-50 text-rose-800"],
  ["today", "Para hoy", "bg-orange-50 text-orange-800"],
  ["unassigned", "Sin asignar", "bg-slate-100 text-slate-700"],
] as const;
const actions = [
  ["log", "Registrar horas", ClockPlus],
  ["note", "Agregar anotación", NotebookPen],
  ["complete", "Completar tarea", CircleCheck],
  ["trash", "Mover a la papelera", Trash2],
] as const;
type Selection = { task: DashboardTask; action: "restore" | "state" | typeof actions[number][0] };
const columns = "grid items-center gap-x-3 gap-y-2 px-3 py-2 @3xl:grid-cols-[minmax(0,1fr)_10rem_11rem_10rem] @3xl:px-4";
const date = (day: string, today: string) => new Date(day).toLocaleDateString("es-CL", {
  day: "numeric", month: "short", year: day.slice(0, 4) === today.slice(0, 4) ? undefined : "numeric", timeZone: "UTC",
});

function TaskGroup({ admin, group, today, initial, select }: {
  admin: boolean; group: TaskOverview["groups"][number]; today: string; initial: boolean; select: (selection: Selection) => void;
}) {
  const [open, setOpen] = useState(initial);
  return <div className="overflow-hidden rounded-xl border border-violet-100">
    <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
      className="flex w-full cursor-pointer items-center gap-2 px-3 py-2.5 text-left text-sm text-navy hover:bg-violet-50 aria-expanded:bg-violet-100/80 @sm:gap-3">
      <PersonIdentity name={group.name} size="medium"/>
      <ResultCount count={group.tasks.length}/>
      {group.late > 0 && <span className="shrink-0 rounded-full bg-rose-100 px-2 py-1 text-xs font-semibold text-rose-800">
        {group.late} {group.late === 1 ? "vencida" : "vencidas"}
      </span>}
      <ChevronDown size={18} aria-hidden className={"ml-auto shrink-0 text-primary " + (open ? "rotate-180" : "")}/>
    </button>
    {open && <>
      <div aria-hidden className={columns + " hidden! bg-violet-50/60 text-xs font-semibold text-slate-600 @3xl:grid!"}>
        <span>Tarea y cliente</span><span>Vencimiento</span><span>Estado</span><span className="text-center">Acciones</span>
      </div>
      <ul className="max-h-[min(54dvh,32rem)] divide-y divide-violet-100 overflow-y-auto">
        {group.tasks.map(task => {
          const [label, dot, tone] = priorities[task.priority];
          return <li key={task.id} className={columns + " grid-cols-[minmax(0,1fr)_auto] text-sm hover:bg-slate-50"}>
            <div className="col-span-2 min-w-0 wrap-anywhere @3xl:col-span-1">
              <Link href={task.href} prefetch={false} className="font-semibold text-navy hover:text-primary hover:underline">{task.title}</Link>
              <p className="text-xs text-muted">{task.clientName} · {task.projectName}
                {task.owners.length > 1 && <span className="text-primary"> · Compartida</span>}
              </p>
            </div>
            <time dateTime={task.due} className={"col-span-2 flex items-center gap-2 text-xs font-semibold @3xl:col-span-1 " + tone}>
              <span aria-hidden className={"size-2 shrink-0 rounded-full " + dot}/>{label} · {date(task.due, today)}
            </time>
            <div className="min-w-0">
              <button type="button" className="inline-flex min-h-10 max-w-full cursor-pointer items-center gap-1 rounded-lg hover:brightness-95"
                aria-label={"Cambiar estado · " + task.title + " · " + states[task.status]}
                onClick={() => select({ task, action: "state" })}>
                <StatusBadge label={states[task.status]}/><ChevronDown size={14} className="shrink-0 text-muted" aria-hidden/>
              </button>
            </div>
            <div className="flex flex-wrap justify-end">
              {actions.filter(([action]) => admin || action !== "trash").map(([action, title, Icon]) => <button key={action} type="button" title={title}
                aria-label={title + " · " + task.title} onClick={() => select({ task, action })}
                className={"grid size-10 cursor-pointer place-items-center rounded-xl " +
                  (action === "trash" ? "text-rose-700 hover:bg-rose-50" : action === "complete" ? "text-emerald-700 hover:bg-emerald-50" : "text-slate-700 hover:bg-violet-100 hover:text-primary")}>
                <Icon size={18} aria-hidden/>
              </button>)}
            </div>
          </li>;
        })}
      </ul>
    </>}
  </div>;
}

export function DashboardTasks({ data }: { data: TaskOverview }) {
  const [selection, select] = useState<Selection | null>(null);
  const [trash, setTrash] = useState<DashboardTask[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  async function toggleTrash() {
    setMessage("");
    setFailed(false);
    if (trash) { setTrash(null); return; }
    setLoading(true);
    try {
      const rows = await loadDashboardTrash();
      if (!rows) setFailed(true);
      setTrash(rows);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (!message) return;
    const timeout = window.setTimeout(() => setMessage(""), 5000);
    return () => window.clearTimeout(timeout);
  }, [message]);
  const { counts, admin, today, groups } = data;
  const task = selection?.task;
  return <section className={panel + " @container p-3 sm:p-4"} aria-label="Tareas abiertas de clientes">
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-violet-100 text-primary"><ListChecks aria-hidden/></span>
        <div>
          <h2 className="text-xl font-bold tracking-tight text-navy">{admin ? "Tareas del equipo" : "Mis tareas"}</h2>
          <p className="text-xs text-muted">Tareas abiertas de Clientes · Todos los periodos</p>
        </div>
      </div>
      {admin && <button type="button" aria-pressed={!!trash} disabled={loading} onClick={toggleTrash}
        className="flex min-h-10 cursor-pointer items-center gap-2 rounded-xl border border-border px-3 text-sm font-semibold text-primary hover:bg-violet-50 aria-pressed:bg-violet-100">
        {trash ? <ListChecks size={16}/> : <Trash2 size={16}/>}{loading ? "Cargando…" : trash ? "Volver a abiertas" : "Papelera"}
      </button>}
      <dl className={"grid w-full gap-2 text-center @3xl:w-auto " + (admin ? "grid-cols-2 @sm:grid-cols-4" : "grid-cols-3")}>
        {counters.filter(([key]) => admin || key !== "unassigned").map(([key, title, tone]) =>
          <div key={key} className={"flex flex-col-reverse rounded-xl px-1 py-2 text-xs font-semibold @3xl:min-w-24 " + tone}>
            <dt>{title}</dt><dd className="text-xl font-bold tabular-nums">{counts[key]}</dd>
          </div>)}
      </dl>
    </div>
    {message && <p role="status" className="mb-3 text-sm font-medium text-emerald-800">{message}</p>}
    {failed && <p role="alert" className="mb-3 text-sm text-rose-700">No se pudo cargar la papelera. Vuelve a intentarlo.</p>}
    {admin && trash ? <div className="rounded-xl border border-border">
      <h3 className="flex items-center gap-2 rounded-t-xl bg-violet-50 px-4 py-3 text-sm font-bold">Papelera de tareas <ResultCount count={trash.length}/></h3>
      {!trash.length && <p className="p-4 text-center text-sm text-muted">La papelera está vacía.</p>}
      <ul className="max-h-[min(54dvh,32rem)] divide-y divide-border overflow-y-auto">
        {trash.map(row => <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
          <div className="min-w-0 text-sm wrap-anywhere">
            <p className="font-bold">{row.title}</p>
            <p className="text-xs text-muted">{row.clientName} · {row.projectName} · {states[row.status]} · {duration(row.loggedMinutes)} registradas</p>
            <p className="text-xs text-muted">En papelera desde el {date(row.deletedAt, today)}</p>
          </div>
          <button type="button" aria-label={"Restaurar tarea · " + row.title} onClick={() => select({ task: row, action: "restore" })}
            className="flex min-h-10 cursor-pointer items-center gap-2 rounded-xl px-3 text-sm font-semibold text-primary hover:bg-violet-50">
            <RotateCcw size={16}/>Restaurar
          </button>
        </li>)}
      </ul>
    </div> : <div className="space-y-2">
      {groups.map((group, index) => <TaskGroup admin={admin} key={group.id} group={group} today={today} initial={index === 0}
        select={value => { setMessage(""); select(value); }}/>)}
      {!groups.length && <p className="rounded-xl bg-slate-50 p-4 text-center text-sm text-muted">
        {admin ? "El equipo no tiene tareas abiertas." : "No tienes tareas abiertas asignadas."}
      </p>}
    </div>}
    {selection && task && <PlanDialog
      editor={{ task, kind: selection.action === "complete" ? "state" : selection.action, complete: selection.action === "complete" }}
      context={task.clientName + " · " + task.projectName}
      data={{ today, clientKey: task.clientKey, projects: [], areas: [], people: task.owners }}
      area={task.areaId} project={task.projectId} savePlan={input => saveDashboardTask(task.clientKey, input)}
      onClose={() => select(null)} onSaved={text => {
        if (selection.action === "restore") setTrash(rows => rows?.filter(row => row.id !== task.id) ?? null);
        select(null); setMessage(text);
      }}/>
    }
  </section>;
}
