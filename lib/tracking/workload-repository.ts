import type { PrismaClient } from "@prisma/client";
import { listWorkActivityEvents } from "../work-activities/repository";
import { clientProjectAccess, MaterialError } from "./material-repository";
import { chileDate } from "./plan";
import { staff } from "./repository";
import { calculateLoad, dayKey, periodDays, shift, type Period } from "./workload";

export async function readWorkload(db:PrismaClient, clientKey:string,
  actor:{id:string;email:string;role:"ADMIN"|"EXECUTIVE"},
  query:{date:string; period:Period; projectId:string; areaId:string}) {
  const {admin, projects}=await clientProjectAccess(db,clientKey,actor);
  const {areaId,projectId}=query;
  if(projectId && !projects.some(p=>p.id===projectId)) throw new MaterialError();
  const dates=periodDays(query.date,query.period);
  const from=new Date(dates[0]), until=new Date(shift(dates[dates.length-1],1));
  const workedOn={gte:from,lt:until};
  const [calendar,briefs]=await Promise.all([
    listWorkActivityEvents(from,until,actor),
    db.briefing.findMany({where:{clientKey,OR:[{projectId:null},{projectId:{in:projects.map(p=>p.id)}}]},select:{id:true,meetingId:true,projectId:true,areaId:true}}),
  ]);
  const byEvent=new Map(briefs.map(b=>[b.meetingId??b.id,b]));
  const bookings=calendar.filter(e=>e.status!=="cancelled").map(e=>{
    const b=e.kind==="meeting" && e.clientKey===clientKey ? byEvent.get(e.id) : undefined;
    return {start:e.start,end:e.end,assigneeIds:e.assigneeIds,clientKey:e.clientKey,
      areaId:b?.areaId,projectId:b?.projectId??undefined};
  });
  // Restrict the cross-client query to people who work on the selected scope.
  const selected={project:{clientKey},...(projectId && {projectId}),...(areaId && {areaId})};
  const attendees=bookings.filter(b=>b.clientKey===clientKey && (!areaId || b.areaId===areaId)
    && (!projectId || b.projectId===projectId)).flatMap(b=>b.assigneeIds);
  const team=await db.user.findMany({
    where:{...staff,...(!admin && {id:actor.id}),OR:[
      {id:{in:attendees}},
      {trackingAssignments:{some:{task:{...selected,deletedAt:null,status:{notIn:["DONE","CANCELLED"]}}}}},
      {trackingEntries:{some:{workedOn,task:selected}}},
    ]},
    select:{id:true,firstName:true,lastName:true},
  });
  const people=team.map(u=>({id:u.id,name:[u.firstName,u.lastName].filter(Boolean).join(" ")}));
  const userId={in:people.map(p=>p.id)};
  const rows=await db.trackingTask.findMany({
    where:{OR:[
      {deletedAt:null,status:{notIn:["DONE","CANCELLED"]},assignments:{some:{userId}}},
      {entries:{some:{workedOn,userId}}},
    ]},
    select:{id:true,deletedAt:true,areaId:true,projectId:true,project:{select:{clientKey:true}},status:true,
      dueDate:true,estimatedMinutes:true,loggedMinutes:true,assignments:{select:{userId:true}},
      entries:{where:{workedOn,userId},select:{workedOn:true,userId:true,minutes:true}}},
  });
  const tasks=rows.map(t=>({
    id:t.id,projectId:t.projectId,areaId:t.areaId,clientKey:t.project.clientKey,status:t.status,
    due:dayKey(t.dueDate),remaining:t.deletedAt ? 0 : Math.max(0,t.estimatedMinutes-t.loggedMinutes),
    owners:t.deletedAt ? [] : t.assignments.map(a=>a.userId),
    entries:t.entries.map(e=>({date:dayKey(e.workedOn),minutes:e.minutes,userId:e.userId})),
  }));
  const result=calculateLoad(dates,chileDate(new Date()),people,tasks,bookings,{clientKey,projectId,areaId});
  if(!admin) {
    const visible=new Set(tasks.filter(t=>t.owners.includes(actor.id)).map(t=>t.id));
    for(const row of result.rows) for(const d of row.days)
      for(const id of Object.keys(d.tasks)) if(!visible.has(id)) delete d.tasks[id];
  }
  return result;
}
