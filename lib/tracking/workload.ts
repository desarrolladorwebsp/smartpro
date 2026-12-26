import { chileanPublicHoliday, holidayDates } from "../work-activities/chilean-holidays";
import { isOpen, type State } from "./plan";

export type Period = "Día" | "Semana" | "Mes";
export const dayKey = (d: Date) => d.toISOString().slice(0,10);
export function shift(date: string, n: number) {
  const d = new Date(date);
  d.setUTCDate(d.getUTCDate()+n);
  return dayKey(d);
}
export const weekday = (date: string) => (new Date(date).getUTCDay()+6)%7;
export const capacity = (date: string) => weekday(date)<5 && !chileanPublicHoliday(date) ? 480 : 0;
export function periodDays(date: string, mode: Period) {
  if (mode === "Día") return [date];
  const week = mode === "Semana";
  const first = week ? shift(date,-weekday(date)) : date.slice(0,7)+"-01";
  const last = new Date(first);
  last.setUTCMonth(last.getUTCMonth()+1,0);
  return Array.from({length:week ? 7 : last.getUTCDate()},(_,i)=>shift(first,i));
}

export type LoadTask = {
  id:string; clientKey:string; projectId:string; areaId:string; status:State;
  due:string; owners:string[]; remaining:number;
  entries:{userId:string; date:string; minutes:number}[];
};
export type Booking = { start:string; end:string; assigneeIds:string[]; clientKey?:string|null; areaId?:string; projectId?:string };
type DayLoad = { own:number; other:number; calendar:number; recorded:number; tasks:Record<string,number> };
export type LoadRow = { id:string; name:string; days:DayLoad[] };
export type Workload = { dates:string[]; rows:LoadRow[] };

export function availableMinutes(dates:string[],row:LoadRow,today:string) {
  const left=row.days.reduce((acc,d,i)=>dates[i]<today?acc:acc+capacity(dates[i])-d.own-d.other,0);
  return Math.max(0,left);
}

// Count weekdays arithmetically so even a distant due date costs at most the number of known holidays.
function countDays(first:string,last:string) {
  if (last<first) return 0;
  const length = 1+(Date.parse(last)-Date.parse(first))/86400000;
  let n = Math.floor(length/7)*5;
  for(let i=0;i<length%7;i++) if ((weekday(first)+i)%7<5) n++;
  for(const day of holidayDates) if(day>=first && day<=last && weekday(day)<5) n--;
  return n;
}

export function calculateLoad(dates:string[], today:string, people:{id:string;name:string}[], tasks:LoadTask[],
  events:Booking[], scope:{clientKey:string; projectId:string; areaId:string}):Workload {
  const matches = (t:Booking|LoadTask) => t.clientKey===scope.clientKey &&
    (!scope.projectId || scope.projectId===t.projectId) && (!scope.areaId || scope.areaId===t.areaId);
  const first = dates[0], last = dates[dates.length-1];
  const rows = new Map<string,LoadRow>();
  const names = new Map(people.map(p=>[p.id,p.name]));
  function include(id:string) {
    if(names.has(id) && !rows.has(id)) rows.set(id,{id,name:names.get(id)!,days:dates.map(()=>({
      own:0,other:0,calendar:0,recorded:0,tasks:{},
    }))});
  }
  for(const t of tasks) if(matches(t)) {
    if(isOpen(t.status)) t.owners.forEach(include);
    t.entries.forEach(e=>include(e.userId));
  }
  for(const event of events) if(matches(event)) event.assigneeIds.forEach(include);
  function add(id:string,i:number,t:LoadTask,n:number,recorded=false) {
    const d=rows.get(id)?.days[i];
    if(!d || !n) return;
    if(!matches(t)) { d.other+=n; return; }
    d.own+=n;
    d.tasks[t.id]=(d.tasks[t.id]??0)+n;
    if(recorded) d.recorded+=n;
  }
  let start=today;
  while(!capacity(start)) start=shift(start,1);
  for(const t of tasks) {
    for(const e of t.entries) add(e.userId,dates.indexOf(e.date),t,e.minutes,true);
    if(!isOpen(t.status)||t.status==="WAITING"||!t.remaining||!t.owners.length||last<start) continue;
    const due=t.due<start?start:t.due;
    if(due<first) continue;
    const owners=[...t.owners].sort();
    const slots=countDays(start,due)*owners.length;
    let slot=countDays(start,shift(first,-1))*owners.length;
    dates.forEach((day,i)=>{
      if(day<start || day>due || !capacity(day)) return;
      for(const id of owners) {
        // Cumulative rounding conserves every minute across owners and period boundaries.
        add(id,i,t,Math.round(t.remaining*(slot+1)/slots)-Math.round(t.remaining*slot/slots));
        slot++;
      }
    });
  }
  // Merge overlapping calendar intervals. Give the selected client priority on a collision.
  for(const row of rows.values()) {
    const bookings=events.filter(e=>e.assigneeIds.includes(row.id));
    dates.forEach((date,i)=>{
      const midnight=Date.parse(date);
      const ranges=bookings.map(e=>({
        a:Math.max(0,(Date.parse(e.start+"Z")-midnight)/60000),
        b:Math.min(1440,(Date.parse(e.end+"Z")-midnight)/60000),own:matches(e),
      })).filter(r=>r.b>r.a).sort((x,y)=>x.a-y.a);
      let end=0, ownEnd=0, total=0, own=0;
      for(const r of ranges) {
        total+=Math.max(0,r.b-Math.max(end,r.a));
        end=Math.max(end,r.b);
        if(r.own) {
          own+=Math.max(0,r.b-Math.max(ownEnd,r.a));
          ownEnd=Math.max(ownEnd,r.b);
        }
      }
      const d=row.days[i];
      d.calendar=own;
      d.own+=own;
      d.other+=total-own;
    });
  }
  return {dates,rows:Array.from(rows.values()).sort((a,b)=>a.name.localeCompare(b.name,"es"))};
}
