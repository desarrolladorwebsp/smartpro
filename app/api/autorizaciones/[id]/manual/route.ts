import { getCurrentAdminSession } from "@/lib/auth";
import { authorizationFailure, authorizationJson } from "@/lib/authorizations/http";
import { getAuthorizationForStaff, saveManualAuthorizationPdf } from "@/lib/authorizations/repository";
import { CLIENT_ATTACHMENT_MAX_BYTES } from "@/lib/clients/attachments";

export const runtime = "nodejs";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getCurrentAdminSession();
  if (!session) return authorizationJson({ error: "Inicia sesión para adjuntar el PDF firmado." }, 401);

  try {
    const authorization = await getAuthorizationForStaff((await params).id, session);
    if (Number(request.headers.get("content-length")) > CLIENT_ATTACHMENT_MAX_BYTES + 64 * 1024) {
      return authorizationJson({ error: "El PDF no puede superar 4 MB." }, 413);
    }
    const form = await request.formData().catch(() => null);
    const [file, ...rest] = form?.getAll("file") ?? [];
    if (!(file instanceof File) || rest.length) {
      return authorizationJson({ error: "Selecciona un PDF firmado para adjuntar." }, 400);
    }

    await saveManualAuthorizationPdf(authorization, file, session.email);
    return authorizationJson({ ok: true });
  } catch (error) {
    return authorizationFailure(error);
  }
}
