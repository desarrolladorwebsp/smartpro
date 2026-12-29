"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, ExternalLink, Megaphone, Pencil, Plus } from "lucide-react";
import type { IconType } from "react-icons";
import { FaFacebook, FaInstagram, FaLinkedin, FaPinterest, FaThreads, FaTiktok, FaXTwitter, FaYoutube } from "react-icons/fa6";
import { announceCalendarChange, calendarMinuteInChile, calendarUpdateChannel } from "@/lib/calendar-slots";
import { moveActivityCalendar } from "@/lib/work-activities/calendar";
import { networks, statuses, timing, type Publication } from "@/lib/tracking/publications";
import type { Task } from "@/lib/tracking/plan";
import { PublicationDialog, PublicationEditor, field, secondary, primary, type Draft, type Choice } from "./PublicationEditor";

const colors = { PENDING: "bg-amber-100 text-amber-900", CREATED: "bg-blue-100 text-blue-900", PUBLISHED: "bg-emerald-100 text-emerald-900" };
const networkIcons = new Map<string, IconType>(Object.entries({
  Instagram: FaInstagram, Facebook: FaFacebook, TikTok: FaTiktok, LinkedIn: FaLinkedin,
  YouTube: FaYoutube, X: FaXTwitter, Pinterest: FaPinterest, Threads: FaThreads,
} satisfies Record<typeof networks[number], IconType>));
const labelDate = (date: string, month = false) => new Date(date).toLocaleDateString("es-CL", {
  timeZone: "UTC", ...(month ? { month: "long", year: "numeric" } : { day: "numeric", month: "short", weekday: "short" }),
});
const emptyFilters = { network: "", status: "", project: "", owner: "", client: "" };
type Filters = typeof emptyFilters;
type Scope = {
  network?: string;
  initialDay?: string; client?: string; project?: string; clients?: Choice[]; owners?: string[];
  date: string; from: string; to: string; onDate: (date: string, clientKey: string, ownerId: string) => void;
};

function useRows(query: string) {
  const [response, setResponse] = useState<{query:string; rows: Publication[]; now:number}>();
  const [error,setError] = useState("");
  const [revision, refresh] = useState(0);
  useEffect(() => {
    let controller: AbortController | undefined;
    async function fetchRows() {
      controller?.abort();
      const request = controller = new AbortController();
      try {
        const res = await fetch("/api/publicaciones?" + query, {signal: request.signal,cache:"no-store"});
        if (!res.ok) throw new Error();
        const rows: Publication[] = await res.json();
        if (!request.signal.aborted) {
          setResponse({query, rows, now: calendarMinuteInChile()});
          setError("");
        }
      } catch {
        if (!request.signal.aborted) setError("No se pudieron cargar las publicaciones.");
      }
    }
    void fetchRows();
    const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(calendarUpdateChannel) : null;
    channel?.addEventListener("message", fetchRows);
    const poll = setInterval(() => { if (!document.hidden) void fetchRows(); }, 30000);
    window.addEventListener("focus", fetchRows);
    return () => { controller?.abort(); channel?.close(); clearInterval(poll); window.removeEventListener("focus", fetchRows); };
  }, [query,revision]);
  return { rows: response?.query === query ? response.rows : [], now: response?.now ?? 0,
    loading: response?.query !== query && !error, error, refresh: () => refresh(n => n+1) };
}

export type CalendarPublications = Pick<ReturnType<typeof usePublications>, "byDay" | "marker">;

