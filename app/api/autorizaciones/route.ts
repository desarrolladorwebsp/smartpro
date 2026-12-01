import { getCurrentAdminSession } from "@/lib/auth";
import { authorizationFailure, authorizationJson, readAuthorizationRequest } from "@/lib/authorizations/http";
import { createAuthorization } from "@/lib/authorizations/repository";

export async function POST(request: Request) {
  const session = await getCurrentAdminSession();
  if (!session) return authorizationJson({ error: "Inicia sesión para crear autorizaciones." }, 401);
  try {
    const id = await createAuthorization(await readAuthorizationRequest(request), session);
    return authorizationJson({ id }, 201);
  } catch (error) {
    return authorizationFailure(error);
  }
}
