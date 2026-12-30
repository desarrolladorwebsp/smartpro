import { getCurrentAdminSession } from "@/lib/auth";
import { analyticsDb } from "@/lib/measurement/external/connections";
import { createKit } from "@/lib/measurement/external/kit";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  const session = await getCurrentAdminSession();
  if (session?.role !== "ADMIN") return new Response(null, { status: session ? 403 : 401 });
  const url = new URL(request.url);
  const siteId = url.searchParams.get("site") ?? "";
  const link = await analyticsDb().analyticsConnection.findUnique({ where: { siteId }, include: { site: true } });
  if (!link) return new Response(null, { status: 404 });
  const base =
    process.env.NODE_ENV === "development" ? "http://127.0.0.1:" + (url.port || "3000") : "https://smartpro.cl";
  const bytes = await createKit(link.site.domain, link.goal, base);
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": 'attachment; filename="smartpro-' + link.site.domain + '.zip"',
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
