import { getCurrentAdminSession } from "@/lib/auth";
import {
  createSaleProjectDelivery, getSaleProjectDeliveries, ProjectDeliveryError, resendSaleProjectDelivery,
} from "@/lib/project-deliveries/repository";
import { PROJECT_DELIVERY_MAX_UPLOAD_BYTES } from "@/lib/project-deliveries/types";

export const runtime = "nodejs";

type Context = { params: Promise<{ id: string }> };

function reply(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

function errorReply(error: unknown) {
  if (error instanceof ProjectDeliveryError) return reply({ error: error.message }, error.status);
  console.error("[smartpro:entregas] No se pudo completar la solicitud.");
  return reply({ error: "No se pudo completar la solicitud de entrega." }, 500);
}

export async function GET(_request: Request, { params }: Context) {
  const session = await getCurrentAdminSession();
  if (!session) return reply({ error: "Inicia sesión para consultar las entregas." }, 401);
  try {
    const dashboard = await getSaleProjectDeliveries((await params).id, session);
    return dashboard ? reply(dashboard) : reply({ error: "Esta venta no tiene entregas disponibles." }, 404);
  } catch (error) {
    return errorReply(error);
  }
}

export async function POST(request: Request, { params }: Context) {
  const session = await getCurrentAdminSession();
  if (!session) return reply({ error: "Inicia sesión para enviar o reenviar entregas." }, 401);
  if (session.role !== "ADMIN") return reply({ error: "Solo un administrador puede enviar o reenviar entregas." }, 403);

  try {
    const { id } = await params;
    const contentType = request.headers.get("content-type")?.toLowerCase() ?? "";
    const contentLength = Number(request.headers.get("content-length"));
    let result: Awaited<ReturnType<typeof createSaleProjectDelivery>>;
    if (contentType.startsWith("application/json")) {
      if (contentLength > 8 * 1024) return reply({ error: "La solicitud es demasiado grande." }, 413);
      const action = await request.json().catch(() => null);
      if (action?.action !== "resend" || typeof action.deliveryId !== "string") {
        return reply({ error: "Selecciona una entrega para reenviar." }, 400);
      }
      result = await resendSaleProjectDelivery(id, action.deliveryId, session);
    } else if (contentType.startsWith("multipart/form-data")) {
      if (contentLength > PROJECT_DELIVERY_MAX_UPLOAD_BYTES + 64 * 1024) {
        return reply({ error: "Los archivos de una entrega no pueden superar 4 MB en total." }, 413);
      }
      const form = await request.formData().catch(() => null);
      const json = form?.get("data");
      const files = form?.getAll("files") ?? [];
      if (typeof json !== "string" || json.length > 32 * 1024 || !files.every((file): file is File => file instanceof File)) {
        return reply({ error: "Revisa los datos y los archivos de la entrega." }, 400);
      }
      let data: unknown;
      try {
        data = JSON.parse(json);
      } catch {
        return reply({ error: "Revisa los datos de la entrega." }, 400);
      }
      result = await createSaleProjectDelivery(id, session, data, files);
    } else {
      return reply({ error: "Envía una solicitud de entrega válida." }, 415);
    }

    if (result.status === "failed") {
      return reply({ ...result, error: result.message ?? "La entrega quedó guardada, pero no se pudo enviar el correo." }, 502);
    }
    if (result.status === "skipped") {
      return reply({ ...result, message: result.message ?? "La entrega no se reenvió. Revisa su estado en el historial." });
    }
    return reply({ ...result, message: "El proveedor de correo aceptó el envío de la entrega." });
  } catch (error) {
    return errorReply(error);
  }
}
