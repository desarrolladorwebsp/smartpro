import type { getLeadReport } from "@/lib/sendpulse/report";

type Report = Awaited<ReturnType<typeof getLeadReport>>;
const percentage = new Intl.NumberFormat("es-CL", { style: "percent", maximumFractionDigits: 1 });
const monthName = new Intl.DateTimeFormat("es-CL", { month: "short", timeZone: "UTC" });

export function SendpulseReport({ report, period }: { report: Report | null; period: string }) {
  if (!report) return <p role="status" className="p-4 text-sm text-muted">No se pudieron cargar los indicadores de SendPulse.</p>;
  const peak = Math.max(1, ...report.months.map(month => month.count));
  const metrics = [
    ["Leads recibidos", report.total, "text-primary"],
    ["Pendientes de gestionar", report.pending, report.pending ? "text-amber-800" : "text-navy"],
    ["Leads cotizados", report.quoted, "text-navy"],
    ["Clientes convertidos", report.converted, "text-emerald-800"],
  ] as const;
  return (
    <div className="p-4">
      <h2 className="text-base font-bold tracking-tight text-navy">SendPulse · {period}</h2>
      <dl className="mt-3 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-violet-100 bg-violet-100">
        {metrics.map(([label, value, color], i) => (
          <div key={label} className="flex flex-col bg-white p-3">
            <dt className="mb-1 text-xs font-semibold text-navy sm:text-sm">{label}</dt>
            <dd className={`mt-auto flex flex-wrap items-baseline gap-x-2 text-2xl font-bold tabular-nums ${color}`}>
              {value.toLocaleString("es-CL")}
              {i === 3 && report.conversion !== null && <span className="text-sm">{percentage.format(report.conversion)}</span>}
            </dd>
          </div>
        ))}
      </dl>
      <figure className="mt-5">
        <figcaption className="text-sm font-semibold text-navy">Leads recibidos por mes</figcaption>
        <ol className="mt-3 grid grid-cols-6 gap-2">
          {report.months.map(({ key, count }, i) => (
            <li key={key} className="min-w-0 text-center text-xs tabular-nums" aria-label={`${key}, ${count} leads`}>
              <div className="flex h-28 flex-col items-center justify-end gap-1 border-b border-violet-100">
                <strong className="text-navy">{count.toLocaleString("es-CL")}</strong>
                <span className={`w-3/4 max-w-10 rounded-t-md ${i === 5 ? "bg-primary" : "bg-violet-300"}`}
                  style={{ height: count ? Math.max(3, 84 * count / peak) : 0 }} />
              </div>
              <span className="mt-1 block text-muted">{monthName.format(new Date(key + "-01T00:00:00Z"))}</span>
            </li>
          ))}
        </ol>
        <p className="mt-3 text-xs text-muted">
          {report.growth === null ? "Sin base para comparar con el mes anterior" :
            <><strong className="text-navy">{report.growth > 0 ? "+" : ""}{percentage.format(report.growth)}</strong> frente al mes anterior</>}
          {report.days !== null && ` · hasta el día ${report.days} de ambos meses`}
        </p>
      </figure>
      <details className="mt-3 border-t border-violet-100 pt-3 text-xs leading-relaxed text-muted">
        <summary className="cursor-pointer font-semibold text-primary">Cómo se calculan los indicadores</summary>
        <p className="mt-2">Cada ficha nueva de SendPulse se cuenta una vez en su mes de ingreso, incluso si se archiva. El historial solo incluye altas identificables en el CRM.</p>
        <p className="mt-2">Quedan pendientes las fichas visibles y sin archivar en SendPulse o Nuevo sin contacto inicial, cotización enviada ni venta registrada.</p>
        <p className="mt-2">De las fichas del mes, se cuentan las que recibieron una cotización y las que tienen una venta vigente hasta hoy, aunque haya ocurrido después del mes seleccionado. La conversión divide los clientes con venta por los leads recibidos.</p>
      </details>
    </div>
  );
}