export function usePublications(scope: Scope) {
  const {client="",project="",clients,owners,from,to,date,onDate} = scope;
  const data = useRows(new URLSearchParams({from,to,client}).toString());
  const names = new Map(clients?.map(c => [c.id,c.name]));
  const rows = data.rows.filter(r => (!scope.network || scope.network === r.network) && (!project || r.projectId === project) &&
    (!clients || names.has(r.clientKey)) && (!owners?.length || owners.includes(r.ownerId)));
  const byDay = new Map<string, Publication[]>();
  for (const row of rows) {
    if (!byDay.has(row.date)) byDay.set(row.date, []);
    byDay.get(row.date)!.push(row);
  }
  const [draft,setDraft] = useState<Draft>();
  const [opened,setOpened] = useState<string | undefined>(scope.initialDay);
  const [openedTime,setOpenedTime] = useState("");
  const [busy,setBusy] = useState(false);
  const [notice,setNotice] = useState("");
  const [error,setError] = useState("");
  const lock = useRef(false);
  const open = (day = "", time = "") => { setOpened(day); setOpenedTime(time); setNotice(""); setError(""); };
  function create({ task, date: slotDate, time, executive }: Partial<Pick<Draft, "task" | "date" | "time" | "executive">> = {}) {
    setError(""); setNotice("");
    setDraft({ client, task, project: task?.projectId || project, date: task?.due || slotDate || opened || date, time, executive });
  }
  async function save(body: object) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true); setError(""); setNotice("");
    try {
      const res = await fetch("/api/publicaciones", { method:"POST", headers:{"Content-Type":"application/json","X-SmartPro":"publicaciones"}, body:JSON.stringify(body) });
      const result = await res.json();
      if (!res.ok) { setError(result.error); return; }
      if (draft) {
        onDate(result.date, result.clientKey, result.ownerId);
        if (clients) open(result.date);
      }
      setNotice(result.count > 1 ? result.count + " publicaciones guardadas." : "Calendario actualizado.");
      setDraft(undefined); announceCalendarChange(); window.dispatchEvent(new Event("smartpro-posts"));
    } catch { setError("No se pudo confirmar el cambio. Revisa la conexión."); }
    finally { lock.current = false; setBusy(false); data.refresh(); }
  }
  const viewRows = opened && clients ? rows.filter(r => r.date === opened && (!openedTime || r.time === openedTime)) : rows;
  const list = <PublicationList key={client + project + from + opened + openedTime} rows={viewRows} now={data.now} clients={clients} network={scope.network}
    busy={busy} loading={data.loading} error={data.error || (draft ? "" : error)} notice={notice} onSave={save}
    edit={row => { setError(""); setDraft({ row, project:row.projectId, client:row.clientKey, date:row.date }); }} />;
  const modal = draft ? <PublicationEditor draft={draft} clients={clients} save={save} busy={busy} error={error}
    close={() => { if (!busy) { setDraft(undefined); setError(""); } }}/> : null;
  function marker(day:string, slot?: Publication[]) {
    const group = slot ?? byDay.get(day);
    if (!group?.length) return null;
    const next = group.find(r => r.status!=="PUBLISHED") ?? group[0];
    const NetworkIcon = networkIcons.get(next.network) ?? Megaphone;
    const summary = group.map(r => [r.time+" "+r.network, names.get(r.clientKey), r.title, statuses[r.status]].filter(Boolean).join(" · ")).join("\n");
    const late = timing(next,data.now)==="Atrasada";
    const count = group.length === 1 ? "1 publicación" : group.length+" publicaciones";
    return <button type="button" title={summary} aria-label={count+" del "+day+". "+summary}
      className={"flex h-6 w-full min-w-0 cursor-pointer items-center gap-1 overflow-hidden rounded-lg px-1.5 text-xs font-semibold hover:underline @max-[132px]/post:h-8 @max-[132px]/post:flex-wrap @max-[132px]/post:gap-y-0 " +
        (late ? "bg-rose-100 text-rose-900" : colors[next.status])} onClick={() => open(day, slot ? next.time : "")}>
      <NetworkIcon size={15} aria-hidden="true" className="shrink-0"/>
      <span className="shrink-0 tabular-nums">{next.time}</span>
      <span className="truncate @max-[132px]/post:order-last @max-[132px]/post:w-full @max-[132px]/post:text-left">{names.get(next.clientKey)}</span>
      {group.length>1 && <span className="ml-auto shrink-0">+{group.length-1}</span>}
    </button>;
  }
  const drawer = opened!==undefined && clients && <PublicationDialog side title={opened ? ["Publicaciones",labelDate(opened),openedTime].filter(Boolean).join(" · ") : "Publicaciones del periodo"} close={() => setOpened(undefined)}>
    <div className="space-y-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {openedTime ? <button type="button" className={secondary} onClick={() => open(opened)}>Ver día</button> :
          opened ? <button type="button" className={secondary} onClick={() => open()}>Ver periodo</button> :
          <span className="text-sm text-muted">{labelDate(from)} – {labelDate(new Date(Date.parse(to)-86400000).toISOString().slice(0,10))}</span>}
        <button type="button" className={primary} onClick={() => create()}><Plus size={16}/>Nueva publicación</button>
      </div>{list}
    </div>
  </PublicationDialog>;
  const legend = <ul aria-label="Colores de publicaciones" className="hidden shrink-0 flex-wrap gap-2 border-t border-border px-4 py-2 text-xs font-semibold lg:flex">
    {Object.entries(statuses).map(([key, label]) => <li key={key} className={"rounded-md px-2 py-1 " + colors[key as Publication["status"]]}>{label}</li>)}
    <li className="rounded-md bg-rose-100 px-2 py-1 text-rose-900">Atrasada</li>
  </ul>;
  return { rows, byDay, create, open, list, marker, modal, drawer, legend, notice, error:data.error };
}

