"use client";

import { FilterBar, FilterSelect, PersonIdentity, panel, tableHead, listItem, detailTitle, StatusBadge } from "./TrackingUI";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CalendarDays, CheckCircle2, Clock, ExternalLink, MessageCircle, Paperclip, Pencil, Phone, Plus, Users, Video } from "lucide-react";
import { announceCalendarChange, calendarUpdateChannel } from "@/lib/calendar-slots";
import { briefEndpoint, meetingStates, modalities, type Brief, type BriefLibrary } from "@/lib/tracking/briefings";
import { states, type PlanData } from "@/lib/tracking/plan";
import { AreaCards } from "./AreaCards";
import { BriefingDialog } from "./BriefingDialog";

type Props = {
  clientKey: string; data: PlanData; area: string; project: string;
  onArea: (value: string) => void; onProject: (value: string) => void;
};
const icons = { Zoom: Video, "Google Meet": Video, Presencial: Users, Llamada: Phone, WhatsApp: MessageCircle };
const link = "inline-flex cursor-pointer items-center gap-1.5 text-sm font-semibold text-primary hover:underline";
const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
function day(date: string, year = false) {
  return new Date(date).toLocaleDateString("es-CL", { day: "numeric", month: "short", year: year ? "numeric" : undefined, timeZone: "UTC" });
}
type Editor = { item?: Brief; task?: string; zoom?: string };

