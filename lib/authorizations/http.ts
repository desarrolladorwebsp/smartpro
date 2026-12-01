import { AuthorizationError } from "./repository";

export const authorizationHeaders = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };

export function authorizationJson(body: object, status = 200) {
  return Response.json(body, { status, headers: authorizationHeaders });
}

export function authorizationFailure(error: unknown) {
  if (error instanceof AuthorizationError) return authorizationJson({ error: error.message }, error.status);
  console.error("[smartpro:autorizaciones] Error de operación", error instanceof Error ? error.name : "unknown");
  return authorizationJson({ error: "No se pudo completar la operación. Vuelve a intentarlo." }, 500);
}

export async function readAuthorizationRequest(request: Request) {
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    throw new AuthorizationError("Formato de solicitud inválido.", 415);
  }
  const value = await request.json().catch(() => null);
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new AuthorizationError("Solicitud inválida.");
  }
  return value as Record<string, unknown>;
}
