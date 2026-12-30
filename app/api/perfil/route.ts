import { getCurrentAdminSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { ProfileError, readProfile, updateProfile } from "@/lib/executives/profile";

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
function failure(e: unknown) {
  return e instanceof ProfileError ? json({ error: e.message }, e.status)
    : json({ error: "No se pudo acceder al perfil. Inténtalo nuevamente." }, 500);
}

export async function GET(request: Request) {
  const actor = await getCurrentAdminSession();
  if (!actor || !prisma) return json({ error: "Vuelve a iniciar sesión." }, 401);
  try {
    return json(await readProfile(prisma, actor, new URL(request.url).searchParams.get("id") ?? actor.id));
  } catch (e) { return failure(e); }
}

export async function POST(request: Request) {
  const actor = await getCurrentAdminSession();
  if (!actor || !prisma) return json({ error: "Vuelve a iniciar sesión." }, 401);
  if (request.headers.get("x-smartpro-profile") !== "1" || request.headers.get("sec-fetch-site") === "cross-site") {
    return json({ error: "Solicitud no autorizada." }, 403);
  }
  const length = Number(request.headers.get("content-length"));
  if (!length || length > 4_100_000) return json({ error: "Elige una foto de hasta 4 MB." }, 413);
  try {
    await updateProfile(prisma, actor, await request.formData());
    return json({ ok: true });
  } catch (e) { return failure(e); }
}