export function Briefings({ clientKey, data, project, area, onArea, onProject }: Props) {
  const endpoint = briefEndpoint(clientKey);
  const router = useRouter();
  const params = useSearchParams();
  const [library, setLibrary] = useState<BriefLibrary>();
  const [error, setError] = useState("");
  const [revision, reload] = useState(0);
  const selected = params.get("briefing");
  function select(id: string) {
    const url = new URL(window.location.href);
    url.searchParams.set("briefing", id);
    window.history.replaceState(null, "", url);
  }
  const [editor, edit] = useState<Editor | null>(null);
  const [query, search] = useState("");
  const [status, setStatus] = useState("");
  const [mode, setMode] = useState("");
  const [notice, notify] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const result = await fetch(endpoint, { signal: controller.signal, cache: "no-store" });
        const body = await result.json();
        if (!result.ok) return setError(body.error);
        setLibrary(body);
        setError("");
      } catch {
        if (!controller.signal.aborted) setError("No se pudieron consultar las reuniones.");
      }
    }
    load();
    const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(calendarUpdateChannel);
    channel?.addEventListener("message", load);
    window.addEventListener("focus", load);
    return () => { controller.abort(); channel?.close(); window.removeEventListener("focus", load); };
  }, [endpoint, revision]);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => notify(""), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  if (error) return <p role="alert" className="rounded-2xl bg-white p-5 text-sm">{error} <button className={link} onClick={() => reload(n => n + 1)}>Reintentar</button></p>;
  if (!library) return <p role="status" className="rounded-2xl bg-white p-5 text-sm">Cargando reuniones…</p>;
  const projects = new Map(data.projects.map(p => [p.id,p.name]));
  const areas = new Map(data.areas.map(a => [a.id,a.name]));
  const scoped = library.briefs.filter(b => !project || b.projectId === project);
  const cards = [{ id: "", name: "Todas las áreas" }, ...data.areas].map(a => ({
    ...a, count: a.id ? scoped.filter(b => b.areaId === a.id).length : scoped.length,
  }));
  const term = fold(query);
  const filtered = scoped.filter(b => (!area || b.areaId === area) && (!mode || b.modality === mode) && (!status || status === b.status)
    && (!term || fold([b.title, b.minutes.summary, b.minutes.objective, b.minutes.agreements, projects.get(b.projectId),
      ...b.minutes.commitments.map(c => c.action)].join(" ")).includes(term)));
  const active = filtered.find(b => b.id === selected) ?? filtered[0];
  function clear() { search(""); setStatus(""); setMode(""); }

  return <>
    <AreaCards cards={cards} meetings area={area} onSelect={onArea} />
    <section aria-label="Briefings" className={panel + " overflow-hidden"}>
      <FilterBar title="Briefings" count={filtered.length} className="border-b border-border @5xl:flex-nowrap"
        placeholder="Buscar reunión o acuerdo" query={query} onSearch={search}
        action={{ label: "Registrar reunión", onClick: () => edit({}) }}>
        <FilterSelect label="Filtrar por modalidad" className="order-3 flex-1 @5xl:order-none @5xl:max-w-36" value={mode} onChange={value => setMode(value)}>
          <option value="">Modalidad</option>{modalities.map(m => <option key={m}>{m}</option>)}
        </FilterSelect>
        <FilterSelect label="Filtrar por estado" className="order-3 flex-1 @5xl:order-none @5xl:max-w-44" value={status} onChange={value => setStatus(value)}>
          <option value="">Estado</option>{Object.entries(meetingStates).map(([k,v]) => <option value={k} key={k}>{v}</option>)}
        </FilterSelect>
      </FilterBar>
      {notice && <p role="status" className="px-4 pt-2 text-sm text-emerald-800">{notice}</p>}
      {!active ? <div className="p-8 text-center text-sm text-muted">
        No hay reuniones para esta selección.
        {(query || mode || status || project || area) && <button type="button" className={link + " ml-2"} onClick={() => { clear(); onArea(""); onProject(""); }}>Limpiar filtros</button>}
        {!!library.zoom.length && <p className="mt-3"><button type="button" className={link} onClick={() => edit({ zoom: library.zoom[0].id })}>Vincular reunión del calendario</button></p>}
      </div> : <div className="grid @3xl:grid-cols-[minmax(245px,32%)_minmax(0,1fr)]">
        <div className="max-h-56 divide-y divide-border overflow-y-auto border-b border-border p-2 @3xl:max-h-[68vh] @3xl:border-r @3xl:border-b-0" aria-label="Historial de reuniones">
          {filtered.map(b => {
            const Icon = icons[b.modality];
            return <button key={b.id} type="button" aria-pressed={active.id === b.id} onClick={() => select(b.id)}
              className={listItem}>
              <span className={"grid size-9 shrink-0 place-items-center rounded-xl " + (b.modality === "Presencial" ? "bg-blue-50 text-blue-600" : b.modality === "Llamada" ? "bg-orange-50 text-orange-600" : b.modality === "Zoom" ? "bg-violet-100 text-primary" : "bg-teal-50 text-teal-700")}><Icon size={19} /></span>
              <span className="min-w-0 space-y-1 text-[13px] text-muted wrap-anywhere">
                <span className="block">{day(b.date, b.date.slice(0,4) !== data.today.slice(0,4))} · {b.time}</span>
                <strong className="block text-[15px] leading-5 text-foreground">{b.title}</strong>
                <span className="block">{projects.get(b.projectId) || "General del cliente"} · {areas.get(b.areaId)}</span>
              </span>
            </button>;
          })}
        </div>
        <BriefDetail item={active} data={data} library={library} endpoint={endpoint} edit={edit} />
      </div>}
    </section>
    {editor && <BriefingDialog data={data} library={library} project={project} area={area} endpoint={endpoint}
      item={editor.item} convert={editor.task} zoomId={editor.zoom} close={() => edit(null)}
      saved={b => {
        edit(null); clear(); select(b.id);
        if (area && area !== b.areaId) onArea("");
        if (project && project !== b.projectId) onProject("");
        setLibrary(undefined); reload(n => n + 1);
        announceCalendarChange(); router.refresh();
        notify("Reunión guardada en Briefings y Calendario.");
      }} />}
  </>;
}

