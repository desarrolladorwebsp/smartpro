"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireAdminRole } from "@/lib/auth";
import { getPrismaClient } from "@/lib/db";
import { SMARTPRO_SITE } from "@/lib/measurement/internal/contract";
import { runSeoAudit } from "@/lib/measurement/internal/seo-audit";
import type { Prisma } from "@prisma/client";

export async function refreshSeoAudit(form: FormData) {
  await requireAdminRole();
  const siteId = form.get("site");
  const days = ["7", "30", "90"].includes(String(form.get("days"))) ? String(form.get("days")) : "30";
  if (siteId !== SMARTPRO_SITE) redirect("/dashboard/analitica");
  const query = new URLSearchParams({ site: SMARTPRO_SITE, days });
  try {
    const db = getPrismaClient();
    if (!db) throw new Error("Base de datos no disponible");
    const site = await db.analyticsSite.findUniqueOrThrow({ where: { id: SMARTPRO_SITE } });
    const result = await runSeoAudit(site);
    await db.analyticsSeoAudit.create({ data: { siteId: site.id, result: result as unknown as Prisma.InputJsonValue } });
    query.set("audit", "ok");
  } catch {
    query.set("audit", "error");
  }
  revalidatePath("/dashboard/analitica");
  redirect(`/dashboard/analitica?${query}`);
}
