import { getCurrentAdminSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { readTaskEntries } from "@/lib/tracking/repository";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const actor = await getCurrentAdminSession();
  if (!actor) return new Response(null, { status: 401 });
  if (!prisma) return new Response(null, { status: 503 });
  const task = new URL(request.url).searchParams.get("task");
  if (!task || task.length > 191) return new Response(null, { status: 400 });
  const entries = await readTaskEntries(prisma, (await params).id, actor, task);
  if (!entries) return new Response(null, { status: 404 });
  return Response.json(entries, { headers: { "Cache-Control": "private, no-store" } });
}
