import { getCurrentAdminSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { listPublications, publicationOptions, PublicationError, savePublication } from "@/lib/tracking/publication-repository";

async function handle(request: Request) {
  const actor = await getCurrentAdminSession();
  if (!actor || !prisma) return Response.json({ error: "Inicia sesión." }, { status: 401 });
  try {
    const params = new URL(request.url).searchParams;
    const client = params.get("client") ?? "";
    if (request.method === "POST") {
      if (request.headers.get("x-smartpro") !== "publicaciones" || request.headers.get("sec-fetch-site") === "cross-site")
        return Response.json({ error: "Origen inválido." }, { status: 403 });
      return Response.json(await savePublication(prisma, actor, await request.json()));
    }
    const data = params.has("options") ? await publicationOptions(prisma, actor, client)
      : await listPublications(prisma, actor, params.get("from") ?? "", params.get("to") ?? "", client);
    return Response.json(data, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof PublicationError) return Response.json({ error: error.message }, { status: 400 });
    return Response.json({ error: "No se pudieron procesar las publicaciones. Actualiza e inténtalo nuevamente." }, { status: 500 });
  }
}
export { handle as GET, handle as POST };
