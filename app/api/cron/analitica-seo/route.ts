import { getPrismaClient } from "@/lib/db";
import { SMARTPRO_SITE } from "@/lib/measurement/internal/contract";
import { runSeoAudit } from "@/lib/measurement/internal/seo-audit";
import type { Prisma } from "@prisma/client";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) return Response.json({ error: "No autorizado" }, { status: 401 });
  const db = getPrismaClient();
  if (!db) return Response.json({ error: "Base no disponible" }, { status: 503 });
  try {
    const site = await db.analyticsSite.findUniqueOrThrow({ where: { id: SMARTPRO_SITE } });
    const auditId = `daily-${site.id}-${new Date().toISOString().slice(0, 10)}`;
    if (await db.analyticsSeoAudit.findUnique({ where: { id: auditId }, select: { id: true } })) return Response.json({ ok: true, alreadyChecked: true });
    const result = await runSeoAudit(site);
    await db.analyticsSeoAudit.createMany({ data: { id: auditId, siteId: site.id, result: result as unknown as Prisma.InputJsonValue }, skipDuplicates: true });
    return Response.json({ ok: true });
  } catch { return Response.json({ error: "No se pudo completar el diagnóstico SEO" }, { status: 503 }); }
}
