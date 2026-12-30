import type { Prisma } from "@prisma/client";
import type { Change } from "./history";
import { duration,states } from "./plan";
import { meetingStates, type MeetingState } from "./briefings";
import { activityStatusLabels,activityStatusOf,type ActivityStatus } from "../work-activities/calendar";

type Db=Prisma.TransactionClient;
export type Actor={id:string;role:"ADMIN"|"EXECUTIVE"};
type Event=Omit<Prisma.ClientActionCreateManyInput,"author"|"details"|"actorId"> & { details?:Prisma.InputJsonObject };
type Fields=Record<string,unknown>;
function format(value:unknown):string {
  if(value==null||value==="") return "—";
  if(value instanceof Date) return value.toISOString().slice(0,10);
  if(typeof value==="boolean") return value?"Sí":"No";
  return String(value);
}
export function diff(before:Fields,after:Fields):Change[] {
  return Object.keys(after).flatMap(field=>{
    const a=format(before[field]),b=format(after[field]);
    return a===b?[]:[{field,before:a,after:b}];
  });
}
export async function recordActions(tx:Db,actorId:string|undefined,events:Event[],email?:string) {
  if(!events.length) return;
  const user=actorId||email?await tx.user.findUnique({where:actorId?{id:actorId}:{email},select:{firstName:true,lastName:true,id:true}}):null;
  const author=[user?.firstName,user?.lastName].filter(Boolean).join(" ")||email||"Sistema";
  await tx.clientAction.createMany({data:events.map(e=>({...e,title:e.title.slice(0,191),details:e.details??{},actorId:user?.id??null,author}))});
}
export async function validOrigin(tx:Db,clientKey:string,projectId:string,originId?:string) {
  if(!originId) return null;
  const origin=await tx.clientAction.findFirst({where:{clientKey,id:originId,source:"Manual",OR:[{projectId:null},{projectId}]},select:{id:true}});
  if(!origin) throw new Error("Origen no disponible para el proyecto");
  return origin.id;
}
export async function taskSnapshots(tx:Db,ids:string[]) {
  const rows=await tx.trackingTask.findMany({where:{id:{in:ids}},include:{
    project:{select:{name:true,clientKey:true}},area:{select:{name:true}},
    assignments:{select:{user:{select:{firstName:true,lastName:true}}}},
  }});
  return rows.map(t=>({
    clientKey:t.project.clientKey,projectId:t.projectId,areaId:t.areaId,taskId:t.id,title:t.title,
    fields:{"Tarea":t.title,"Estado":states[t.status],"Responsables":t.assignments.map(a=>[a.user.firstName,a.user.lastName].filter(Boolean).join(" ")).sort().join(", "),
      "Proyecto":t.project.name,"Área":t.area.name,"Vencimiento":t.dueDate,"Hora":t.dueTime,"Estimación":duration(t.estimatedMinutes),
      "Horas registradas":duration(t.loggedMinutes),"Entrega":t.deliveryUrl},
  }));
}
export async function auditTasks(tx:Db,actorId:string,ids:string[],previous:Awaited<ReturnType<typeof taskSnapshots>>=[],
  extra:{originId?:string|null;briefId?:string;entryId?:string;minutes?:number;body?:string}={}) {
  const tasks=await taskSnapshots(tx,ids);
  await recordActions(tx,actorId,tasks.map(({fields,...t})=>{
    const prior=previous.find(p=>p.taskId===t.taskId);
    const changes=diff(prior?.fields??{},fields);
    const assigned=prior && changes.some(c=>c.field==="Responsables");
    const summary=extra.entryId?"Registró "+duration(extra.minutes!)+" de trabajo":!prior?"Creó la tarea "+t.title:
      assigned?"Reasignó la tarea "+t.title:changes.some(c=>c.field==="Estado")?"Cambió el estado de una tarea":"Editó la tarea "+t.title;
    return {...t,source:extra.entryId?"Horas":assigned?"Equipo":"Tareas",sourceId:extra.entryId??t.taskId,summary,
      originId:extra.originId,details:{changes,briefId:extra.briefId,body:extra.body,link:fields.Entrega}};
  }));
}
export function materialSnapshot(tx:Db,id:string) {
  return tx.workMaterial.findUniqueOrThrow({where:{id},select:{title:true,id:true,areaId:true,projectId:true,taskId:true,
    task:{select:{areaId:true,projectId:true,title:true}},version:true,fileName:true,url:true,archived:true,category:{select:{name:true}}}});
}
type Material=Awaited<ReturnType<typeof materialSnapshot>>;
export async function auditMaterial(tx:Db,actorId:string,clientKey:string,id:string,old?:Material) {
  const row=await materialSnapshot(tx,id);
  const fields=(m:Material)=>({"Título":m.title,"Categoría":m.category.name,"Versión":m.version,"Archivo":m.fileName,"Enlace":m.url,
    "Archivado":m.archived,"Tarea":m.task?.title,"Proyecto":m.task?.projectId??m.projectId,"Área":m.task?.areaId??m.areaId});
  const verb=!old?"Agregó":old.archived!==row.archived?row.archived?"Archivó":"Restauró":"Actualizó";
  await recordActions(tx,actorId,[{clientKey,source:"Material",sourceId:id,title:row.title,summary:verb+" el material "+row.title,
    projectId:row.task?.projectId??row.projectId,areaId:row.task?.areaId??row.areaId,taskId:row.taskId,
    details:{changes:diff(old?fields(old):{},fields(row)),link:row.url}}]);
}
export async function briefSnapshot(tx:Db,id:string) {
  const b=await tx.briefing.findUniqueOrThrow({where:{id},include:{tasks:{select:{title:true}},materials:{select:{title:true}},files:{select:{fileName:true}}}});
  const m=b.minutes as unknown as import("./briefings").Minutes;
  const [staff,contacts]=await Promise.all([
    tx.user.findMany({where:{id:{in:b.staffIds as string[]}},select:{firstName:true,lastName:true}}),
    tx.client.findMany({where:{id:{in:m.contacts}},select:{contactFirstName:true,contactLastName:true}}),
  ]);
  return {"Reunión":b.title,"Fecha":b.startAt.toISOString().slice(0,16).replace("T"," "),"Duración":duration((+b.endAt- +b.startAt)/60000),
    "Modalidad":b.modality,"Estado":meetingStates[b.status as MeetingState],"Objetivo":m.objective,"Resumen":m.summary,"Acuerdos":m.agreements,
    "Requerimientos":m.requirements,"Pendientes":m.pending,"Grabación":m.recording,"Invitados":m.guests,
    "Equipo":staff.map(u=>[u.firstName,u.lastName].join(" ")).sort().join(", "),
    "Contactos":contacts.map(u=>[u.contactFirstName,u.contactLastName].join(" ")).sort().join(", "),
    "Compromisos":m.commitments.map(c=>[c.action,c.owner,c.due,c.done?"Cumplido":"Pendiente"].join(" · ")).join("\n"),
    "Tareas":b.tasks.map(t=>t.title).sort().join(", "),"Material":b.materials.map(t=>t.title).sort().join(", "),
    "Adjuntos":b.files.map(f=>f.fileName).sort().join(", "),"Área":b.areaId,"Proyecto":b.projectId};
}
type Activity={id:string;clientKey:string|null;title:string;startAt:Date;endAt:Date;status:ActivityStatus|null;pending:boolean;assignments:{userId:string}[]};
export async function auditActivity(tx:Db,actorId:string|undefined,row:Activity,prior?:Activity) {
  const fields=(t:Activity)=>({"Actividad":t.title,"Inicio":t.startAt.toISOString().slice(0,16).replace("T"," "),
    "Fin":t.endAt.toISOString().slice(0,16).replace("T"," "),"Estado":activityStatusLabels[activityStatusOf(t)],
    "Responsables":t.assignments.map(a=>a.userId).sort().join(", ")});
  const events:Event[]=[];
  if(prior?.clientKey && prior.clientKey!==row.clientKey) events.push({clientKey:prior.clientKey,source:"Calendario",sourceId:row.id,
    title:prior.title,summary:"Desvinculó una actividad"});
  if(row.clientKey) events.push({clientKey:row.clientKey,source:"Calendario",sourceId:row.id,title:row.title,
    summary:(!prior?"Programó":row.status==="cancelled"?"Canceló":"Actualizó")+" la actividad "+row.title,
    details:{changes:diff(prior?.clientKey===row.clientKey?fields(prior):{},fields(row)),eventId:row.id,date:format(row.startAt)}});
  await recordActions(tx,actorId,events);
}

