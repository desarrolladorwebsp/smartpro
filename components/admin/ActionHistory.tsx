"use client";

import { FilterBar, FilterSelect, PersonIdentity, panel, heading, field, ResultCount, listItem, detailTitle, ChangeValue } from "./TrackingUI";

import { Fragment,useEffect,useState } from "react";
import { useRouter } from "next/navigation";
import { Receipt,Coins,ArrowRight,ArrowUpDown,CalendarDays,ChevronRight,Clock3,ExternalLink,Folder,MessageCircle,Paperclip,ClipboardCheck,Video,Users } from "lucide-react";
import { calendarMinuteInChile,announceCalendarChange,calendarUpdateChannel } from "@/lib/calendar-slots";
import { channels,historyEndpoint,type ActionRow,type HistoryData } from "@/lib/tracking/history";
import { briefEndpoint,briefHref,type BriefLibrary } from "@/lib/tracking/briefings";
import { type PlanData,type SavePlan } from "@/lib/tracking/plan";
import { PlanDialog,type Editor } from "./WorkPlanDialog";
import { BriefingDialog } from "./BriefingDialog";
import { ManualActionDialog } from "./ManualActionDialog";

const link="inline-flex cursor-pointer items-center gap-1.5 font-semibold text-primary hover:underline";
const action="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-primary px-3 py-2 text-sm font-semibold text-primary hover:bg-violet-50";
const icons:Record<string,typeof Video>={Ventas:Receipt,Abonos:Coins,Manual:MessageCircle,Calendario:CalendarDays,Horas:Clock3,Equipo:Users,Briefings:Video,Material:Folder};
const tones:Record<string,string>={Manual:"bg-emerald-50 text-emerald-700",Material:"bg-orange-50 text-orange-600",Horas:"bg-blue-50 text-blue-600",Briefings:"bg-teal-50 text-teal-700"};
const fold=(v:string)=>v.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
const human=(day:string)=>new Date(day).toLocaleDateString("es-CL",{timeZone:"UTC",day:"numeric",month:"long",year:"numeric"});
function stamp(e:ActionRow) {
  if(e.details.time) return e.details.date+"T"+e.details.time;
  return new Date(calendarMinuteInChile(new Date(e.at))).toISOString().slice(0,16);
}
type Props={clientKey:string;project:string;onProject:(id:string)=>void;data:PlanData;savePlan:SavePlan};
export function ActionHistory({clientKey,project,onProject,data,savePlan}:Props) {
  const endpoint=historyEndpoint(clientKey);
  const router=useRouter();
  const [library,setLibrary]=useState<HistoryData>();
  const [revision,reload]=useState(0);
  const [error,report]=useState("");
  const [query,search]=useState("");
  const [area,setArea]=useState("");
  const [type,setType]=useState("");
  const [author,setAuthor]=useState("");
  const [from,setFrom]=useState("");
  const [until,setUntil]=useState("");
  const [oldest,sort]=useState(false);
  const [selected,select]=useState("");
  const [manual,edit]=useState<{item?:ActionRow}|null>(null);
  const [plan,openPlan]=useState<Editor>();
  const [brief,openBrief]=useState<BriefLibrary>();
  const [origin,setOrigin]=useState<ActionRow>();
  const [notice,notify]=useState("");
  useEffect(()=>{
    const controller=new AbortController();
    async function load() {
      try {
        const res=await fetch(endpoint,{cache:"no-store",signal:controller.signal});
        const body=await res.json();
        if(controller.signal.aborted) return;
        if(!res.ok){setLibrary(undefined);report(body.error);return;}
        setLibrary(body);report("");
      } catch { if(!controller.signal.aborted) report("No se pudo consultar el historial."); }
    }
    load();
    const channel=typeof BroadcastChannel==="undefined"?null:new BroadcastChannel(calendarUpdateChannel);
    channel?.addEventListener("message",load);
    window.addEventListener("focus",load);
    return ()=>{controller.abort();channel?.close();window.removeEventListener("focus",load);};
  },[endpoint,revision]);
  useEffect(()=>{
    if(!notice) return;
    const timer=setTimeout(()=>notify(""),4000);
    return ()=>clearTimeout(timer);
  },[notice]);
  function clearFilters() {search("");setArea("");setType("");setAuthor("");setFrom("");setUntil("");}
  function clear() {clearFilters();onProject("");}
  function jump(id:string) {
    clearFilters();
    if (project && library?.actions.find(a=>a.id===id)?.projectId !== project) onProject("");
    select(id);
  }
  function saved(id:string,message:string) {
    openBrief(undefined);openPlan(undefined);edit(null);setOrigin(undefined);
    jump(id);sort(false);reload(v=>v+1);router.refresh();notify(message);
  }
  async function schedule(item:ActionRow) {
    try {
      const res=await fetch(briefEndpoint(clientKey),{cache:"no-store"});
      if(!res.ok) throw new Error();
      const list=await res.json();setOrigin(item);openBrief(list);
    } catch {report("No se pudo abrir el registro de reuniones.");}
  }
  const retry=<p role="alert" className="p-3 text-sm text-red-700">{error} <button className={link} onClick={()=>reload(n=>n+1)}>Reintentar</button></p>;
  if(!library) return error?retry:<p role="status">Cargando historial…</p>;
  const all=library.actions;
  const projects=new Map(data.projects.map(p=>[p.id,p.name]));
  const authors=[...new Set(all.map(e=>e.author))].sort();
  const term=fold(query);
  const filtered=all.filter(e=>(!area||e.areaId===area)&&(!project||e.projectId===project)&&(!author||author===e.author)
    &&(!type||type===e.source||type===e.details.channel))
    .map(e=>({e,when:stamp(e)})).filter(({e,when})=>(!from||when.slice(0,10)>=from)&&(!until||when.slice(0,10)<=until)
      &&(!term||fold([e.title,e.summary,e.author,e.details.body,projects.get(e.projectId??""),JSON.stringify(e.details.changes)].join(" ")).includes(term)))
    .sort((a,b)=>(oldest?1:-1)*(a.when.localeCompare(b.when)||a.e.at.localeCompare(b.e.at)||a.e.id.localeCompare(b.e.id)));
  const active=filtered.find(r=>r.e.id===selected)??filtered[0];
  const item=active?.e;
  const task=data.tasks.find(t=>t.id===item?.taskId);
  const next=all.filter(e=>e.previousId===item?.id||(e.originId===item?.id&&(e.source==="Briefings"||e.source==="Abonos"||e.summary.startsWith("Creó la tarea"))));
  const activeFilters=!!(area||project||author||type||query||from||until);
  const yesterday=new Date(Date.parse(data.today)-86400000).toISOString().slice(0,10);
  function display(field:string,value:string) {
    if(field==="Área") return data.areas.find(a=>a.id===value)?.name??value;
    if(field==="Proyecto") return projects.get(value)??value;
    return value;
  }
  const Icon=icons[item?.source]??ClipboardCheck;
  return <div className="space-y-4">
    <FilterBar standalone placeholder="Buscar en el historial" query={query} onSearch={search}
      action={{ label: "Registrar acción", onClick: () => edit({}) }}>
      <FilterSelect label="Tipo de acción" className="@5xl:max-w-40" value={type} onChange={value => setType(value)}>
        <option value="">Tipo de acción</option>{["General","Proyectos",...(data.admin?["Ventas","Abonos"]:[]),"Tareas","Horas","Material","Briefings","Equipo","Calendario","Manual",...channels].map(t=><option key={t}>{t}</option>)}
      </FilterSelect>
      <FilterSelect label="Área" className="@5xl:max-w-32" value={area} onChange={value => setArea(value)}>
        <option value="">Área</option>{data.areas.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}
      </FilterSelect>
      <FilterSelect label="Autor" className="@5xl:max-w-36" value={author} onChange={value => setAuthor(value)}>
        <option value="">Autor</option>{authors.map(a=><option key={a}>{a}</option>)}
      </FilterSelect>
      <details className="relative min-w-0">
        <summary className={field+" flex cursor-pointer items-center justify-center gap-2 whitespace-nowrap"}><CalendarDays size={16}/>{from||until?"Fechas filtradas":"Todas las fechas"}</summary>
        <div className={panel+" absolute right-0 top-12 z-10 w-64 space-y-3 p-4 text-sm"}>
          <label className="block">Desde<input className={field+" block w-full"} type="date" max={until} value={from} onChange={e=>setFrom(e.target.value)}/></label>
          <label className="block">Hasta<input className={field+" block w-full"} type="date" min={from} value={until} onChange={e=>setUntil(e.target.value)}/></label>
          <div className="flex justify-between"><button className={link} onClick={()=>{setFrom("");setUntil("");}}>Limpiar</button>
            <button className={link} onClick={e=>e.currentTarget.closest("details")?.removeAttribute("open")}>Listo</button></div>
        </div>
      </details>
    </FilterBar>
    {error&&retry}
    {notice&&<p role="status" className="text-sm text-emerald-800">{notice}</p>}
    <div className="grid items-start gap-4 @3xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] @5xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      <section className={panel+" p-4"}>
        <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className={heading}>Historial de acciones <ResultCount count={filtered.length} /></h2>
          <button className="flex cursor-pointer items-center gap-1.5 text-sm font-medium" onClick={()=>{sort(!oldest);select("");}}><ArrowUpDown size={15}/>{oldest?"Más antiguas":"Más recientes"}</button>
        </header>
        {activeFilters&&<button className={link+" mb-2 text-xs"} onClick={clear}>Limpiar filtros</button>}
        {!item&&<p className="py-6 text-sm text-muted">No hay acciones para esta selección.</p>}
        <div key={[project,area,author,type,from,until,query,oldest,revision].join("|")} className="max-h-72 overflow-y-auto @3xl:max-h-[64vh]">
          {filtered.map(({e,when},i)=>{
            const day=when.slice(0,10);
            const Symbol=icons[e.source]??ClipboardCheck;
            return <Fragment key={e.id}>
              {day!==filtered[i-1]?.when.slice(0,10)&&<h3 className="py-2 text-sm font-semibold text-slate-600">{day===data.today?"Hoy, ":day===yesterday?"Ayer, ":""}{human(day)}</h3>}
              <button aria-pressed={e.id===item?.id} className={listItem + " items-center"}
                onClick={()=>select(e.id)}>
                <time className="text-xs font-medium tabular-nums @5xl:text-sm">{when.slice(11,16)}</time>
                <span className={"grid size-9 shrink-0 place-items-center rounded-xl "+(tones[e.source]??"bg-violet-100 text-primary")}><Symbol size={18}/></span>
                <span className="min-w-0 flex-1"><strong className="block truncate text-[15px]">{e.summary}{e.source==="Manual"?" · "+e.title:""}</strong>
                  <span className="block truncate text-[13px] text-muted">{e.author} · {projects.get(e.projectId??"")??"General del cliente"}</span></span>
                <ChevronRight size={16}/></button>
            </Fragment>;
          })}
        </div>
      </section>
      {item&&<article key={item.id} className={panel+" space-y-4 p-4 text-sm wrap-anywhere"}>
        <div className="flex items-center justify-between"><strong className="flex items-center gap-2 text-primary"><Icon size={18}/>{item.details.channel||item.source}</strong>
          <span className="rounded-lg bg-slate-100 px-2 py-1 text-xs font-semibold">{item.source==="Manual"?item.previousId?"Corrección":"Manual":item.id.includes("/")?"Antecedente":"Automático"}</span></div>
        <h3 className={detailTitle}>{item.title}</h3>
        <PersonIdentity userId={item.actorId} name={item.author} size="large"
          subtitle={human(active.when.slice(0,10)) + " · " + active.when.slice(11,16)}/>
        {item.details.body&&!item.details.changes?.some(c=>c.field==="Contenido")&&<p className="whitespace-pre-wrap">{item.details.body}</p>}
        {!!item.details.changes?.length&&<div className="space-y-3 border-t border-border pt-4">{item.details.changes.map(c=>
          <div key={c.field}><strong>{c.field}</strong><div className="mt-1.5 flex flex-wrap items-center gap-2 whitespace-pre-wrap">
            {c.before!=="—"&&<><ChangeValue label="Antes" field={c.field} value={display(c.field,c.before)} /><ArrowRight size={16}/></>}
            <ChangeValue label="Después" field={c.field} value={display(c.field,c.after)} />
          </div></div>)}</div>}
        <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-2 border-t border-border pt-4">
          <dt className="font-semibold">Proyecto</dt><dd>{projects.get(item.projectId??"")??"General del cliente"}</dd>
          {item.areaId&&<><dt className="font-semibold">Área</dt><dd>{data.areas.find(a=>a.id===item.areaId)?.name}</dd></>}
          {item.taskId&&<><dt className="font-semibold">Tarea</dt><dd>{library.tasks.find(t=>t.id===item.taskId)?.title??item.title}</dd></>}
          {task&&<><dt className="font-semibold">Responsables actuales</dt><dd>{task.owners.map(o=>o.name).join(", ")}</dd></>}
        </dl>
        <div className="flex flex-col items-start gap-3">
          {item.details.url&&<a className={link} href={item.details.url} target="_blank" rel="noreferrer">Ver respaldo <ExternalLink size={14}/></a>}
          {item.files.map(f=><a className={link} key={f.id} href={endpoint+"?file="+encodeURIComponent(f.id)}><Paperclip size={15}/>{f.name}</a>)}
          {item.details.link&&<a className={link} href={item.details.link} target="_blank" rel="noreferrer">{item.source==="Material"?"Abrir material":item.details.link.startsWith("/dashboard/ventas/")?"Ver venta":"Ver entrega"} <ExternalLink size={14}/></a>}
          {item.details.briefId&&<a className={link} href={briefHref(clientKey,item.details.briefId)}>Ver en Briefings <ExternalLink size={14}/></a>}
          {item.details.eventId&&<a className={link} href={"/dashboard/calendario?fecha="+item.details.date+"&evento="+encodeURIComponent(item.details.eventId)}>Ver en Calendario <ExternalLink size={14}/></a>}
          {item.previousId&&<button className={link} onClick={()=>jump(item.previousId!)}>Ver versión anterior</button>}
          {item.originId&&all.some(e=>e.id===item.originId)&&<button className={link} onClick={()=>jump(item.originId!)}>Ver acción de origen</button>}
          {next.map(n=><button key={n.id} className={link} onClick={()=>jump(n.id)}>{n.previousId?(n.source==="General"?"Ver versión siguiente":"Ver corrección"):n.source==="Abonos"?"Ver abono":"Ver seguimiento"} · {n.title}</button>)}
        </div>
        <div className="flex flex-wrap gap-2">
          {task&&<button className={action+" flex-1"} onClick={()=>openPlan({kind:"state",task})}>Ver tarea <ExternalLink size={14}/></button>}
          {item.editable&&<button className={action} onClick={()=>edit({item})}>Corregir</button>}
          {item.source==="Manual"&&!next.some(n=>n.previousId)&&<>
            {data.admin&&<button className={action} onClick={()=>{setOrigin(item);openPlan({kind:"create"});}}>Crear tarea</button>}
            <button className={action} onClick={()=>schedule(item)}>Programar reunión</button>
          </>}
        </div>
      </article>}
    </div>
    {manual&&<ManualActionDialog data={data} area={area} project={project} library={library} endpoint={endpoint} item={manual.item}
      close={()=>edit(null)} saved={id=>saved(id,"Acción guardada en el historial.")}/>}
    {plan&&<PlanDialog data={data} editor={plan} originId={origin?.id} area={origin?.areaId??area} project={origin?.projectId??project} savePlan={savePlan}
      onClose={()=>{openPlan(undefined);setOrigin(undefined);}} onSaved={message=>saved("",message)}/>}
    {brief&&origin&&<BriefingDialog data={data} originId={origin.id} area={origin.areaId??""} project={origin.projectId??""} library={brief} endpoint={briefEndpoint(clientKey)}
      close={()=>{openBrief(undefined);setOrigin(undefined);}} saved={()=>{announceCalendarChange();saved("","Reunión guardada en Briefings y Calendario.");}}/>}
  </div>;
}
