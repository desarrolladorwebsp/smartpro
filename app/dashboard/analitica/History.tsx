import { analyticsDb } from "@/lib/measurement/external/connections";
import { chileDay } from "@/lib/measurement/external/contract";
import Link from "next/link";
const fmt = new Intl.NumberFormat("es-CL");
function monthLabel(key: string) {
  return new Date(key + "-01T12:00:00Z").toLocaleDateString("es-CL", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}
export async function History({ siteId }: { siteId: string }) {
  const totals = await analyticsDb().analyticsDailyTotal.findMany({ where: { siteId }, orderBy: { day: "desc" } });
  const months = new Map<string, Record<string, number>>();
  for (const row of totals) {
    const key = row.day.slice(0, 7);
    const item = months.get(key) ?? {};
    item[row.name] = (item[row.name] ?? 0) + row.count;
    if (row.name === "purchase") item.revenue = (item.revenue ?? 0) + row.total;
    months.set(key, item);
  }
  return (
    <section className="rounded-2xl border border-border bg-white p-5">
      <div className="flex flex-wrap justify-between gap-2">
        <h2 className="font-bold">Historial mensual</h2>
        {months.size > 0 && (
          <a
            className="text-sm font-semibold text-primary"
            download
            href={"/dashboard/analitica/descargar?history=1&site=" + siteId}
          >
            Descargar historial diario
          </a>
        )}
        <Link className="text-sm font-semibold text-primary" href="/dashboard/apis/analitica">
          Administrar sitios
        </Link>
      </div>
      <p className="mt-1 text-xs text-muted">
        Eventos recibidos en horario de Chile. Solo se muestran meses con registros. Los totales se conservan
        cuando vence el detalle.
      </p>
      {!months.size ? (
        <p className="mt-4 text-sm">Esperando la primera medición.</p>
      ) : (
        <div className="mt-3 overflow-auto">
          <table className="w-full whitespace-nowrap text-right text-sm">
            <thead>
              <tr>
                {[
                  "Mes",
                  "Vistas",
                  "Clics",
                  "Inicios de formulario",
                  "Envíos",
                  "Leads",
                  "Reservas",
                  "Compras",
                  "Ingresos CLP",
                ].map((title) => (
                  <th key={title} className="p-2 first:text-left">
                    {title}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Array.from(months, ([key, item]) => (
                <tr key={key} className="border-t border-border">
                  <td className="p-2 text-left capitalize">
                    {monthLabel(key)}
                    {key === chileDay(new Date()).slice(0, 7) ? " (en curso)" : ""}
                  </td>
                  {[
                    item.page_view,
                    (item.click || 0) + (item.quote_click || 0) + (item.contact_click || 0) + (item.schedule_click || 0),
                    item.form_start,
                    item.form_submitted,
                    item.lead,
                    item.booking,
                    item.purchase,
                    item.revenue,
                  ].map((v, i) => (
                    <td key={i} className="p-2">
                      {fmt.format(v || 0)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
