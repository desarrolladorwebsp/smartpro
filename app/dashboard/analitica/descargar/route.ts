import { getCurrentAdminSession } from "@/lib/auth";
import { getAnalyticsReport, listAnalyticsSites } from "@/lib/measurement/internal/report-repository";
import { reportCsv } from "@/lib/measurement/internal/summary";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const user = await getCurrentAdminSession();
  if (user?.role !== "ADMIN") return new Response(null, { status: user ? 403 : 401 });
  const params = new URL(request.url).searchParams;
  const days = Number(params.get("days"));
  if (![7, 30, 90].includes(days)) return new Response(null, { status: 400 });
  const site = (await listAnalyticsSites()).find(item => item.id === params.get("site"));
  if (!site) return new Response(null, { status: 404 });
  const { report, since, now } = await getAnalyticsReport(site.id, days);
  return new Response(reportCsv(site.domain, since, now, report), { headers: {
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="analitica-${days}d-${now.toISOString().slice(0, 10)}.csv"`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  } });
}