const labels = {commercialStatus:"Estado comercial",name:"Nombre",companyName:"Empresa",firstName:"Nombre",lastName:"Apellido",contactFirstName:"Nombre",contactLastName:"Apellido",
  email:"Correo",phone:"Teléfono",jobTitle:"Cargo",address:"Dirección",city:"Ciudad",commune:"Comuna",region:"Región",rut:"RUT",
  notes:"Notas",website:"Sitio web",origin:"Origen",responsibleId:"Responsable",assignedExecutiveId:"Ejecutivo"};
export async function auditGeneral(tx:Db,key:string,before:object,after:object,summary:string,email?:string) {
  const fields=(row:object)=>Object.fromEntries(Object.entries(labels).filter(([k])=>k in row).map(([k,label])=>[label,(row as Fields)[k]]));
  const changes=diff(fields(before),fields(after));
  for(const c of changes) if(["Responsable","Ejecutivo"].includes(c.field)) {
    for(const k of ["before","after"] as const) if(c[k]!=="—") {
      const u=await tx.user.findUnique({where:{id:c[k]},select:{firstName:true,lastName:true}});
      if(u) c[k]=[u.firstName,u.lastName].filter(Boolean).join(" ");
    }
  }
  if(changes.length) await recordActions(tx,undefined,[{clientKey:key,source:"General",title:"Ficha del cliente",summary,details:{changes}}],email);
}
