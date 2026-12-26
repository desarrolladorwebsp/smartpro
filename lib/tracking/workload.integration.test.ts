import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { prisma } from "../db";
import { readWorkload } from "./workload-repository";
import { chileDate } from "./plan";

test("Carga por cliente, privacidad, otros clientes y permisos por proyecto",{
  skip:process.env.TEST_LOCAL_PLAN!=="1" || !/^mysql:\/\/[^@]+@127\.0\.0\.1:/.test(process.env.DATABASE_URL??"") || Boolean(process.env.DB_HOST),
},async()=>{
  if(!prisma) throw new Error("Sin base local");
  const db=prisma, id=randomUUID(), key="person:"+id;
  const user=(suffix:string,role:"ADMIN"|"EXECUTIVE")=>({id:id+suffix,email:id+suffix+"@example.test",role});
  const admin=user("a","ADMIN"), member=user("b","EXECUTIVE"), outsider=user("c","EXECUTIVE");
  const users=[admin,member,outsider];
  const query={date:chileDate(new Date()),period:"Mes" as const,projectId:"",areaId:""};
  const areaId=(await db.trackingArea.findFirstOrThrow()).id;
  const keys=[key,key+"2"];
  try {
    await db.client.createMany({data:[id,id+"2"].map(id=>({id,companyName:"",contactFirstName:"Test",contactLastName:"Local"}))});
    await db.user.createMany({data:users.map(u=>({...u,firstName:"Test"}))});
    for(const clientKey of keys) await db.trackingProject.create({data:{clientKey,name:"Proyecto",tasks:{create:{
      title:"Nombre privado",areaId,estimatedMinutes:180,loggedMinutes:180,dueDate:new Date(query.date),
      entries:{create:{userId:member.id,workedOn:new Date(query.date),minutes:180,description:"Test"}},
      assignments:{create:[admin,member].map(u=>({userId:u.id}))},
    }}}});
    await assert.rejects(readWorkload(db,key,outsider,query));
    await assert.rejects(readWorkload(db,key,member,{...query,projectId:"otro"}));
    assert.equal((await readWorkload(db,key,admin,query)).rows.length,2);
    const result=await readWorkload(db,key,member,query);
    assert.deepEqual(result.rows.map(r=>r.id),[member.id]);
    const day=result.rows[0].days[result.dates.indexOf(query.date)];
    assert.equal(day.own,180);
    assert.equal(day.other,180);
    assert.equal(Object.keys(day.tasks).length,1);
    assert.ok(!JSON.stringify(result).includes("Nombre privado"));
  } finally {
    await db.trackingTask.deleteMany({where:{project:{clientKey:{in:keys}}}});
    await db.trackingProject.deleteMany({where:{clientKey:{in:keys}}});
    await db.client.deleteMany({where:{id:{in:[id,id+"2"]}}});
    await db.user.deleteMany({where:{id:{in:users.map(u=>u.id)}}});
    await db.$disconnect();
  }
});
