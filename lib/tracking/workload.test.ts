import test from "node:test";
import assert from "node:assert/strict";
import { availableMinutes, calculateLoad, capacity, periodDays, type LoadTask } from "./workload";

const today="2026-12-23";
const dates=periodDays(today,"Semana");
const scope={clientKey:"business:one",projectId:"p",areaId:"a"};
const people=["u","v"].map(id=>({id,name:id}));
const task:LoadTask={...scope,id:"t",remaining:601,due:"2026-12-28",status:"ACTIVE",owners:["v","u"],entries:[]};

test("Los períodos respetan año nuevo y los feriados de Calendario",()=>{
  assert.equal(periodDays("2027-01-01","Semana")[0],"2026-12-28");
  assert.equal(periodDays("2028-02-29","Mes").length,29);
  assert.equal(dates.reduce((n,d)=>n+capacity(d),0),1920);
});
test("Una tarea compartida no duplica minutos entre responsables, semanas o días",()=>{
  const days=[...dates,"2026-12-28"];
  const {rows}=calculateLoad(days,today,people,[task],[],scope);
  assert.equal(rows.flatMap(r=>r.days).reduce((n,d)=>n+d.own,0),601);
  for(const [i,day] of days.entries()) {
    const daily=calculateLoad([day],today,people,[task],[],scope);
    assert.deepEqual(daily.rows.map(r=>r.days[0]),rows.map(r=>r.days[i]));
    if(!capacity(day)||day<today) assert.equal(rows[0].days[i].own,0);
  }
});
test("Lo vencido pasa a hoy, se excluyen las pausas y se conserva el saldo global filtrado",()=>{
  const due={...task,owners:["u"],due:"2026-12-01",remaining:90};
  const {rows}=calculateLoad(dates,today,people,[due,{...due,id:"x",projectId:"other"},
    {...due,status:"WAITING"},{...due,status:"CANCELLED"},{...due,status:"DONE",entries:[{userId:"u",date:dates[0],minutes:45}]}],[],scope);
  assert.equal(rows[0].days[0].recorded,45);
  assert.equal(rows[0].days[2].own,90);
  assert.equal(rows[0].days[2].other,90);
  assert.equal(availableMinutes(dates,rows[0],today),780);
});
test("Agenda recorta por día y fusiona intervalos simultáneos",()=>{
  const {rows}=calculateLoad(dates,today,people,[],[
    {...scope,start:today+"T23:30",end:"2026-12-24T01:00",assigneeIds:["u"]},
    {start:"2026-12-24T00:30",end:"2026-12-24T01:30",assigneeIds:["u"]},
  ],scope);
  assert.equal(rows[0].days[2].own,30);
  assert.equal(rows[0].days[3].own,60);
  assert.equal(rows[0].days[3].other,30);
});
