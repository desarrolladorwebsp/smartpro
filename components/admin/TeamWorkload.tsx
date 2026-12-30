"use client";

import { SummaryCard } from "./SummaryCard";
import { panel, control, title, tableHead, StatusBadge, PersonIdentity } from "./TrackingUI";

import { Fragment, useEffect, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, Clock, Clock3, TriangleAlert, Users } from "lucide-react";
import { availableMinutes, capacity, periodDays, shift, weekday, type LoadRow, type Period, type Workload } from "@/lib/tracking/workload";
import { duration, monthDue, states, type PlanData, type SavePlan, type Task } from "@/lib/tracking/plan";
import { chileanPublicHoliday } from "@/lib/work-activities/chilean-holidays";
import { PlanDialog } from "./WorkPlanDialog";

const week=["Lun","Mar","Mié","Jue","Vie","Sáb","Dom"];
const dateText=(date:string,year=false)=>new Date(date).toLocaleDateString("es-CL",{day:"numeric",month:"short",year:year?"numeric":undefined,timeZone:"UTC"});
const sum=(values:number[])=>values.reduce((a,b)=>a+b,0);
const load=(d:LoadRow["days"][number])=>d.own+d.other;
const color=(n:number,max:number)=>n>max?"text-red-600":n>max*.75?"text-amber-700":"text-green-700";
const cell=(n:number,max:number)=>n>max?"bg-red-100 text-red-800":!max?"bg-slate-100 text-slate-500":n>max*.75?"bg-amber-100 text-amber-900":"bg-green-100 text-green-900";
function Legend({tone,children}:{tone:string;children:string}) {
  return <span className="inline-flex items-center gap-1.5"><span className={"size-3 rounded-full "+tone}/>{children}</span>;
}
type Props={data:PlanData;area:string;project:string;clientKey:string;onArea:(id:string)=>void;savePlan:SavePlan};
export function TeamWorkload({data,area,project,clientKey,onArea,savePlan}:Props) {
  const [period,setPeriod]=useState<Period>("Semana");
  const [date,setDate]=useState(data.today);
  const [expanded,expand]=useState("");
  const [editor,edit]=useState<Task>();
  const [revision,reload]=useState(0);
  const [result,setResult]=useState<{key:string;value?:Workload;error?:string}>();
  const url="/api/clients/"+encodeURIComponent(clientKey)+"/workload?"+new URLSearchParams({date,period,projectId:project,areaId:area});
  const key=url+"#"+revision;
  useEffect(()=>{
    const controller=new AbortController();
    async function refresh() {
      try {
        const res=await fetch(url,{signal:controller.signal,cache:"no-store"});
        const body=await res.json();
        if(!controller.signal.aborted) setResult(res.ok?{key,value:body}:{key,error:body.error});
      } catch {
        if(!controller.signal.aborted) setResult({key,error:"No se pudo cargar la planificación."});
      }
    }
    refresh();
    window.addEventListener("focus",refresh);
    return ()=>{controller.abort();window.removeEventListener("focus",refresh);};
  },[url,key]);
  const current=result?.key===key?result:undefined;
  const dates=periodDays(date,period);
  const rows=current?.value?.rows??[];
  const indices=dates.map((_,i)=>i).filter(i=>period==="Día"||weekday(dates[i])<5||rows.some(r=>load(r.days[i])));
  const max=sum(dates.map(capacity));
  const summary=rows.map(r=>{
    const own=sum(r.days.map(d=>d.own)),other=sum(r.days.map(d=>d.other));
    return {r,own,other,total:own+other,balance:max-own-other};
  });
  const end=dates[indices[indices.length-1]];
  const range=period==="Mes"?new Date(date).toLocaleDateString("es-CL",{month:"long",year:"numeric",timeZone:"UTC"}):
    period==="Día"?dateText(date,true):(dates[0].slice(0,7)===end.slice(0,7)?Number(dates[0].slice(-2)):dateText(dates[0]))+" – "+dateText(end,true);
  function move(step:number) { setDate(period==="Mes"?monthDue(date,step):shift(date,step*dates.length)); }
  const count=(n:number)=>n+" "+(n===1?"persona":"personas");
  const cards=[
    {label:"Equipo",value:count(rows.length),Icon:Users,tone:"bg-blue-50 text-blue-600"},
    {label:area||project?"Selección":"Cliente",value:duration(sum(summary.map(s=>s.own))),Icon:Clock,tone:"bg-purple-50 text-purple-600"},
    {label:"Disponibles",value:duration(sum(rows.map(r=>availableMinutes(dates,r,data.today)))),Icon:Clock3,tone:"bg-emerald-50 text-emerald-600"},
    {label:"Sobrecarga",value:count(summary.filter(s=>s.balance<0).length),Icon:TriangleAlert,tone:"bg-rose-50 text-red-600"},
  ];
  const table="w-full min-w-[740px] text-center text-sm tabular-nums [&_th]:px-2 [&_th]:py-2 [&_td]:px-2 [&_td]:py-1.5 [&_tr]:border-b [&_tr]:border-border [&_tr:last-child]:border-0 [&_th:first-child]:text-left";
  const head=tableHead+" [&_th:first-child]:rounded-l-lg [&_th:last-child]:rounded-r-lg";
  const legend="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-medium sm:text-sm";
  const otherLabel=area||project?"Resto de la carga":"Otros clientes y agenda";
  return <div className="min-w-0 space-y-4">
    <div className="grid gap-2 @5xl:grid-cols-[minmax(0,1fr)_auto]">
      <dl aria-label="Resumen de carga" className="grid grid-cols-2 gap-2 @xl:grid-cols-4">
        {cards.map(({Icon,tone,label,value})=>
          <SummaryCard key={label} icon={Icon} tone={tone} label={label} value={current?.value ? value : "—"} />)}
      </dl>
      <div className="grid items-center gap-2 @lg:grid-cols-[1fr_auto_auto] @5xl:grid-cols-[8.75rem_auto_auto] @7xl:grid-cols-[11rem_auto_auto]">
        <select aria-label="Filtrar por área" className={control+" w-full cursor-pointer truncate px-2"} value={area} onChange={e=>onArea(e.target.value)}>
          <option value="">Todas las áreas</option>{data.areas.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <div className={control+" flex items-center p-1"}>{(["Día","Semana","Mes"] as const).map(p=>
          <button type="button" key={p} aria-pressed={period===p} onClick={()=>setPeriod(p)}
            className="h-full max-h-10 flex-1 cursor-pointer rounded-lg px-2 aria-pressed:bg-violet-100 aria-pressed:text-primary @lg:flex-auto @7xl:px-3">{p}</button>)}</div>
        <div className={control+" flex items-center justify-between px-1"}>
          <button type="button" aria-label="Período anterior" className="cursor-pointer p-2" onClick={()=>move(-1)}><ChevronLeft size={16}/></button>
          <button type="button" className="min-w-28 cursor-pointer" title="Volver a hoy" onClick={()=>setDate(data.today)}>{range}</button>
          <button type="button" aria-label="Período siguiente" className="cursor-pointer p-2" onClick={()=>move(1)}><ChevronRight size={16}/></button>
        </div>
      </div>
    </div>
    {!current?.value?<div role="status" className={panel+" p-5 text-sm"}>{current?.error??"Calculando carga del equipo…"}
      {current?.error && <button className="ml-3 cursor-pointer text-primary" onClick={()=>reload(n=>n+1)}>Reintentar</button>}</div>:<>
    {!rows.length?<p className={panel+" p-6 text-sm"}>No hay integrantes asignados para esta selección.</p>:<>
    <section className={panel+" p-4"}>
      <header className="mb-3 flex flex-wrap items-center justify-between gap-2"><h3 className={title}>Distribución de carga</h3>
        <div className={legend}><Legend tone="bg-violet-600">{area||project?"Selección":"Este cliente"}</Legend><Legend tone="bg-purple-300">{otherLabel}</Legend></div>
      </header>
      <div className="overflow-x-auto"><table className={table} aria-label="Distribución de carga">
        <thead className={head}><tr><th>Responsable</th><th>{area||project?"Selección":"Este cliente"}</th><th>{area||project?"Resto":"Otros y agenda"}</th><th>Capacidad</th><th className="w-[28%] text-left">Ocupación</th><th>Saldo</th><th aria-label="Detalle"/></tr></thead>
        <tbody>{summary.map(({r,own,other,balance,total})=>{
          const scale=Math.max(1,total,max);
          const open=expanded===r.id;
          const toggle=()=>expand(open?"":r.id);
          const tasks=data.tasks.map(t=>({t,n:sum(r.days.map(d=>d.tasks[t.id]??0))})).filter(x=>x.n);
          return <Fragment key={r.id}><tr className="cursor-pointer hover:bg-violet-50" onClick={toggle}>
            <td className="text-left"><button type="button" aria-expanded={open} className="cursor-pointer text-left"><PersonIdentity userId={r.id} name={r.name} size="medium"/></button></td>
            <td>{duration(own)}</td><td>{duration(other)}</td><td>{duration(max)}</td>
            <td><div className="flex items-center gap-2"><div className="relative flex h-3.5 flex-1 overflow-hidden rounded-md bg-slate-200">
              <span className="bg-violet-600" style={{width:100*own/scale+"%"}}/><span className="bg-purple-300" style={{width:100*other/scale+"%"}}/>
              {balance<0 && <span className="absolute inset-y-0 right-0 bg-red-400" style={{width:-100*balance/scale+"%"}}/>}
            </div><strong className={"w-14 text-right "+color(total,max)}>{max?Math.round(100*total/max)+" %":"—"}</strong></div></td>
            <td className={balance<0?"font-bold text-red-600":""}>{balance>0?"+":""}{duration(balance)}</td><td><ChevronDown size={15} className={open?"rotate-180":""}/></td>
          </tr>
          {open && <tr><td colSpan={7} className="bg-violet-50/60 text-left"><div className="space-y-2 p-2">
            <p className="text-xs text-muted">Horas registradas en tareas de la selección · {duration(sum(r.days.map(d=>d.recorded)))} · Calendario de la selección · {duration(sum(r.days.map(d=>d.calendar)))}</p>
            {tasks.map(({t,n})=><div key={t.id} className="flex items-center gap-4">
              <strong className="flex-1">{t.title}</strong><StatusBadge label={states[t.status]}/><span>Vence el {dateText(t.due)}</span><strong>{duration(n)}</strong>
              {data.admin && <button type="button" className="cursor-pointer font-semibold text-primary" onClick={()=>edit(t)}>Editar / reasignar</button>}
            </div>)}
            <p className="text-xs">{otherLabel} · {duration(other)}</p>
          </div></td></tr>}</Fragment>;
        })}</tbody>
      </table></div>
    </section>
    <section className={panel+" p-4"}>
      <header className="mb-3 flex flex-wrap items-center justify-between gap-2"><h3 className={title}>Planificación {period==="Semana"?"semanal":period==="Mes"?"mensual":"diaria"}</h3>
        <div className={legend}><Legend tone="bg-green-300">Disponible</Legend><Legend tone="bg-amber-300">Carga alta</Legend><Legend tone="bg-red-300">Sobrecarga</Legend></div>
      </header>
      <div className="overflow-x-auto"><table className={table+" [&_td]:px-1! [&_td]:py-1!"} aria-label="Planificación por día" style={{minWidth:270+indices.length*88}}>
        <thead className={head}><tr><th className="sticky left-0 w-44 bg-[#f6f4fb]">Responsable</th>
          {indices.map(j=><th key={j} title={chileanPublicHoliday(dates[j])}>{week[weekday(dates[j])]} {Number(dates[j].slice(-2))}</th>)}<th>Total</th></tr></thead>
        <tbody>{summary.map(({r,total})=><tr key={r.id}><td className="sticky left-0 bg-white text-left"><PersonIdentity userId={r.id} name={r.name} size="medium"/></td>
          {indices.map(j=>{
            const day=dates[j],n=load(r.days[j]),limit=capacity(day);
            return <td key={j}><button type="button" title={(chileanPublicHoliday(day)??dateText(day))+" · "+duration(n)+" de "+duration(limit)}
              className={"w-full cursor-pointer rounded-lg px-2 py-1.5 font-bold "+cell(n,limit)}
              onClick={()=>{setDate(day);setPeriod("Día");expand(r.id);}}>
              {n||limit?duration(n):chileanPublicHoliday(day)?"Feriado":"Libre"}</button></td>;
          })}
          <td className={"font-bold "+(total>max?"text-red-600":"")}>{duration(total)}</td></tr>)}</tbody>
      </table></div>
    </section></>}
    <details className="px-1 text-xs leading-5 text-muted"><summary className="cursor-pointer font-medium">Cómo se calcula la carga</summary>
      <p>Capacidad de 8 h por día hábil, excluidos los feriados registrados. El saldo corresponde al período completo. Las horas disponibles suman los saldos positivos de cada persona desde hoy hasta el fin del período. Amarillo indica más del 75 % y rojo más del 100 %.</p>
      <p>Se suman las horas registradas, los bloques de Calendario sin solapamientos y el trabajo pendiente repartido por igual entre responsables y días hábiles desde hoy hasta el vencimiento. Lo vencido se carga al primer día hábil disponible. Se excluyen los pendientes en espera del cliente, completados o cancelados.</p>
      <p>El filtro conserva la ocupación global del equipo seleccionado. El tiempo de agenda y las horas registradas en tareas se contabilizan por separado.</p>
    </details></>}
    {editor && <PlanDialog editor={{kind:"edit",task:editor}} data={data} area={area} project={project} savePlan={savePlan}
      onClose={()=>edit(undefined)} onSaved={()=>{edit(undefined);reload(n=>n+1);}}/>}
  </div>;
}
