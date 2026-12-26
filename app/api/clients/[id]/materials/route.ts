import { getCurrentAdminSession } from "@/lib/auth";
import { CLIENT_ATTACHMENT_MAX_BYTES, isClientAttachmentMimeType } from "@/lib/clients/attachments";
import { prisma } from "@/lib/db";
import { MaterialError, readMaterialFile, readMaterials, writeMaterial } from "@/lib/tracking/material-repository";

type Context = { params: Promise<{ id: string }> };
const headers = { "Cache-Control": "private, no-store" };
const failure = (error: string, status: number) => Response.json({ error }, { status, headers });

export async function GET(request: Request, { params }: Context) {
  const actor = await getCurrentAdminSession();
  if (!actor || !prisma) return failure("Inicia sesión para ver materiales.", 401);
  const { id } = await params;
  const fileId = new URL(request.url).searchParams.get("file");
  try {
    if (fileId === null) return Response.json(await readMaterials(prisma, id, actor), { headers });
    const item = await readMaterialFile(prisma, id, actor, fileId);
    if (!item?.bytes || !item.fileName || !item.mimeType || !isClientAttachmentMimeType(item.mimeType))
      return failure("Archivo no disponible.", 404);
    const name = encodeURIComponent(item.fileName).replace(/['()*]/g, c => "%" + c.charCodeAt(0).toString(16));
    return new Response(new Uint8Array(item.bytes), { headers: {
      ...headers, "Content-Type": item.mimeType, "Content-Length": String(item.bytes.length),
      "Content-Disposition": "inline; filename*=UTF-8''" + name,
      "X-Content-Type-Options": "nosniff", "Cross-Origin-Resource-Policy": "same-origin",
    } });
  } catch (error) {
    if (error instanceof MaterialError) return failure(error.message, 403);
    return failure("No se pudo consultar el material.", 500);
  }
}

export async function POST(request: Request, { params }: Context) {
  const actor = await getCurrentAdminSession();
  if (!actor || !prisma) return failure("Inicia sesión para guardar materiales.", 401);
  if (request.headers.get("x-smartpro-material") !== "1") return failure("Solicitud inválida.", 403);
  if (Number(request.headers.get("content-length")) > CLIENT_ATTACHMENT_MAX_BYTES + 65536)
    return failure("El archivo no puede superar 4 MB.", 413);
  const form = await request.formData().catch(() => null);
  const [file, ...rest] = form?.getAll("file") ?? [];
  if (!form || rest.length || (file !== undefined && !(file instanceof File))) return failure("Solicitud inválida.", 400);
  try {
    const { id } = await params;
    await writeMaterial(prisma, id, actor, JSON.parse(String(form.get("command"))), file);
    return Response.json({ ok: true }, { headers });
  } catch (error) {
    if (error instanceof MaterialError) return failure(error.message, 400);
    if (error instanceof SyntaxError) return failure("Solicitud inválida.", 400);
    if ((error as { code?: string }).code === "P2002") return failure("Ya existe una categoría con ese nombre.", 409);
    return failure("No se pudo confirmar el cambio. Actualiza la pestaña antes de reintentar.", 500);
  }
}
