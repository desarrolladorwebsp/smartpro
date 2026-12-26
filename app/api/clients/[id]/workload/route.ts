import { z } from "zod";
import { getCurrentAdminSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { MaterialError } from "@/lib/tracking/material-repository";
import { readWorkload } from "@/lib/tracking/workload-repository";

const schema=z.object({
  date:z.iso.date().refine(d=>d>="1001-01-01" && d<="9997-12-31"),
  period:z.enum(["Día","Semana","Mes"]),
  projectId:z.string().max(191).default(""),areaId:z.string().max(32).default(""),
});
const headers={"Cache-Control":"private, no-store"};
export async function GET(request:Request,{params}:{params:Promise<{id:string}>}) {
  const actor=await getCurrentAdminSession();
  if(!actor || !prisma) return Response.json({error:"Inicia sesión para ver la carga."},{status:401,headers});
  const query=schema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if(!query.success) return Response.json({error:"Período inválido."},{status:400,headers});
  try {
    return Response.json(await readWorkload(prisma,(await params).id,actor,query.data),{headers});
  } catch(e) {
    if(e instanceof MaterialError) return Response.json({error:"Sin acceso al proyecto."},{status:403,headers});
    return Response.json({error:"No se pudo consultar la carga."},{status:500,headers});
  }
}