function BriefDetail({ item: b, data, library, endpoint, edit }: {
  item: Brief; data: PlanData; library: BriefLibrary; endpoint: string; edit: (e: Editor) => void;
}) {
  const people = [...library.staff.filter(p => b.staffIds.includes(p.id)), ...library.contacts.filter(p => b.minutes.contacts.includes(p.id))].map(p => p.name)
    .concat(b.minutes.guests.split(/[,\n]/).map(g => g.trim()).filter(Boolean));
  const tasks = data.tasks.filter(t => b.taskIds.includes(t.id));
  const materials = library.materials.filter(m => b.materialIds.includes(m.id));
  const m = b.minutes;
  const Icon = icons[b.modality];
  return <article className="min-w-0 space-y-4 p-4 text-sm wrap-anywhere">
    <div className="flex flex-wrap items-center gap-2">
      <h3 className={detailTitle}>{b.title}</h3>
      <StatusBadge label={meetingStates[b.status]}/>
      {b.editable && <button className={link + " ml-auto"} type="button" onClick={() => edit({ item: b })}><Pencil size={15} /> Editar</button>}
    </div>
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px] text-muted">
      <a className="flex items-center gap-1.5 text-primary hover:underline" title="Ver en Calendario"
        href={"/dashboard/calendario?fecha=" + b.date + "&evento=" + encodeURIComponent(b.meetingId || b.id)}><CalendarDays size={16} />{day(b.date,true)} · {b.time}<ExternalLink size={13} /><span className="sr-only">Ver en Calendario</span></a>
      <span className="flex items-center gap-1.5"><Clock size={16} />{b.duration} min</span>
      <span className="flex items-center gap-1.5"><Icon size={16} />{b.modality}</span>
    </div>
    {!!people.length && <div className="flex flex-wrap items-center gap-3 text-[13px]">
      <strong>Participantes</strong>{people.map((name,i) => <PersonIdentity key={i} name={name}/>)}
    </div>}
    <div className="space-y-4 border-t border-border pt-4">
      {([["Objetivo", m.objective], ["Resumen", m.summary], ["Acuerdos", m.agreements], ["Requerimientos", m.requirements], ["Materiales pendientes", m.pending]]).map(([name, value]) => value && <div key={name}>
        <h4 className="mb-1.5 text-base font-bold">{name}</h4>
        {name === "Acuerdos" ? value.split("\n").filter(Boolean).map((a,i) => <p key={i} className="mb-1 flex gap-2"><CheckCircle2 size={16} className="mt-0.5 shrink-0 text-primary" />{a}</p>)
          : <p className="whitespace-pre-wrap text-slate-700">{value}</p>}
      </div>)}
      <div>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-base font-bold">Compromisos</h4>
          {b.editable && data.admin && <button type="button" className={link} onClick={() => edit({ item: b, task: "" })}><Plus size={16} />Crear tarea</button>}
        </div>
        {m.commitments.length ? <div className="overflow-hidden rounded-xl border border-border text-sm">
          <div className={tableHead + " hidden grid-cols-[2fr_1.2fr_1fr_1fr] gap-2 px-3 py-2 @3xl:grid"}><span>Acción</span><span>Responsable</span><span>Fecha límite</span><span>Estado</span></div>
          {m.commitments.map(c => <div key={c.id} className="grid grid-cols-2 items-center gap-2 border-t border-border px-3 py-2 @3xl:grid-cols-[2fr_1.2fr_1fr_1fr]">
            <span>{c.action}{!c.done && !c.taskId && data.admin && b.editable && <button type="button" className={link + " block! text-xs!"} onClick={() => edit({ item: b, task: c.id })}>Convertir en tarea</button>}</span>
            <span>{c.owner}</span><span>{day(c.due)}</span><StatusBadge label={c.done ? "Cumplido" : "Pendiente"}/>
          </div>)}
        </div> : <p className="text-muted">Sin compromisos registrados.</p>}
      </div>
      {!!tasks.length && <div><h4 className="font-bold">Tareas relacionadas</h4>{tasks.map(t => <p key={t.id} className="mt-1">{t.title} · <StatusBadge label={states[t.status]}/> · {day(t.due)}</p>)}</div>}
      <div className="flex flex-wrap gap-3 border-t border-border pt-3">
        {b.files.map(f => <a key={f.id} href={endpoint + "?file=" + encodeURIComponent(f.id)} target="_blank" rel="noopener noreferrer" className={link}><Paperclip size={16} />{f.name}</a>)}
        {materials.map(f => <a key={f.id} href={f.url} target="_blank" rel="noopener noreferrer" className={link}><Paperclip size={16} />{f.name}</a>)}
        {m.recording && <a className={link} href={m.recording} target="_blank" rel="noopener noreferrer"><ExternalLink size={16} /> Grabación</a>}
        <span className="ml-auto text-xs text-muted">Registró {b.author}</span>
      </div>
    </div>
  </article>;
}
