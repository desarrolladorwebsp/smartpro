import { isClientAttachmentMimeType } from "@/lib/clients/attachments";
import {
  confirmPublicProjectDelivery,
  getPublicProjectDelivery,
  getPublicProjectDeliveryFile,
} from "@/lib/project-deliveries/repository";

export const runtime = "nodejs";

const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };

function json(body: object, status = 200) {
  return Response.json(body, { status, headers });
}

function unavailable() {
  return json({ error: "El enlace de entrega venció o ya no está disponible. Solicita un nuevo correo a la agencia." }, 404);
}

export async function POST(request: Request) {
  if (request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json") {
    return json({ error: "La solicitud debe estar en formato JSON." }, 415);
  }

  const input: unknown = await request.json().catch(() => null);
  if (!input || typeof input !== "object" || !("token" in input) || !("action" in input) ||
      typeof input.token !== "string" || !input.token || input.token.length > 512) {
    return unavailable();
  }

  try {
    if (input.action === "review") {
      const delivery = await getPublicProjectDelivery(input.token);
      return delivery ? json({ delivery }) : unavailable();
    }
    if (input.action === "confirm") {
      const receipt = await confirmPublicProjectDelivery(input.token);
      return receipt ? json(receipt) : unavailable();
    }
    if (input.action === "download" && "attachmentId" in input && typeof input.attachmentId === "string" &&
        input.attachmentId.length > 0 && input.attachmentId.length <= 191) {
      const file = await getPublicProjectDeliveryFile(input.token, input.attachmentId);
      if (!file || !isClientAttachmentMimeType(file.mimeType)) {
        return json({ error: "El archivo no está disponible." }, 404);
      }

      const fallbackName = file.name.replace(/[^a-zA-Z0-9._ -]/g, "_") || "documento";
      const encodedName = encodeURIComponent(file.name).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16)}`);
      return new Response(new Uint8Array(file.content), {
        headers: {
          ...headers,
          "Content-Type": file.mimeType,
          "Content-Length": String(file.content.byteLength),
          "Content-Disposition": `attachment; filename="${fallbackName}"; filename*=UTF-8''${encodedName}`,
          "Cross-Origin-Resource-Policy": "same-origin",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
    return json({ error: "La acción solicitada no es válida." }, 400);
  } catch (cause) {
    console.error("[smartpro:entregas] Error en la recepción", cause instanceof Error ? cause.name : "unknown");
    return json({ error: "No se pudo completar la solicitud. Vuelve a intentarlo." }, 500);
  }
}