function PublicationList({ rows, clients, network, now, loading, edit, onSave, busy, error, notice }: {
  network?: string;
  rows: Publication[]; clients?: Choice[]; now:number; loading:boolean; edit:(r:Publication)=>void;
  onSave:(body:object)=>void; busy:boolean; error:string; notice:string;
}) {
  const [filters,setFilters] = useState(emptyFilters);
  const visible = rows.filter(r => (!filters.status || filters.status===r.status) && (!filters.network || filters.network===r.network)
    && (!filters.project || filters.project===r.projectId) && (!filters.owner || filters.owner===r.ownerId)
    && (!filters.client || filters.client===r.clientKey));
  const published = visible.filter(r => r.status==="PUBLISHED").length;
  function select(key:keyof Filters,label:string,options:Map<string,string>) {
    return <select aria-label={"Filtrar publicaciones por "+label} className={field} value={filters[key]}
      onChange={e => setFilters({...filters,[key]:e.target.value})}><option value="">{label}</option>
      {Array.from(options, ([id,text]) => <option key={id} value={id}>{text}</option>)}</select>;
  }
  const names = new Map(clients?.map(c => [c.id,c.name]));
  return <div className="min-w-0 space-y-3">
    <div className="grid grid-cols-2 gap-2 @3xl:grid-cols-4">
      {clients && select("client","Cliente",new Map(rows.map(r => [r.clientKey,names.get(r.clientKey) ?? "Cliente"])))}
      {clients && select("project","Campaña",new Map(rows.map(r => [r.projectId,r.campaign])))}
      {network ? <span className="self-center text-sm font-semibold">{network}</span> : select("network","Red",new Map(networks.map(n => [n,n])))}
      {select("status","Estado",new Map(Object.entries(statuses)))}
      {select("owner","Responsable",new Map(rows.map(r => [r.ownerId,r.ownerName])))}
      {Object.values(filters).some(Boolean) && <button type="button" className="text-sm font-semibold text-primary" onClick={() => setFilters(emptyFilters)}>Limpiar filtros</button>}
    </div>
    {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
    {notice && <p role="status" className="text-sm font-semibold text-emerald-800">{notice}</p>}
    {loading ? <p>Cargando publicaciones…</p> : !visible.length ? <p className="rounded-xl bg-slate-50 p-5 text-center text-sm text-muted">Sin publicaciones para esta selección.</p> :
      <><div className="flex items-center gap-3 text-xs font-semibold text-muted">
        <span>{published} de {visible.length} publicadas</span>
        <progress className="h-2 min-w-0 flex-1 accent-emerald-600" value={published} max={visible.length} aria-label="Avance de publicaciones"/>
      </div>
      {visible.map((row,i) => {
        const warning = timing(row,now);
        return <div key={row.id}>
          {visible[i-1]?.date!==row.date && <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-primary">{labelDate(row.date)}</h3>}
          <article className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-white p-3 text-sm">
            <div className="min-w-0 flex-1 basis-52 [overflow-wrap:anywhere]">
              <p className="font-bold"><time className="mr-2 tabular-nums text-primary">{row.time}</time>{row.network} · {row.format}</p>
              <p className="font-semibold">{row.title}</p>
              <p className="text-xs text-muted">{[names.get(row.clientKey),row.campaign,row.ownerName].filter(Boolean).join(" · ")}</p>
              {row.taskTitle && <p className="text-xs text-muted">Tarea · {row.taskTitle}</p>}
              {warning && <p className="mt-1 text-xs font-bold text-rose-700">{warning}</p>}
              <div className="mt-1 flex flex-wrap gap-3 text-xs font-semibold text-primary">
                {row.materialUrl && <a href={row.materialUrl} target="_blank" rel="noopener noreferrer">Material <ExternalLink size={12} className="inline"/></a>}
                {row.publicUrl && <a href={row.publicUrl} target="_blank" rel="noopener noreferrer">Ver publicación <ExternalLink size={12} className="inline"/></a>}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <select aria-label={"Estado de "+row.title+" en "+row.network} className={"min-h-9 cursor-pointer rounded-xl px-2 text-xs font-bold "+colors[row.status]}
                disabled={busy} value={row.status} onChange={e => onSave({kind:"status",id:row.id,version:row.version,status:e.target.value})}>
                {Object.entries(statuses).map(([id,label]) => <option key={id} value={id}>{label}</option>)}
              </select>
              <button type="button" className={secondary} disabled={busy} onClick={() => edit(row)} aria-label={"Editar "+row.title+" en "+row.network}><Pencil size={15}/></button>
            </div>
          </article>
        </div>;
      })}</>}
  </div>;
}

export function ClientPublications({client,project,today,compact, children}:{
  client:string; project:string; today:string; compact:boolean; children?:(create:(task:Task)=>void, rows:Publication[])=>React.ReactNode;
}) {
  const [date,setDate] = useState(today);
  const to = moveActivityCalendar(date,"Mes",1);
  const first = date.slice(0,8)+"01";
  const posts = usePublications({client,project,date,from:first,to,onDate:setDate});
  const [expanded,setExpanded] = useState(false);
  return <>
    {children?.(task => posts.create({ task }), posts.rows)}
    <section className="space-y-4 rounded-2xl border border-border bg-white p-4 shadow-sm">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-bold"><Megaphone className="text-primary" size={18}/>Publicaciones <span className="text-sm text-muted">{posts.rows.length}</span></h2>
        <div className="flex items-center gap-2">
          <button type="button" aria-label="Mes anterior de publicaciones" className={secondary} onClick={() => setDate(moveActivityCalendar(date,"Mes",-1))}><ChevronLeft size={16}/></button>
          <span className="text-sm font-semibold capitalize">{labelDate(date,true)}</span>
          <button type="button" aria-label="Mes siguiente de publicaciones" className={secondary} onClick={() => setDate(moveActivityCalendar(date,"Mes",1))}><ChevronRight size={16}/></button>
        </div>
        <div className="flex flex-wrap gap-2">
          {compact && <button type="button" className={secondary} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? "Ocultar" : "Ver publicaciones"}</button>}
          <button type="button" className={primary} onClick={() => posts.create()}><Plus size={16}/>Nueva publicación</button>
        </div>
      </header>
      {compact && !expanded ? <p role="status" className="text-sm text-muted">{posts.error || posts.notice || "Agenda una publicación desde una tarea o crea una para el proyecto."}</p> : posts.list}
    </section>
    {posts.modal}
  </>;
}
