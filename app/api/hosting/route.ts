import { getCurrentAdminSession } from "@/lib/auth";
import { HostingError, hostingWrite, saveHosting } from "@/lib/hosting/repository";

const headers = { "Cache-Control": "private, no-store" };

export async function POST(request: Request) {
  const session = await getCurrentAdminSession();
  if (!session) return Response.json({ error: "Inicia sesión para administrar Hosting." }, { status: 401, headers });

  const input = hostingWrite.safeParse(await request.json().catch(() => null));
  if (!input.success) {
    return Response.json({ error: "Revisa los datos ingresados antes de guardar." }, { status: 400, headers });
  }

  try {
    const result = await saveHosting(input.data, session);
    return Response.json(result, { status: input.data.version ? 200 : 201, headers });
  } catch (error) {
    if (error instanceof HostingError) return Response.json({ error: error.message }, { status: error.status, headers });
    console.error("[smartpro:hosting:save]", error);
    return Response.json({ error: "No se pudieron guardar los cambios de Hosting." }, { status: 500, headers });
  }
}
