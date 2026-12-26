import test from "node:test";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { prisma } from "../db";
import { readHistory,saveManual,historyFile } from "./history-repository";
import { writePlan } from "./repository";
import { saveBrief } from "./briefing-repository";
import { saveWorkActivity,setWorkActivityStatus } from "../work-activities/repository";
import { updateBusinessDetails } from "../clients/business-repository";
import { writeMaterial } from "./material-repository";

test("Historial de proyecto, versiones, archivos, origen y aislamiento",{
  skip:process.env.TEST_LOCAL_PLAN!=="1"||!/^mysql:\/\/[^@]+@127\.0\.0\.1:/.test(process.env.DATABASE_URL??"")||Boolean(process.env.DB_HOST),
},async()=>{
  if(!prisma) throw new Error("Sin base local");
  const db=prisma, id=randomUUID(), key="person:"+id;
  const user=(n:string,role:"ADMIN"|"EXECUTIVE")=>({id:id+n,email:id+n+"@example.test",role});
  const admin=user("a","ADMIN"),author=user("b","EXECUTIVE"),peer=user("c","EXECUTIVE"),other=user("d","EXECUTIVE");
  const users=[admin,author,peer,other];
  const areaId=(await db.trackingArea.findFirstOrThrow()).id;
  const categoryId=id+"cat";
  try {
    await db.materialCategory.create({data:{id:categoryId,name:id}});
    await db.client.create({data:{id,companyName:"",contactFirstName:"Historial",contactLastName:"Local"}});
    await db.user.createMany({data:users.map(u=>({...u,firstName:"Prueba"}))});
    await db.business.create({data:{id,name:"Cliente de prueba"}});
    await updateBusinessDetails(id,{name:"Cliente editado",address:"Dirección de ejemplo"},admin.email);
    const general=await readHistory(db,"business:"+id,admin);
    assert.ok(general.actions.some(e=>e.details.changes?.some(c=>c.before==="Cliente de prueba"&&c.after==="Cliente editado")));
    await db.agency.create({data:{id,brandName:"Prueba local"}});
    const booking=await saveWorkActivity({id,kind:"activity",version:null,title:"Agenda de prueba",clientKey:key,
      start:"2027-01-08T10:00",end:"2027-01-08T10:30",typeId:null,assigneeIds:[author.id],agencyIds:[id]},admin.id);
    assert.ok(booking.event?.version);
    await setWorkActivityStatus({id,action:"status",version:booking.event.version,status:"cancelled"},admin.id);
    const calendar=(await readHistory(db,key,admin)).actions.filter(a=>a.source==="Calendario");
    assert.equal(calendar.length,2);
    assert.ok(calendar.some(a=>a.summary.startsWith("Canceló")));
    const projectId=(await writePlan(db,key,admin,{kind:"project",name:"Sitio"})).projectId!;
    const second=(await writePlan(db,key,admin,{kind:"project",name:"Otro"})).projectId!;
    const row={title:"Portada",areaId,due:"2027-01-02",hours:"2",owners:[peer.id]};
    const create={kind:"create",projectId,rows:[row,{...row,owners:[author.id]}],months:1};
    await writePlan(db,key,admin,create);
    await writePlan(db,key,admin,{...create,projectId:second,rows:[{...row,owners:[other.id]}]});
    const taskId=(await db.trackingTask.findFirstOrThrow({where:{projectId,assigneeId:peer.id}})).id;
    const first={id:randomUUID(),title:"Confirmación",channel:"Correo",body:"Primera versión",url:"",areaId,projectId,taskId};
    await saveManual(db,key,author,first,[new File(["%PDF-1.4\n%%EOF"],"respaldo.pdf",{type:"application/pdf"})]);
    const library=await readHistory(db,key,peer);
    const entry=library.actions.find(e=>e.id===first.id)!;
    assert.equal(entry.editable,false);
    assert.equal((await historyFile(db,key,peer,entry.files[0].id))?.name,"respaldo.pdf");
    assert.equal(await historyFile(db,key,other,entry.files[0].id),null);
    assert.ok(!(await readHistory(db,key,other)).actions.some(e=>e.projectId===projectId));
    const correction={...first,id:randomUUID(),previousId:first.id,body:"Corrección"};
    await assert.rejects(saveManual(db,key,peer,correction));
    await assert.rejects(saveManual(db,key,admin,{...correction,previousId:library.actions.find(e=>e.source==="Tareas")!.id}));
    await assert.rejects(saveManual(db,key,other,{...first,id:randomUUID(),projectId:second}));
    await assert.rejects(saveManual(db,key,author,{...first,id:randomUUID(),url:"javascript:alert(1)"}));
    await saveManual(db,key,author,correction);
    await assert.rejects(saveManual(db,key,admin,{...correction,id:randomUUID()}));
    await writePlan(db,key,admin,{...create,rows:[row],originId:correction.id});
    await writePlan(db,key,peer,{kind:"state",id:taskId,version:0,status:"REVIEW",deliveryUrl:""});
    await writeMaterial(db,key,author,{kind:"create",title:"Referencia",categoryId,areaId,projectId,taskId:"",url:"https://example.test"});
    await saveBrief(db,key,author,{id:randomUUID(),revision:-1,originId:correction.id,projectId,areaId,
      title:"Revisar",date:"2027-01-02",time:"11:00",duration:30,modality:"Presencial",status:"scheduled",meetingId:"",
      zoomVersion:"",staffIds:[author.id],taskIds:[],materialIds:[],newTasks:[],confirmTasks:false,
      minutes:{contacts:[],guests:"",objective:"",summary:"",agreements:"",requirements:"",pending:"",recording:"",commitments:[]}});
    const {actions}=await readHistory(db,key,author);
    assert.equal(actions.filter(a=>a.originId===correction.id).length,2);
    assert.equal(actions.find(a=>a.id===first.id)?.details.body,first.body);
    assert.equal(actions.find(a=>a.id===first.id)?.editable,false);
    assert.equal(actions.filter(a=>a.source==="Material").length,1);
    assert.equal(actions.filter(a=>a.source==="Briefings").length,1);
    assert.ok(actions.some(a=>a.details.changes?.some(c=>c.before==="Pendiente"&&c.after==="En revisión")));
  } finally {
    await db.clientActionFile.deleteMany({where:{action:{clientKey:key}}});
    await db.clientAction.deleteMany({where:{clientKey:{in:[key,"business:"+id]}}});
    await db.workActivity.deleteMany({where:{id}});
    await db.agency.deleteMany({where:{id}});
    await db.business.deleteMany({where:{id}});
    await db.briefing.deleteMany({where:{clientKey:key}});
    await db.workMaterial.deleteMany({where:{clientKey:key}});
    await db.materialCategory.deleteMany({where:{id:categoryId}});
    await db.trackingTask.deleteMany({where:{project:{clientKey:key}}});
    await db.trackingProject.deleteMany({where:{clientKey:key}});
    await db.client.deleteMany({where:{id}});
    await db.user.deleteMany({where:{id:{in:users.map(u=>u.id)}}});
    await db.$disconnect();
  }
});
