import { getCurrentAdminSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { commercialFilters, commercialPage } from "@/lib/clients/commercial-page";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const actor = await getCurrentAdminSession();
  if (!actor) return new Response(null, { status: 401 });
  if (!prisma) return new Response(null, { status: 503 });
  const { id } = await params;
  const input = commercialFilters.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!input.success) return new Response(null, { status: 400 });
  const business = await prisma.business.findFirst({ where: { id, deletedAt: null }, select: { id: true } });
  if (!business) return new Response(null, { status: 404 });
  return Response.json(await commercialPage(prisma, id, actor, input.data), {
    headers: { "Cache-Control": "private, no-store" },
  });
}
