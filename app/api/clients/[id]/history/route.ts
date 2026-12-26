import { getCurrentAdminSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { CLIENT_ATTACHMENT_MAX_BYTES,isClientAttachmentMimeType } from "@/lib/clients/attachments";
import { readHistory,saveManual,historyFile,HistoryError } from "@/lib/tracking/history-repository";
import { MaterialError } from "@/lib/tracking/material-repository";

type Context={params:Promise<{id:string}>};
const headers={"Cache-Control":"private, no-store"};
const fail=(error:string,status:number)=>Response.json({error},{headers,status});
async function handle(request:Request,{params}:Context) {
  const actor=await getCurrentAdminSession();
  if(!actor||!prisma) return fail("Inicia sesión.",401);
  const {id}=await params;
  try {
    if(request.method==="POST") {
      if(request.headers.get("x-smartpro-history")!=="1") return fail("Solicitud inválida.",403);
      if(Number(request.headers.get("content-length"))>CLIENT_ATTACHMENT_MAX_BYTES+256*1024) return fail("Máximo 4 MB.",413);
      const form=await request.formData();
      const files=form.getAll("files").filter((f):f is File=>f instanceof File&&!!f.name);
      return Response.json(await saveManual(prisma,id,actor,JSON.parse(String(form.get("action"))),files),{headers});
    }
    const file=new URL(request.url).searchParams.get("file");
    if(!file) return Response.json(await readHistory(prisma,id,actor),{headers});
    const f=await historyFile(prisma,id,actor,file);
    if(!f||!isClientAttachmentMimeType(f.mimeType)) return fail("Archivo no disponible.",404);
    return new Response(new Uint8Array(f.bytes),{headers:{...headers,"Content-Type":f.mimeType,"X-Content-Type-Options":"nosniff",
      "Content-Disposition":"attachment; filename*=UTF-8''"+encodeURIComponent(f.name)}});
  } catch(e) {
    if(e instanceof MaterialError) return fail("Necesitas acceso al proyecto para ver o registrar acciones.",403);
    if(e instanceof HistoryError) return fail(e.message,400);
    if(e instanceof SyntaxError) return fail("Solicitud inválida.",400);
    if((e as {code?:string}).code==="P2002") return fail("La acción ya se guardó o tiene una corrección posterior. Actualiza el historial.",409);
    return fail("No se pudo completar la operación en el historial.",500);
  }
}
export {handle as GET,handle as POST};
