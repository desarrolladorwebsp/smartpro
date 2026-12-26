"use client";

import { useEffect,useRef,useState,type FormEvent } from "react";
import { X } from "lucide-react";
import { channels,type ActionRow,type HistoryData } from "@/lib/tracking/history";
import { CLIENT_ATTACHMENT_FORMATS, CLIENT_ATTACHMENT_MAX_BYTES } from "@/lib/clients/attachments";
import type { PlanData } from "@/lib/tracking/plan";

const input="block mt-1 h-10 w-full min-w-0 rounded-xl border border-border px-3 text-sm font-normal disabled:bg-slate-100";
type Props={data:PlanData;library:HistoryData;project:string;area:string;item?:ActionRow;endpoint:string;close:()=>void;saved:(id:string)=>void};
export function ManualActionDialog({data,library,project,area,item,endpoint,close,saved}:Props) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [id]=useState(()=>crypto.randomUUID());
  const [projectId,pick]=useState(item?item.projectId??"":project);
  const [taskId,choose]=useState(item?.taskId??"");
  const [areaId,setArea]=useState(item?item.areaId??"":area);
  const [error,report]=useState("");
  const [busy,wait]=useState(false);
  const task=library.tasks.find(t=>t.id===taskId);
  useEffect(()=>{const node=dialog.current!;node.showModal();return ()=>node.close();},[]);
  async function submit(e:FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if(busy) return;
    const raw=new FormData(e.currentTarget);
    const form=new FormData();
    const files=raw.getAll("files").filter((f):f is File=>f instanceof File&&!!f.name);
    if(files.length>10||files.reduce((n,f)=>n+f.size,0)>CLIENT_ATTACHMENT_MAX_BYTES) return report("Adjunta hasta 10 archivos y 4 MB en total.");
    files.forEach(f=>form.append("files",f));
    form.set("action",JSON.stringify({id,previousId:item?.id,projectId,taskId,areaId:task?.areaId??areaId,
      title:raw.get("title"),channel:raw.get("channel"),body:raw.get("body"),url:raw.get("url")}));
    wait(true);report("");
    try {
      const response=await fetch(endpoint,{method:"POST",headers:{"X-SmartPro-History":"1"},body:form});
      const result=await response.json();
      if(!response.ok) return report(result.error);
      saved(result.id);
    } catch {report("No se pudo confirmar el registro. Actualiza la ficha antes de repetirlo.");}
    finally {wait(false);}
  }
  return <dialog ref={dialog} aria-labelledby="action-title" className="m-auto max-h-[92dvh] w-[94vw] max-w-xl overflow-auto rounded-3xl bg-white text-foreground shadow-xl backdrop:bg-slate-950/40"
    onCancel={e=>{e.preventDefault();if(!busy) close();}}>
    <form onSubmit={submit} className="space-y-4 p-5 text-sm font-semibold">
      <header className="flex items-center justify-between"><h3 className="text-xl font-bold" id="action-title">{item?"Corregir acción":"Registrar acción"}</h3>
        <button type="button" disabled={busy} aria-label="Cerrar" onClick={close}><X size={20}/></button></header>
      {item&&<p className="text-xs font-normal text-muted">Se conservarán la versión anterior y sus respaldos.</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <label>Tipo de acción<select name="channel" className={input} defaultValue={item?.details.channel??"Nota interna"}>{channels.map(c=><option key={c}>{c}</option>)}</select></label>
        <label>Proyecto<select disabled={!!item} className={input} value={projectId} onChange={e=>{pick(e.target.value);choose("");}}>
          <option value="">General del cliente</option>{data.projects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <label>Tarea<select className={input} disabled={!!item||!projectId} value={taskId} onChange={e=>choose(e.target.value)}>
          <option value="">Sin tarea</option>{library.tasks.filter(t=>t.projectId===projectId).map(t=><option value={t.id} key={t.id}>{t.title}</option>)}</select></label>
        <label>Área<select className={input} disabled={!!task} value={task?.areaId??areaId} onChange={e=>setArea(e.target.value)}>
          <option value="">Sin área</option>{data.areas.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
      </div>
      <label className="block">Título<input name="title" className={input} required maxLength={180} defaultValue={item?.title}/></label>
      <label className="block">Descripción<textarea name="body" className={input+" h-28! py-2"} required maxLength={10000} defaultValue={item?.details.body}/></label>
      <label className="block">Enlace de respaldo<input name="url" type="url" className={input} placeholder="https://" maxLength={2048} defaultValue={item?.details.url}/></label>
      <label className="block">Adjuntos · PDF, JPG, PNG o WebP · 4 MB en total
        <input type="file" multiple name="files" accept={Object.keys(CLIENT_ATTACHMENT_FORMATS).join(",")} className="mt-1 w-full rounded-xl border border-dashed border-violet-300 bg-violet-50 p-3 text-xs file:mr-3 file:text-primary"/></label>
      <p className="text-xs font-normal text-muted">{projectId?"Visible para el equipo del proyecto.":"Visible para los equipos de todos los proyectos del cliente."} Se registra en SmartPro sin enviar mensajes.</p>
      {error&&<p role="alert" className="text-red-700">{error}</p>}
      <footer className="flex justify-end gap-4"><button type="button" disabled={busy} onClick={close}>Cancelar</button>
        <button disabled={busy} className="cursor-pointer rounded-xl bg-primary px-4 py-2.5 text-white">{busy?"Guardando…":item?"Guardar corrección":"Guardar acción"}</button></footer>
    </form>
  </dialog>;
}
