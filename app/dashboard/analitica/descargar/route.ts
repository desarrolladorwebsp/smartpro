import { analyticsDb } from "@/lib/measurement/external/connections";
import { getCurrentAdminSession } from "@/lib/auth";
import { getAnalyticsReport, listAnalyticsSites } from "@/lib/measurement/internal/report-repository";
import { reportCsv } from "@/lib/measurement/internal/summary";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const user = await getCurrentAdminSession();
  if (user?.role !== "ADMIN") return new Response(null, { status: user ? 403 : 401 });
  const params = new URL(request.url).searchParams;
  const days = Number(params.get("days"));
  const site = (await listAnalyticsSites()).find((item) => item.id === params.get("site"));
  if (!site) return new Response(null, { status: 404 });
  if (params.get("history") === "1" && site.id !== "smartpro") {
    const rows = await analyticsDb().analyticsDailyTotal.findMany({
      where: { siteId: site.id },
      orderBy: [{ day: "asc" }, { name: "asc" }],
    });
    const lines = ["Fecha Chile;Evento;Cantidad;Segundos visibles;Ingresos CLP"];
    for (const row of rows) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(row.day) || !/^[a-z_]+$/.test(row.name)) continue;
      lines.push(
        [
          row.day,
          row.name,
          row.count,
          row.name === "visible_time" ? row.total : "",
          row.name === "purchase" ? row.total : "",
        ].join(";"),
      );
    }
    return new Response("\uFEFF" + lines.join("\r\n"), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="historial-analitica.csv"',
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }
  if (![7, 30, 90].includes(days)) return new Response(null, { status: 400 });
  const { report, since, now } = await getAnalyticsReport(site.id, days);
  return new Response(reportCsv(site.domain, since, now, report), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="analitica-${days}d-${now.toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
