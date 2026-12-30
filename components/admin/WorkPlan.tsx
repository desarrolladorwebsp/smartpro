"use client";

import { FilterBar, FilterSelect, PersonIdentity, panel, tableHead, StatusBadge } from "./TrackingUI";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { Publication } from "@/lib/tracking/publications";
import { ArrowUp, ChevronLeft, ChevronRight, ClockPlus, Megaphone, ExternalLink, ListChecks, Pencil, Trash2, RotateCcw } from "lucide-react";
import { duration, isOpen, states, type PlanData, type SavePlan, type Task } from "@/lib/tracking/plan";
import { areaDots } from "./AreaCards";
import styles from "./WorkPlan.module.css";
import { PlanDialog, type Editor } from "./WorkPlanDialog";

const tool = "inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-primary hover:bg-violet-100";
const pageSize = 10;
const fold = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const formatDate = (date: string, today: string) => new Date(date).toLocaleDateString("es-CL", {
  day: "numeric", month: "short", year: date.slice(0, 4) === today.slice(0, 4) ? undefined : "numeric", timeZone: "UTC",
});

type Props = {
  publications: Publication[];
  onPublication: (task: Task) => void;
  data: PlanData; project: string; area: string; savePlan: SavePlan;
  creatingProject: boolean; closeProject: () => void; onProject: (id: string) => void;
};

