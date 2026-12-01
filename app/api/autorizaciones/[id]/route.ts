import { getCurrentAdminSession } from "@/lib/auth";
import { authorizationFailure, authorizationJson, readAuthorizationRequest } from "@/lib/authorizations/http";
import { cancelAuthorization, getAuthorizationForStaff, inviteAuthorizationSigner, sendAuthorizationReceipts } from "@/lib/authorizations/repository";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getCurrentAdminSession();
  if (!session) return authorizationJson({ error: "Inicia sesión para gestionar autorizaciones." }, 401);
  try {
    const { action } = await readAuthorizationRequest(request);
    const authorization = await getAuthorizationForStaff((await params).id, session);
    if (action === "send") {
      const sent = await inviteAuthorizationSigner(authorization);
      return sent ? authorizationJson({ ok: true }) : authorizationJson({ error: "El correo no se pudo enviar. Puedes reintentarlo desde esta vista." }, 502);
    }
    if (action === "receipts") {
      const sent = await sendAuthorizationReceipts(authorization);
      return sent ? authorizationJson({ ok: true }) : authorizationJson({ error: "Hay copias pendientes de envío. Puedes volver a intentarlo." }, 502);
    }
    if (action === "cancel") {
      await cancelAuthorization(authorization);
      return authorizationJson({ ok: true });
    }
    return authorizationJson({ error: "Acción inválida." }, 400);
  } catch (error) {
    return authorizationFailure(error);
  }
}
