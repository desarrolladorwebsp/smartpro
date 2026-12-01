import { authorizationFailure, authorizationJson, readAuthorizationRequest } from "@/lib/authorizations/http";
import { inspectAuthorizationInvitation, issueAuthorizationCode, signAuthorization } from "@/lib/authorizations/repository";

export async function POST(request: Request) {
  try {
    const { action, token, code, accepted } = await readAuthorizationRequest(request);
    if (action === "review") return authorizationJson(await inspectAuthorizationInvitation(token));
    if (action === "code") {
      await issueAuthorizationCode(token);
      return authorizationJson({ ok: true });
    }
    if (action === "sign") {
      await signAuthorization(token, code, accepted);
      return authorizationJson({ ok: true });
    }
    return authorizationJson({ error: "Acción inválida." }, 400);
  } catch (error) {
    return authorizationFailure(error);
  }
}