export function WorkPlan({ publications, onPublication, data, project, area, savePlan, creatingProject, closeProject, onProject }: Props) {
  const [editor, setEditor] = useState<Editor | null>(null);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [owner, setOwner] = useState("");
  const [view, setView] = useState("Pendientes");
  const trash = view === "Papelera";
  const closed = view === "Completadas";
  const [pagination, setPagination] = useState({ project, area, page: 0 });
  const page = pagination.project === project && pagination.area === area ? pagination.page : 0;
  const setPage = (page: number) => setPagination({ project, area, page });
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const projects = new Map(data.projects.map(p => [p.id, p.name]));
  const areas = new Map(data.areas.map(a => [a.id, a.name]));
  const source = trash ? data.trash : data.tasks;
  const owners = new Map(source.flatMap(t => t.owners.map(u => [u.id, u.name] as const)));
  const term = fold(query.trim());
  const filtered = source.filter(t => (!project || project === t.projectId) && (!area || area === t.areaId)
    && (!status || t.status === status) && (!owner || t.owners.some(u => u.id === owner))
    && (!term || fold(t.title + " " + projects.get(t.projectId)).includes(term))
    && (trash || status || (closed ? t.status === "DONE" : isOpen(t.status))));
  if (!trash) filtered.sort((a, b) => (closed ? b.delivered.localeCompare(a.delivered) : a.due.localeCompare(b.due)) || a.title.localeCompare(b.title, "es"));
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(page, pages - 1);
  const start = current * pageSize;
  const dialog: Editor | null = creatingProject ? { kind: "project" } : editor;
  function open(next: Editor) { setNotice(""); setEditor(next); }
  function toggle(name: string) {
    if (trash || name === "Papelera") { setOwner(""); setQuery(""); }
    setView(name); setStatus(""); setPage(0);
  }
  function clear() { setQuery(""); setOwner(""); toggle("Pendientes"); }
  function action(t: Task, kind: "state" | "log" | "edit" | "trash") {
    const label = { trash: "Mover a la papelera", state: "Estado y entrega", log: "Registrar horas", edit: "Editar tarea" }[kind];
    const Icon = { trash: Trash2, state: ListChecks, log: ClockPlus, edit: Pencil }[kind];
    return <button className={tool + (kind === "trash" ? " text-rose-700! hover:bg-rose-50!" : "")} type="button" aria-label={label + " · " + t.title} title={label}
      onClick={() => open({ kind, task: t })}><Icon size={17} /></button>;
  }

  return (
    <section aria-label="Plan de trabajo" className={panel}>
      <FilterBar title="Plan de trabajo" count={filtered.length} className="@[72rem]:flex-nowrap"
        placeholder="Buscar tarea o entregable" query={query} onSearch={value => { setQuery(value); setPage(0); }}
        action={data.admin && !trash ? { label: "Nueva tarea", onClick: () => open(data.projects.length ? { kind: "create" } : { kind: "project" }) } : undefined}>
        <FilterSelect label="Filtrar por estado" className="order-3 flex-1 @5xl:order-none @5xl:max-w-36" value={status} onChange={value => { setStatus(value); if (value && !trash) setView(value === "DONE" ? "Completadas" : "Pendientes"); setPage(0); }}>
          <option value="">Estado</option>
          {Object.entries(states).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </FilterSelect>
        <FilterSelect label="Filtrar por responsable" className="order-3 flex-1 @5xl:order-none @5xl:max-w-40" value={owner} onChange={value => { setOwner(value); setPage(0); }}>
          <option value="">Responsable</option>
          {Array.from(owners, ([id, name]) => <option key={id} value={id}>{name}</option>)}
        </FilterSelect>
        <div className="order-4 flex w-full flex-wrap rounded-xl bg-soft-background p-1 @[72rem]:w-auto @[72rem]:order-none">
          {["Pendientes", "Completadas", ...(data.admin ? ["Papelera"] : [])].map(name => (
            <button type="button" key={name} aria-pressed={view === name && (trash || status !== "CANCELLED")}
              className="h-8 flex-1 cursor-pointer rounded-lg px-2 text-[13px] font-semibold text-muted aria-pressed:bg-white aria-pressed:text-primary aria-pressed:shadow-sm"
              onClick={() => toggle(name)}>{name}</button>
          ))}
        </div>
      </FilterBar>
      {notice && <p role="status" className="px-4 pb-2 text-sm text-emerald-800">{notice}</p>}
      <div className="overflow-x-auto">
        <table className={styles.tasks + " w-full text-left text-sm tabular-nums"}>
          <thead className={tableHead + " border-y border-border "}>
            <tr className="whitespace-nowrap [&>th]:px-2 [&>th]:py-3">
              <th className="pl-4!">Tarea o entregable</th><th>Área</th><th>Responsable</th>
              <th aria-sort={!trash && !closed ? "ascending" : undefined}>Vence {!trash && !closed && <ArrowUp size={13} className="inline" />}</th>
              <th>Estado</th><th>Entrega</th><th className="text-right">Estimadas</th>
              <th className="text-right">Registradas</th><th className="text-right">Pendientes</th>
              <th scope="col" className="text-center">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {filtered.slice(start, start + pageSize).map(t => {
              const remaining = t.estimatedMinutes - t.loggedMinutes;
              const overdue = !trash && isOpen(t.status) && t.due < data.today;
              const linked = publications.filter(post => post.taskId === t.id);
              const next = linked.find(post => post.status !== "PUBLISHED") ?? linked.at(-1);
              return <tr key={t.id} className="hover:bg-violet-50/40 [&>td]:px-2 [&>td]:py-3">
                <td className="col-span-6 min-w-40 max-w-72 @[62rem]:pl-4! [overflow-wrap:anywhere]">
                  {trash ? <strong>{t.title}</strong> : <button type="button" onClick={() => open({ kind: "state", task: t })} className="cursor-pointer text-left text-sm font-bold hover:text-primary">{t.title}</button>}
                  <p className="text-xs text-muted">{projects.get(t.projectId)}</p>
                  {trash && "deletedAt" in t && typeof t.deletedAt === "string" &&
                    <p className="text-xs text-muted">En papelera desde el {new Date(t.deletedAt).toLocaleDateString("es-CL", { timeZone: "America/Santiago" })}</p>}
                  {next && <Link className="mt-1 block text-xs font-semibold text-primary hover:underline"
                    href={"/dashboard/calendario?" + new URLSearchParams({ fecha: next.date, cliente: data.clientKey, publicaciones: "1" })}
                    title="Ver publicaciones del día en el calendario">
                    Ver en calendario · {formatDate(next.date, data.today)} · {next.time} {next.network}
                  </Link>}
                  {!trash && t.status !== "CANCELLED" && <button type="button" aria-label={"Agendar publicación de " + t.title}
                    className="mt-1 inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-primary hover:underline"
                    onClick={() => onPublication(t)}><Megaphone size={14}/> Agendar publicación</button>}
                </td>
                <td className="col-span-3 max-w-36 [overflow-wrap:anywhere]"><span className={"mr-1.5 inline-block size-2 rounded-full " + areaDots[t.areaId]} />{areas.get(t.areaId)}</td>
                <td className="col-span-3 max-w-44 [overflow-wrap:anywhere]">
                  {t.owners.map(u => <PersonIdentity key={u.id} userId={u.id} name={u.name} className="py-0.5"/>)}
                  {!t.owners.length && "Sin asignar"}
                </td>
                <td data-label="Vence" className={"col-span-3 whitespace-nowrap " + (overdue ? "font-bold text-red-600" : "")}>
                  {overdue && <span className="sr-only">Vencida </span>}<time dateTime={t.due}>{formatDate(t.due, data.today)}</time>
                </td>
                <td className="order-first col-span-3"><StatusBadge label={states[t.status]} onClick={trash ? undefined : () => open({ kind: "state", task: t })}/></td>
                <td data-label="Entrega" className="col-span-3 whitespace-nowrap">{t.delivered ? formatDate(t.delivered, data.today) : "—"}
                  {t.deliveryUrl && <a aria-label={"Abrir entrega de " + t.title} href={t.deliveryUrl} target="_blank" rel="noopener noreferrer" className="ml-1 inline-block text-primary"><ExternalLink size={14} /></a>}
                </td>
                <td data-label="Estimadas" className="col-span-2 whitespace-nowrap text-right">{duration(t.estimatedMinutes)}</td>
                <td data-label="Registradas" className="col-span-2 whitespace-nowrap text-right">{duration(t.loggedMinutes)}</td>
                <td data-label="Pendientes" className="col-span-2 whitespace-nowrap text-right font-bold text-primary">
                  {duration(!trash && isOpen(t.status) ? Math.max(0, remaining) : 0)}
                  {remaining < 0 && <p className="text-xs text-red-600">+{duration(-remaining)} extra</p>}
                </td>
                <td className="order-first col-span-3 @[62rem]:pr-3!"><div className="flex flex-wrap justify-end">
                  {trash ? <button type="button" className="flex cursor-pointer items-center gap-1 rounded-lg p-2 text-xs font-bold text-primary hover:bg-violet-100"
                    aria-label={"Restaurar tarea · " + t.title} onClick={() => open({ kind: "restore", task: t })}><RotateCcw size={15}/>Restaurar</button> : <>
                    {isOpen(t.status) && action(t, "log")}{action(t, "state")}{data.admin && action(t, "edit")}{data.admin && action(t, "trash")}
                  </>}
                </div></td>
              </tr>;
            })}
          </tbody>
        </table>
      </div>
      {!filtered.length && <p className="p-8 text-center text-sm text-muted">
        {trash ? "No hay tareas en la papelera para esta selección." : !data.projects.length && data.admin ? "Crea el primer proyecto desde el selector superior." : "No hay tareas para esta selección."}
        {(query || status || owner || closed) && <button className="ml-2 font-semibold text-primary" onClick={() => { setQuery(""); setOwner(""); toggle(trash ? "Papelera" : "Pendientes"); }}>Limpiar filtros</button>}
      </p>}
      {!!filtered.length && <div className="flex items-center justify-between border-t border-border px-4 py-2 text-xs text-muted">
        <span>{start + 1}–{Math.min(start + pageSize, filtered.length)} de {filtered.length} tareas</span>
        <div className="flex items-center gap-2">
          <button type="button" className={tool + " disabled:opacity-30"} aria-label="Página anterior" disabled={!current} onClick={() => setPage(current - 1)}><ChevronLeft size={16} /></button>
          {current + 1} / {pages}
          <button type="button" className={tool + " disabled:opacity-30"} aria-label="Página siguiente" disabled={current + 1 >= pages} onClick={() => setPage(current + 1)}><ChevronRight size={16} /></button>
        </div>
      </div>}
      {dialog && <PlanDialog context={"task" in dialog ? projects.get(dialog.task.projectId) : undefined} editor={dialog} data={data} area={area} project={project} savePlan={savePlan}
        onClose={() => { closeProject(); setEditor(null); }}
        onSaved={(message, id) => {
          closeProject(); setEditor(null); setNotice(message);
          if (dialog.kind === "restore" || id) {
            clear();
            if (dialog.kind === "edit" || dialog.kind === "restore") {
              setView(dialog.task.status === "DONE" ? "Completadas" : "Pendientes");
              if (dialog.task.status === "CANCELLED") setStatus("CANCELLED");
            }
            if (id) onProject(id);
          }
        }} />}
    </section>
  );
}
