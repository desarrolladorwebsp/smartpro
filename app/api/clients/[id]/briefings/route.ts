import { getCurrentAdminSession } from "@/lib/auth";
import { CLIENT_ATTACHMENT_MAX_BYTES, isClientAttachmentMimeType } from "@/lib/clients/attachments";
import { prisma } from "@/lib/db";
import { BriefError, readBriefFile, readBriefs, saveBrief } from "@/lib/tracking/briefing-repository";
import { MaterialError } from "@/lib/tracking/material-repository";

type Context = { params: Promise<{ id: string }> };
const headers = { "Cache-Control": "private, no-store" };
const fail = (error: string, status: number) => Response.json({ error }, { status, headers });
function failure(error: unknown) {
  if (error instanceof MaterialError) return fail("Necesitas pertenecer a un proyecto del cliente para acceder a Briefings.", 403);
  if (error instanceof BriefError) return fail(error.message, 400);
  if (error instanceof SyntaxError) return fail("Solicitud inválida.", 400);
  const code = (error as { code?: string }).code;
  if (code === "P2002" || code === "P2025") return fail("La reunión ya se registró o cambió. Actualiza la ficha.", 409);
  console.error("[briefings]", code);
  return fail("No se pudo confirmar la operación. Actualiza la ficha.", 500);
}
export async function GET(request: Request, { params }: Context) {
  const actor = await getCurrentAdminSession();
  if (!actor || !prisma) return fail("Inicia sesión para consultar reuniones.", 401);
  const { id } = await params;
  try {
    const file = new URL(request.url).searchParams.get("file");
    if (!file) return Response.json(await readBriefs(prisma, id, actor), { headers });
    const item = await readBriefFile(prisma, id, actor, file);
    if (!item || !isClientAttachmentMimeType(item.mimeType)) return fail("Archivo no disponible.", 404);
    return new Response(new Uint8Array(item.bytes), { headers: {
      ...headers, "Content-Type": item.mimeType, "Content-Disposition": "inline; filename*=UTF-8''" + encodeURIComponent(item.fileName),
      "X-Content-Type-Options": "nosniff", "Cross-Origin-Resource-Policy": "same-origin",
    } });
  } catch (e) { return failure(e); }
}
export async function POST(request: Request, { params }: Context) {
  const actor = await getCurrentAdminSession();
  if (!actor || !prisma) return fail("Inicia sesión para guardar reuniones.", 401);
  if (request.headers.get("x-smartpro-briefing") !== "1") return fail("Solicitud inválida.", 403);
  if (Number(request.headers.get("content-length")) > CLIENT_ATTACHMENT_MAX_BYTES + 256 * 1024)
    return fail("Los adjuntos no pueden superar 4 MB en total.", 413);
  try {
    const form = await request.formData();
    const files = form.getAll("files").filter((f): f is File => f instanceof File && !!f.name);
    if (files.length > 10 || files.reduce((n,f) => n + f.size, 0) > CLIENT_ATTACHMENT_MAX_BYTES)
      return fail("Adjunta hasta 10 archivos y 4 MB por envío.", 413);
    const result = await saveBrief(prisma, (await params).id, actor, JSON.parse(String(form.get("brief"))), files);
    return Response.json(result, { headers });
  } catch (e) { return failure(e); }
}
