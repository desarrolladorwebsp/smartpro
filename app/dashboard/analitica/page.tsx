import { History } from "./History";
import { Suspense } from "react";
import { Activity, ArrowDownRight, ClipboardList, Eye, FileQuestion, Globe, Link2, MousePointerClick, ShoppingCart, TrendingUp, Users } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { AnalyticsAuditButton } from "@/components/admin/AnalyticsAuditButton";
import { DashboardPageHeader } from "@/components/admin/DashboardPageHeader";
import { requireAdminRole } from "@/lib/auth";
import { getAnalyticsReport, listAnalyticsSites } from "@/lib/measurement/internal/report-repository";
import type { SeoAuditResult } from "@/lib/measurement/internal/seo-audit";
import { commerceSteps, formOutcomes, formSteps } from "@/lib/measurement/internal/summary";
import { refreshSeoAudit } from "./actions";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const metadata = { title: "Analítica web" };
const cardStyle = "min-w-0 rounded-2xl border border-border/80 bg-white p-5 shadow-[0_8px_32px_rgba(31,29,61,0.035)]";
const number = (value: number | null | undefined) => value == null ? "—" : new Intl.NumberFormat("es-CL").format(value);
const percent = (value: number | null | undefined) => value == null ? "—" : `${number(Math.round(value * 10) / 10)}%`;
const money = (value: number) => new Intl.NumberFormat("es-CL", { style: "currency", currency: "CLP" }).format(value);
const dateTime = (value: Date) => new Intl.DateTimeFormat("es-CL", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Santiago" }).format(value);
const channelNames: Record<string, string> = { organic: "Orgánico", paid: "Pago", social: "Redes sociales", email: "Correo", referral: "Referencias", direct: "Directo", unknown: "Desconocido" };

type Card = { title: string; value: string; detail: string; icon: LucideIcon; tone?: "default" | "warning" };

function MetricCard({ title, value, detail, icon: Icon, tone }: Card) {
  return <article className={`${cardStyle} flex min-h-[146px] flex-col`}>
    <div className="flex items-start justify-between gap-3">
      <h3 className="text-sm font-semibold text-muted">{title}</h3>
      <span className={`inline-flex size-9 shrink-0 items-center justify-center rounded-xl ${tone === "warning" ? "bg-amber-50 text-amber-700" : "bg-violet-50 text-primary"}`}><Icon size={18} strokeWidth={1.8} /></span>
    </div>
    <p className="mt-3 text-3xl font-bold tracking-[-0.055em] text-foreground tabular-nums">{value}</p>
    <p className="mt-2 text-xs leading-5 text-muted">{detail}</p>
  </article>;
}

function MetricGroup({ title, cards }: { title: string; cards: Card[] }) {
  return <section className="space-y-3" aria-label={title}>
    <h2 className="text-base font-bold text-foreground">{title}</h2>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{cards.map(card => <MetricCard key={card.title} {...card} />)}</div>
  </section>;
}

function Empty({ children }: { children: React.ReactNode }) { return <p className="rounded-xl border border-dashed border-border bg-soft-background/40 px-4 py-6 text-center text-sm text-muted">{children}</p>; }

function Table({ headers, rows }: { headers: string[]; rows: React.ReactNode[][] }) {
  if (!rows.length) return <Empty>Sin registros en el periodo seleccionado.</Empty>;
  return <div className="overflow-x-auto"><table className="w-full min-w-[260px] text-left text-sm">
    <thead className="border-b border-border text-xs text-muted"><tr>{headers.map(label => <th key={label} scope="col" className="px-2 py-3 font-semibold">{label}</th>)}</tr></thead>
    <tbody className="divide-y divide-border/70">{rows.map((cells, row) => <tr key={row}>{cells.map((cell, col) => <td key={col} className="break-words px-2 py-3 text-foreground">{cell}</td>)}</tr>)}</tbody>
  </table></div>;
}

function Panel({ title, children, subtitle }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return <section className={cardStyle}><h2 className="text-base font-bold text-foreground">{title}</h2>{subtitle && <p className="mt-1 text-xs text-muted">{subtitle}</p>}<div className="mt-4">{children}</div></section>;
}

function BarList({ data, total }: { data: { label: string; count: number }[]; total: number }) {
  return data.length ? <div className="space-y-3">{data.map(item => <div key={item.label} className="space-y-1.5">
    <div className="flex items-baseline justify-between gap-2 text-sm"><span className="truncate font-medium text-foreground">{item.label}</span><span className="shrink-0 font-semibold tabular-nums">{number(item.count)} <span className="text-xs font-normal text-muted">{percent(total ? item.count * 100 / total : 0)}</span></span></div>
    <div className="h-2 overflow-hidden rounded-full bg-violet-50"><div className="h-full rounded-full bg-gradient-to-r from-primary to-magenta" style={{ width: `${total ? Math.min(100, item.count * 100 / total) : 0}%` }} /></div>
  </div>)}</div> : <Empty>Aún no hay visitas medidas.</Empty>;
}

function AuditPanel({ audit, history, siteId, days, notice }: { audit: { checkedAt: Date; result: unknown } | null; history: { checkedAt: Date; result: unknown }[]; siteId: string; days: number; notice?: string }) {
  const result = audit?.result as SeoAuditResult | undefined;
  return <section className={cardStyle}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="text-base font-bold text-foreground">Diagnóstico técnico SEO</h2><p className="mt-1 text-xs text-muted">{audit ? `Última revisión ${dateTime(audit.checkedAt)}` : "Todavía no se ha ejecutado el diagnóstico."}</p></div>
      {siteId === "smartpro" && <form action={refreshSeoAudit}><input type="hidden" name="site" value={siteId}/><input type="hidden" name="days" value={days}/><AnalyticsAuditButton/></form>}
    </div>
    {notice === "ok" && <p role="status" className="mt-3 text-sm font-medium text-emerald-700">Diagnóstico guardado correctamente.</p>}
    {notice === "error" && <p role="alert" className="mt-3 text-sm text-red-700">No se pudo guardar el diagnóstico. Puedes volver a intentarlo.</p>}
    {!result || !Array.isArray(result.pages) ? <div className="mt-4"><Empty>Ejecuta el diagnóstico para comprobar enlaces internos, robots.txt, sitemap y señales técnicas de indexabilidad.</Empty></div> : <div className="mt-4 space-y-4">
      <div className="flex flex-wrap gap-2 text-xs"><span className={`rounded-full px-3 py-1.5 ${result.robotsOk ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"}`}>robots.txt {result.robotsOk ? "disponible" : "requiere revisión"}</span><span className={`rounded-full px-3 py-1.5 ${result.sitemapOk ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"}`}>Sitemap {result.sitemapOk ? "disponible" : "requiere revisión"}</span><span className="rounded-full bg-violet-50 px-3 py-1.5 text-primary">{number(result.checkedLinks)} enlaces comprobados</span></div>
      {result.issues.length > 0 && <ul className="space-y-1 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{result.issues.map(issue => <li key={issue}>{issue}</li>)}</ul>}
      <Table headers={["Página", "HTTP", "Indexabilidad técnica"]} rows={result.pages.map(page => [page.path, number(page.status), page.issues.length ? <span key="issues" className="text-amber-800">{page.issues.join(" · ")}</span> : <span key="ok" className="font-semibold text-emerald-700">Apta</span>])}/>
      <h3 className="text-sm font-semibold">Enlaces internos con error</h3><Table headers={["Destino", "HTTP", "Encontrado en"]} rows={result.broken.map(link => [link.path, link.status, link.from.join(", ")])}/>
      {(result.unavailable > 0 || result.truncated) && <p className="text-xs text-muted">{result.unavailable} enlaces sin un resultado concluyente. {result.truncated ? "La exploración se limita a 60 páginas y 60 enlaces por revisión." : ""}</p>}
      <h3 className="text-sm font-semibold">Historial de revisiones del periodo</h3>
      <Table headers={["Fecha", "Enlaces con error", "Páginas aptas del sitemap"]} rows={history.flatMap(item => {
        const snapshot = item.result as SeoAuditResult;
        return snapshot && Array.isArray(snapshot.broken) ? [[dateTime(item.checkedAt), number(snapshot.broken.length), `${number(snapshot.indexableCount)}/${number(snapshot.sitemapCount)}`]] : [];
      })}/>
      <p className="text-xs text-muted">La indexabilidad técnica comprueba señales del sitio. La indexación efectiva en Google se consulta mediante Search Console.</p>
    </div>}
  </section>;
}

export default function AnalyticsPage({ searchParams }: { searchParams: Promise<{ site?: string; days?: string; audit?: string }> }) {
  return <Suspense fallback={<div className="rounded-2xl border border-border bg-white p-8 text-sm text-muted">Cargando analítica web…</div>}><AnalyticsContent searchParams={searchParams}/></Suspense>;
}

async function AnalyticsContent({ searchParams }: { searchParams: Promise<{ site?: string; days?: string; audit?: string }> }) {
  await requireAdminRole();
  const params = await searchParams;
  const days = [7, 30, 90].includes(Number(params.days)) ? Number(params.days) : 30;
  let sites: Awaited<ReturnType<typeof listAnalyticsSites>> = [];
  let data: Awaited<ReturnType<typeof getAnalyticsReport>> | null = null;
  try {
    sites = await listAnalyticsSites();
    const site = sites.find(item => item.id === params.site) ?? sites.find(item => item.id === "smartpro") ?? sites[0];
    if (site) data = await getAnalyticsReport(site.id, days);
  } catch {
    return <><DashboardPageHeader icon="analitica" eyebrow="Marketing y SEO" title="Analítica web"/><Empty>No se pudo consultar la base de datos de analítica. Intenta volver a cargar.</Empty></>;
  }
  const site = sites.find(item => item.id === params.site) ?? sites.find(item => item.id === "smartpro") ?? sites[0];
  if (!site || !data) return <><DashboardPageHeader icon="analitica" eyebrow="Marketing y SEO" title="Analítica web"/><Empty>Todavía no hay sitios configurados para medir.</Empty></>;
  const { report: r, audit, auditHistory, since, now } = data;
  const seo = audit?.result as SeoAuditResult | undefined;
  const validSeo = seo && Array.isArray(seo.pages) ? seo : undefined;
  const sampledVitals = r.vitalDetails.filter(metric => metric.samples > 0);
  const goodVitals = sampledVitals.filter(({ metric, p75 }) => p75 != null && (metric === "LCP" ? p75 <= 2500 : metric === "INP" ? p75 <= 200 : p75 <= 0.1)).length;
  const views = r.totalViews;
  const vitalValue = (metric: string, value: number | null) => value === null ? "—" : metric === "CLS" ? new Intl.NumberFormat("es-CL", { maximumFractionDigits: 3 }).format(value) : `${number(Math.round(value))} ms`;
  return <div className="space-y-6 pb-8">
    <DashboardPageHeader icon="analitica" eyebrow="Marketing y SEO" title="Analítica web"/>
    <section className={`${cardStyle} flex flex-wrap items-center justify-between gap-4`}>
      <div><h2 className="text-lg font-bold text-foreground">{site.name} <span className="ml-2 inline-block max-w-full break-all rounded-full bg-violet-50 px-2.5 py-1 text-xs font-semibold text-primary">{site.domain}</span></h2><p className="mt-1 text-xs text-muted">Datos propios · {new Intl.DateTimeFormat("es-CL", { dateStyle: "medium", timeZone: "America/Santiago" }).format(since)} – {new Intl.DateTimeFormat("es-CL", { dateStyle: "medium", timeZone: "America/Santiago" }).format(now)}</p></div>
      <form method="GET" action="/dashboard/analitica" className="flex min-w-0 max-w-full flex-wrap items-end gap-2"><label className="flex min-w-0 max-w-full flex-col gap-1 text-xs font-semibold text-muted">Sitio web<select name="site" defaultValue={site.id} className="h-10 w-full min-w-0 max-w-full rounded-lg border border-border bg-white px-3 text-sm text-foreground">{sites.map(item => <option key={item.id} value={item.id}>{item.name} · {item.domain}</option>)}</select></label><label className="flex flex-col gap-1 text-xs font-semibold text-muted">Periodo<select name="days" defaultValue={days} className="h-10 rounded-lg border border-border bg-white px-3 text-sm text-foreground"><option value={7}>Últimos 7 días</option><option value={30}>Últimos 30 días</option><option value={90}>Últimos 90 días</option></select></label><button type="submit" className="h-10 rounded-full bg-primary px-4 text-sm font-semibold text-white">Aplicar</button>
        <a className="inline-flex h-10 items-center rounded-full border border-border px-4 text-sm font-semibold hover:bg-violet-50" download
          href={`/dashboard/analitica/descargar?${new URLSearchParams({ site: site.id, days: String(days) })}`}>Descargar CSV</a>
      </form>
    </section>
    {site.id!=="smartpro"&&<History siteId={site.id}/>}
    <MetricGroup title="Recorrido del visitante" cards={[
      { title: "Visitantes únicos", value: number(r.visitors), detail: `${number(r.sessions)} sesiones medidas por navegador`, icon: Users },
      { title: "Páginas vistas", value: number(views), detail: "Navegación por las rutas públicas", icon: Eye },
      { title: "Origen del tráfico", value: percent(r.organicShare), detail: `${number(r.organicSessions)} sesiones orgánicas de búsqueda`, icon: Globe },
      { title: "Tasa de abandono", value: percent(r.abandonment), detail: `${number(r.abandoned)} de ${number(r.mature)} sesiones finalizadas sin interacción`, icon: ArrowDownRight },
    ]}/>
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
      <Panel title="Formulario de contacto" subtitle="Sesiones únicas por etapa. Los reintentos de una sesión cuentan una sola vez.">
        <Table headers={["Etapa", "Sesiones"]} rows={formSteps(r).map(([label, count]) => [label, number(count)])}/>
      </Panel>
      <Panel title="Abandonos y errores" subtitle="El abandono se calcula tras 30 minutos de inactividad. Un error se puede corregir antes del envío.">
        <Table headers={["Resultado", "Sesiones"]} rows={formOutcomes(r).map(([label, count]) => [label, number(count)])}/>
        {r.exits.length > 0 && <Table headers={["Último campo editado antes de abandonar", "Sesiones"]} rows={r.exits.map(x => [x.label, number(x.count)])}/>}
      </Panel>
    </div>
    {site.id==="smartpro" && <Panel title="Resultados por campaña" subtitle="Fuente y códigos UTM de entrada. Los envíos y los inicios se cuentan por sesión.">
      <Table headers={["Fuente", "Campaña", "Anuncio", "Sesiones", "Inicios", "Envíos", "Compras"]}
        rows={r.campaigns.map(x => [x.source, x.campaign, x.ad, number(x.sessions), number(x.forms), number(x.completed), number(x.purchases)])}/>
    </Panel>}
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
      <Panel title="Interacciones" subtitle="Acciones registradas en las páginas públicas">
        <Table headers={["Acción", "Eventos"]} rows={r.interactions.map(x => [x.label, number(x.count)])}/>
      </Panel>
      <Panel title="Pantallas y tiempo visible" subtitle="Tamaño de pantalla al iniciar la sesión">
        <Table headers={["Pantalla", "Sesiones"]} rows={r.devices.map(x => [x.label, number(x.count)])}/>
        <p className="mt-3 text-sm text-muted">Tiempo visible estimado en total · {number(Math.floor(r.visibleSeconds / 60))} min {r.visibleSeconds % 60} s</p>
      </Panel>
    </div>
    {site.id==="smartpro" && <MetricGroup title="Salud SEO y rendimiento" cards={[
      { title: "Core Web Vitals", value: sampledVitals.length ? `${goodVitals} buenas` : "—", detail: `${sampledVitals.length} de 3 métricas con muestras · percentil 75`, icon: Activity },
      { title: "Errores 404", value: number(r.notFound), detail: "Páginas no encontradas durante la navegación", icon: FileQuestion, tone: r.notFound ? "warning" : "default" },
      { title: "Enlaces rotos", value: validSeo ? number(validSeo.broken.length) : "—", detail: validSeo ? `${number(validSeo.checkedLinks)} enlaces internos verificados` : "Esperando diagnóstico técnico", icon: Link2, tone: validSeo?.broken.length ? "warning" : "default" },
      { title: "Indexabilidad técnica", value: validSeo ? `${number(validSeo.indexableCount)}/${number(validSeo.sitemapCount)}` : "—", detail: validSeo ? "Páginas del sitemap con señales aptas" : "Sitemap, robots.txt y URL canónica", icon: Globe },
    ]}/>}
    <MetricGroup title="Conversión comercial" cards={[
      { title: "Formularios", value: `${number(r.completed)} de ${number(r.forms)}`, detail: `Envíos sobre sesiones iniciadas · ${percent(r.formRate)} finalización`, icon: ClipboardList },
      { title: "Carritos abandonados", value: percent(r.cartRate), detail: `${number(r.abandonedCarts)} de ${number(r.matureCarts)} carritos finalizados`, icon: ShoppingCart },
      { title: "Contrataciones", value: number(r.purchases), detail: `${money(r.revenue)} en órdenes pagadas atribuidas`, icon: TrendingUp },
      { title: "Conversión por página", value: percent(r.conversionRate), detail: `${number(r.converted)} de ${number(r.measuredSessions)} sesiones con consulta, reserva o compra`, icon: MousePointerClick },
    ]}/>
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
      <Panel title="Fuentes de tráfico" subtitle="Sesiones por fuente de adquisición"><BarList total={r.sessions} data={r.origins.map(origin => ({ label: `${channelNames[origin.channel] ?? origin.channel} · ${origin.source}`, count: origin.count }))}/></Panel>
      <Panel title="Páginas más visitadas" subtitle="Vistas del sitio público"><BarList total={views} data={r.pages}/></Panel>
      <Panel title="Evolución diaria" subtitle="Sesiones iniciadas por día en Chile"><BarList total={r.sessions} data={r.trend.slice(-14).map(point => ({ label: point.day, count: point.sessions }))}/></Panel>
      <Panel title="Proceso de compra" subtitle="Sesiones que alcanzaron cada acción"><Table headers={["Acción", "Sesiones"]} rows={commerceSteps(r).map(([label, count]) => [label, number(count)])}/></Panel>
      <Panel title="Conversiones por página de entrada" subtitle="El porcentaje incluye consultas, reservas y compras confirmadas"><Table headers={["Página", "Sesiones", "Leads", "Compras", "Conversión"]} rows={r.landingPages.map(row => [row.path, number(row.sessions), number(row.leads), number(row.orders), percent(row.rate)])}/></Panel>
      {site.id==="smartpro" && <Panel title="Rendimiento real de navegación" subtitle="Percentil 75 de las muestras autorizadas"><Table headers={["Métrica", "Medición", "Objetivo", "Muestras"]} rows={r.vitalDetails.map(row => [row.metric, vitalValue(row.metric, row.p75), row.metric === "LCP" ? "≤ 2.500 ms" : row.metric === "INP" ? "≤ 200 ms" : "≤ 0,1", number(row.samples)])}/><h3 className="mt-4 text-sm font-semibold">Rendimiento por página</h3><Table headers={["Página", "LCP", "INP", "CLS"]} rows={r.vitalsByPath.map(row => [row.path, vitalValue("LCP", row.LCP), vitalValue("INP", row.INP), vitalValue("CLS", row.CLS)])}/></Panel>}
      <Panel title="Rutas con errores 404" subtitle="Errores observados en visitas con consentimiento"><Table headers={["Ruta pública", "Errores"]} rows={r.errors.map(row => [row.label, number(row.count)])}/></Panel>
      <Panel title="Cobertura de medición" subtitle="Interpretación de los datos propios"><div className="space-y-2 text-sm leading-6 text-muted"><p>Solo se incluyen sesiones con consentimiento de analítica interna. Los visitantes se identifican por navegador mediante identificadores aleatorios.</p><p>Una salida se considera abandono tras 30 minutos de inactividad, con una sola vista y sin interacción. Un carrito abandonado es una sesión inactiva con carrito o checkout y sin compra confirmada.</p><p>Un envío es una respuesta satisfactoria del formulario, incluso si queda en revisión. Solo el servidor acredita consultas confirmadas y compras pagadas. El informe no consulta las fichas de clientes. Los periodos agrupan los recorridos que comenzaron dentro del intervalo.</p></div></Panel>
    </div>
    {site.id==="smartpro" && <AuditPanel audit={audit} history={auditHistory} siteId={site.id} days={days} notice={params.audit}/>}
  </div>;
}
