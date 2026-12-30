import type { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import { prepareClientAttachment } from "../clients/attachment-repository";
import { CLIENT_ATTACHMENT_MAX_BYTES } from "../clients/attachments";
import { parseCommercialClientId } from "../clients/commercial-clients";
import { CRM_STAGES, getClientStatusLabel, isClientStatus } from "../clients/types";
import { CRM_ARCHIVE_STATES } from "../clients/crm-archive";
import { clientProjectAccess,MaterialError,webLink } from "./material-repository";
import { type Actor,diff } from "./audit";
import { channels,type ActionDetails,type HistoryData,type ActionRow } from "./history";
import { duration } from "./plan";
import { materialEndpoint } from "./materials";

type Db=Prisma.TransactionClient;
const person={firstName:true,lastName:true};
const name=(u:{firstName:string;lastName:string|null})=>[u.firstName,u.lastName].filter(Boolean).join(" ");
const state=(v:string)=>[...CRM_STAGES,...CRM_ARCHIVE_STATES].find(s=>s.id===v)?.label??(isClientStatus(v)?getClientStatusLabel(v):v);
async function access(db:Db,clientKey:string,actor:Actor) {
  const {admin,projects,scope}=await clientProjectAccess(db,clientKey,actor);
  const projectId={in:projects.map(p=>p.id)};
  const visible:Prisma.ClientActionWhereInput={clientKey,...(!admin&&{OR:[{projectId},{projectId:null,source:{in:["Manual","Material","Briefings"]}}]})};
  return {admin,visible,projectId,scope};
}
export async function historyFile(db:Db,key:string,actor:Actor,id:string) {
  const {visible}=await access(db,key,actor);
  return db.clientActionFile.findFirst({where:{id,action:visible}});
}

export async function readHistory(db:Db,clientKey:string,actor:Actor):Promise<HistoryData> {
  const {admin,visible,projectId,scope}=await access(db,clientKey,actor);
  const client=parseCommercialClientId(clientKey)!;
  const owner=client.kind==="business"?{OR:[{accountId:client.id},{client:{businessId:client.id}}]}:{clientId:client.id};
  const [events,tasks,materials,briefs,crm,notes,zoom,activityNotes,contacts,attachments,sales]=await Promise.all([
    db.clientAction.findMany({where:visible,include:{files:{select:{id:true,name:true}}}}),
    db.trackingTask.findMany({where:{projectId},select:{id:true,title:true,projectId:true,areaId:true,
      entries:{select:{id:true,user:{select:person},createdAt:true,minutes:true,workedOn:true,description:true}}},orderBy:{title:"asc"}}),
    db.workMaterial.findMany({where:scope,select:{id:true,title:true,createdAt:true,author:{select:person},projectId:true,taskId:true,areaId:true,
      task:{select:{projectId:true,areaId:true}},url:true,archived:true}}),
    db.briefing.findMany({where:{clientKey,OR:[{projectId},{projectId:null}]},select:{id:true,title:true,startAt:true,author:{select:person},areaId:true,projectId:true,meetingId:true}}),
    admin?db.clientCrmHistory.findMany({where:owner}):[],
    admin?db.clientNote.findMany({where:owner}):[],
    admin?db.calendarZoomMeetingChange.findMany({where:{meeting:{clientKey}},include:{meeting:{select:{title:true,date:true}}}}):[],
    admin?db.workActivityNote.findMany({where:{activity:{clientKey}},include:{activity:{select:{title:true,startAt:true}}}}):[],
    admin?db.initialContact.findMany({where:client.kind==="business"?{client:{businessId:client.id}}:{clientId:client.id}}):[],
    admin?db.clientAttachment.findMany({where:client.kind==="business"?{businessId:client.id}:{clientId:client.id},
      select:{id:true,createdAt:true,uploadedBy:true,fileName:true}}):[],
    db.sale.findMany({
      where: {
        ...(client.kind === "business" ? { businessId: client.id } : { clientId: client.id, businessId: null }),
        ...(!admin && { trackingProject: { id: projectId, clientKey } }),
      },
      select: {
        id: true, number: true, createdByEmail: true, createdAt: true, archivedAt: true, total: true,
        trackingProject: { select: { id: true, name: true, clientKey: true } },
        payments: admin && { select: { id: true, createdAt: true, createdByEmail: true, amount: true } },
      },
    }),
  ]);
  const newer=new Set(events.map(e=>e.previousId));
  const actions:ActionRow[]=events.map(e=>({
    id:e.id,source:e.source,sourceId:e.sourceId,projectId:e.projectId,taskId:e.taskId,areaId:e.areaId,
    title:e.title,summary:e.summary,actorId:e.actorId,author:e.author,at:e.createdAt.toISOString(),details:e.details as ActionDetails,
    previousId:e.previousId,originId:e.originId,files:e.files,
    editable:e.source==="Manual"&&!newer.has(e.id)&&(admin||actor.id===e.actorId),
  }));
  const known=new Set(events.map(e=>e.source+"/"+e.sourceId));
  function existing(id:string,source:string,title:string,summary:string,author:string,at:Date,details:ActionDetails,refs:Partial<ActionRow>={}) {
    actions.push({id:source+"/"+id,source,sourceId:id,projectId:null,taskId:null,areaId:null,title,summary,
      author,at:at.toISOString(),details,editable:false,previousId:null,originId:null,files:[],...refs});
  }
  const clp = new Intl.NumberFormat("es-CL", { style: "currency", currency: "CLP" });
  const allowed = new Set(projectId.in);
  for (const sale of sales) {
    const project = sale.trackingProject;
    const refs = { projectId: project?.clientKey === clientKey && allowed.has(project.id) ? project.id : null };
    const link = admin && !sale.archivedAt ? "/dashboard/ventas/" + encodeURIComponent(sale.id) : undefined;
    if (project && refs.projectId && !known.has("Proyectos/" + project.id)) {
      existing(project.id, "Proyectos", project.name, "Creó el proyecto " + project.name,
        sale.createdByEmail, sale.createdAt, { link }, refs);
    }
    if (!admin) continue;
    existing(sale.id, "Ventas", sale.number, "Registró la venta " + sale.number, sale.createdByEmail,
      sale.createdAt, { body: "Total vendido · " + clp.format(Number(sale.total)), link }, refs);
    for (const payment of sale.payments) {
      existing(payment.id, "Abonos", sale.number, "Registró un abono en " + sale.number, payment.createdByEmail,
        payment.createdAt, { body: "Abono · " + clp.format(Number(payment.amount)), link }, { ...refs, originId: "Ventas/" + sale.id });
    }
  }
  for(const c of contacts) existing(c.id,"General","Contacto inicial","Registró el contacto inicial",c.executiveEmail,c.createdAt,{body:c.observation});
  for(const f of attachments) if(!known.has("General/"+f.id)) existing(f.id,"General",f.fileName,"Adjuntó un archivo a la ficha",f.uploadedBy,f.createdAt,{});
  for(const t of tasks) for(const e of t.entries) if(!known.has("Horas/"+e.id))
    existing(e.id,"Horas",t.title,"Registró "+duration(e.minutes)+" de trabajo",name(e.user),e.createdAt,
      {body:e.workedOn.toISOString().slice(0,10)+" · "+e.description},{taskId:t.id,projectId:t.projectId,areaId:t.areaId});
  const createdMaterials=new Set(events.filter(e=>e.source==="Material"&&e.summary.startsWith("Agregó ")).map(e=>e.sourceId));
  const createdBriefs=new Set(events.filter(e=>e.source==="Briefings"&&e.summary==="Registró una reunión").map(e=>e.sourceId));
  for(const m of materials) if(!createdMaterials.has(m.id))
    existing(m.id,"Material",m.title,"Agregó el material "+m.title,name(m.author),m.createdAt,{link:m.archived?undefined:m.url??materialEndpoint(clientKey)+"?file="+encodeURIComponent(m.id)},
      {taskId:m.taskId,areaId:m.task?.areaId??m.areaId,projectId:m.task?.projectId??m.projectId});
  // Legacy meeting start times are Chilean wall-clock times, not audit timestamps.
  for(const b of briefs) if(!createdBriefs.has(b.id))
    existing(b.id,"Briefings",b.title,"Reunión · "+b.title,name(b.author),b.startAt,
      {briefId:b.id,date:b.startAt.toISOString().slice(0,10),time:b.startAt.toISOString().slice(11,16),body:"Fecha y hora de la reunión."},
      {areaId:b.areaId,projectId:b.projectId});
  for(const r of crm) existing(r.id,r.event.startsWith("CALENDAR")?"Calendario":"General","Historial comercial",
    ({STAGE:"Cambió la etapa comercial",CLASSIFICATION:"Cambió la clasificación",ARCHIVE:"Archivó la ficha",REACTIVATION:"Reactivó la ficha",
      DELETION:"Retiró la ficha",CALENDAR_ARCHIVE:"Archivó un evento",CALENDAR_RESTORE:"Restauró un evento"} as Record<string,string>)[r.event]??"Actualizó la ficha",
    r.actorEmail,r.createdAt,{body:r.note,changes:[{field:"Estado",before:state(r.fromState),after:state(r.toState)}]});
  for(const n of notes) if(!known.has("General/"+n.id)) existing(n.id,"General",n.title||"Nota","Agregó una nota",n.executiveEmail,n.createdAt,{body:n.content});
  for(const z of zoom) existing(z.id,"Calendario",z.meeting.title,"Actualizó una reunión de Zoom",z.authorName,z.createdAt,
    {body:z.content,date:z.meeting.date.toISOString().slice(0,10),eventId:z.meetingId});
  for(const n of activityNotes) if(!known.has("Calendario/"+n.activityId)) existing(n.id,"Calendario",n.activity.title,"Nota de calendario",
    n.authorName,n.createdAt,{body:n.content,date:n.activity.startAt.toISOString().slice(0,10),eventId:n.activityId});
  const orig=new Map(actions.filter(e=>e.taskId&&e.source==="Tareas"&&(e.originId||e.details.briefId)).map(e=>[e.taskId,e]));
  for(const e of actions) {
    if(!e.taskId||!["Horas","Tareas","Equipo"].includes(e.source)) continue;
    const created=orig.get(e.taskId);
    if(created&&created.projectId===e.projectId) {
      e.originId=created.originId;
      e.details.briefId=created.details.briefId;
    }
  }
  return {actions,tasks:tasks.map(({id,title,areaId,projectId})=>({id,title,areaId,projectId}))};
}

const manual=z.object({
  id:z.uuid(),previousId:z.uuid().optional(),title:z.string().trim().min(1).max(180),
  channel:z.enum(channels),body:z.string().trim().min(1).max(10000),url:webLink,
  projectId:z.string().max(191),taskId:z.string().max(191),areaId:z.string().max(32),
});
export class HistoryError extends Error {}
export async function saveManual(db:PrismaClient,clientKey:string,actor:Actor,input:unknown,files:File[]=[]) {
  const result=manual.safeParse(input);
  if(!result.success) throw new HistoryError("Revisa el título, la descripción y el enlace.");
  const b=result.data;
  if(files.length>10||files.reduce((n,f)=>n+f.size,0)>CLIENT_ATTACHMENT_MAX_BYTES) throw new HistoryError("Adjunta hasta 10 archivos y 4 MB en total.");
  const uploads=await Promise.all(files.map(async f=>{
    const file=await prepareClientAttachment(f);
    if(!file.data) throw new HistoryError(file.error);
    return {name:file.data.fileName,mimeType:file.data.mimeType,bytes:Uint8Array.from(file.data.bytes)};
  }));
  return db.$transaction(async tx=>{
    const {admin,visible,projectId}=await access(tx,clientKey,actor);
    const prior=b.previousId?await tx.clientAction.findFirst({where:{...visible,id:b.previousId,source:"Manual",...(!admin&&{actorId:actor.id})}}):null;
    if(b.previousId && (!prior||prior.projectId!==(b.projectId||null)||prior.taskId!==(b.taskId||null))) throw new MaterialError();
    if(b.projectId&&!projectId.in.includes(b.projectId)) throw new MaterialError();
    if(b.taskId) {
      const task=await tx.trackingTask.findFirst({where:{id:b.taskId,deletedAt:null,projectId:b.projectId,project:{clientKey}}});
      if(!task) throw new MaterialError();
      b.areaId=task.areaId;
    }
    if(b.areaId&&!await tx.trackingArea.count({where:{id:b.areaId}})) throw new HistoryError("Selecciona un área disponible.");
    const actorName=name(await tx.user.findUniqueOrThrow({where:{id:actor.id},select:person}));
    const old=prior?.details as ActionDetails|undefined;
    const changes=prior?diff({Título:prior.title,Canal:old?.channel,Descripción:old?.body,Enlace:old?.url,Área:prior.areaId},
      {Título:b.title,Canal:b.channel,Descripción:b.body,Enlace:b.url,Área:b.areaId}):[];
    if(prior&&!changes.length&&!uploads.length) throw new HistoryError("No hay cambios para guardar.");
    await tx.clientAction.create({data:{
      id:b.id,source:"Manual",actorId:actor.id,author:actorName,title:b.title,clientKey,previousId:b.previousId,
      projectId:b.projectId||null,taskId:b.taskId||null,areaId:b.areaId||null,summary:(prior?"Corrigió":"Registró")+" · "+b.channel,
      details:{changes,body:b.body,url:b.url,channel:b.channel},files:{create:uploads},
    }});
    return {id:b.id};
  });
}
