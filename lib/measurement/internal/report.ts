import { fieldLabels, SESSION_IDLE_MS } from "./contract";

export type SessionRow = { id: string; visitorId: string; landingPath: string; channel: string; source: string; startedAt: Date; lastSeenAt: Date; device?: string | null; campaign?: string | null; ad?: string | null };
export type EventGroup = { sessionId: string; name: string; path: string; count: number; detail?: string | null; value?: number | null; lastAt?: Date | null };
export type PaidOrder = { sessionId: string; value: number };
export type VitalRow = { metric: string | null; value: number | null; path: string };

export function percentage(part: number, whole: number) { return whole ? Math.round(part * 1000 / whole) / 10 : null; }
export function percentile75(values: number[]) {
  if (!values.length) return null;
  const ordered = [...values].sort((a, b) => a - b);
  return ordered[Math.ceil(ordered.length * 0.75) - 1];
}

function counts(map: Map<string, number>) {
  return Array.from(map, ([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

const actionLabels: Record<string, string> = {
  form_step_1: "Primer paso completado", form_step_2: "Segundo paso completado",
  quote_click: "Clic en cotizar", search: "Búsqueda", filter_applied: "Filtro aplicado",
  document_view: "Consulta de documento", request_open: "Solicitud abierta",
  click: "Clic", booking: "Reserva confirmada",
  section_view: "Sección visible", scroll_depth: "Desplazamiento", contact_click: "Clic de contacto",
  view_content: "Consulta de servicio o plan", service_outbound: "Salida a sitio de servicio",
  schedule_click: "Clic en agendar", schedule_complete: "Reserva informada por Calendly",
  quote_prepared: "Cotización preparada", payment_started: "Inicio de pago",
};
const deviceLabels: Record<string, string> = { mobile: "Móvil", tablet: "Tableta", desktop: "Escritorio" };

export function calculateReport(sessions: SessionRow[], events: EventGroup[], paidOrders: PaidOrder[], vitals: VitalRow[], now = new Date()) {
  const bySession = new Map<string, Map<string, number>>();
  const pages = new Map<string, number>();
  const errors = new Map<string, number>();
  const lastFields = new Map<string, { at: number; label: string }>();
  const exits = new Map<string, number>();
  const devices = new Map<string, number>();
  const interactions = new Map<string, number>();
  const campaigns = new Map<string, { source: string; campaign: string; ad: string; sessions: number; forms: number; completed: number; purchases: number }>();
  let visibleSeconds = 0, externalRevenue = 0, externalOrders = 0, bookings = 0;
  for (const event of events) {
    const summary = bySession.get(event.sessionId) ?? new Map<string, number>();
    summary.set(event.name, (summary.get(event.name) ?? 0) + event.count);
    bySession.set(event.sessionId, summary);
    const target = event.name === "page_view" ? pages : event.name === "not_found" ? errors : null;
    if (target) target.set(event.path, (target.get(event.path) ?? 0) + event.count);
    if (event.name === "purchase") {
      externalRevenue += event.value ?? 0;
      externalOrders += event.count;
    }
    if (event.name === "booking") bookings += event.count;
    if (event.name === "visible_time") visibleSeconds += event.value ?? 0;
    if (event.name === "form_field" && event.detail && event.lastAt) {
      const label = fieldLabels[event.detail as keyof typeof fieldLabels];
      const at = event.lastAt.getTime();
      if (label && at > (lastFields.get(event.sessionId)?.at ?? 0)) lastFields.set(event.sessionId, { at, label });
    }
    if (actionLabels[event.name]) {
      const label = actionLabels[event.name] + (event.detail ? " · " + event.detail + (event.name === "scroll_depth" ? "%" : "") : "");
      interactions.set(label, (interactions.get(label) ?? 0) + event.count);
    }
  }
  const paid = new Map<string, number>();
  for (const order of paidOrders) paid.set(order.sessionId, (paid.get(order.sessionId) ?? 0) + 1);
  const origins = new Map<string, number>();
  const landingPages = new Map<string, { sessions: number; conversions: number; leads: number; orders: number }>();
  const trend = new Map<string, { sessions: number; views: number }>();
  let formViews = 0, attempts = 0, invalid = 0, failed = 0, completed = 0, abandonedForms = 0, activeForms = 0, payments = 0;
  let totalViews = 0, mature = 0, abandoned = 0, forms = 0, leads = 0, formConversions = 0, carts = 0, matureCarts = 0, abandonedCarts = 0, checkouts = 0, converted = 0, measuredSessions = 0;
  const dayLabel = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit" });
  for (const session of sessions) {
    const record = bySession.get(session.id);
    const count = (name: string) => record?.get(name) ?? 0;
    const views = count("page_view");
    const lead = count("lead");
    const submitted = count("form_submitted") > 0 || lead > 0;
    const attempted = count("form_attempt") > 0 || submitted;
    const form = count("form_start") > 0 || attempted;
    const cart = count("cart_start") > 0 || count("checkout_start") > 0;
    const purchases = (paid.get(session.id) ?? 0) + count("purchase");
    const conversion = lead + purchases + count("booking") > 0;
    const expired = now.getTime() - session.lastSeenAt.getTime() >= SESSION_IDLE_MS;
    formViews += Number(form || count("form_view") > 0);
    attempts += Number(attempted);
    invalid += Number(count("form_invalid") > 0);
    failed += Number(count("form_error") > 0);
    completed += Number(submitted);
    payments += Number(count("payment_started") > 0);
    if (form && !submitted) {
      if (expired) {
        abandonedForms++;
        const field = lastFields.get(session.id)?.label ?? "Sin campo registrado";
        exits.set(field, (exits.get(field) ?? 0) + 1);
      } else activeForms++;
    }
    const device = deviceLabels[session.device ?? ""] ?? "Sin dato";
    devices.set(device, (devices.get(device) ?? 0) + 1);
    const campaign = session.campaign ?? "Sin campaña";
    const ad = session.ad ?? "—";
    const key = JSON.stringify([session.source, campaign, ad]);
    const group = campaigns.get(key) ?? { source: session.source, campaign, ad, sessions: 0, forms: 0, completed: 0, purchases: 0 };
    group.sessions++;
    group.forms += Number(form);
    group.completed += Number(submitted);
    group.purchases += purchases;
    campaigns.set(key, group);
    totalViews += views;
    leads += lead;
    forms += Number(form);
    formConversions += Number(form && lead > 0);
    carts += Number(cart);
    checkouts += Number(count("checkout_start") > 0);
    if (cart && expired) { matureCarts++; if (!purchases) abandonedCarts++; }
    if (views > 0) {
      measuredSessions++;
      if (expired) {
        mature++;
        const interaction = Object.keys(actionLabels).some(key => key !== "section_view" && count(key));
        if (views === 1 && !count("engaged") && !interaction && !form && !cart && !conversion) abandoned++;
      }
      if (conversion) converted++;
      const landing = landingPages.get(session.landingPath) ?? { sessions: 0, conversions: 0, leads: 0, orders: 0 };
      landing.sessions++;
      landing.conversions += Number(conversion);
      landing.leads += lead;
      landing.orders += purchases;
      landingPages.set(session.landingPath, landing);
    }
    const originKey = `${session.channel}|${session.source}`;
    origins.set(originKey, (origins.get(originKey) ?? 0) + 1);
    const day = dayLabel.format(session.startedAt);
    const point = trend.get(day) ?? { sessions: 0, views: 0 };
    point.sessions++;
    point.views += views;
    trend.set(day, point);
  }
  const vitalDetails = ["LCP", "INP", "CLS"].map(metric => {
    const values = vitals.filter(row => row.metric === metric && row.value !== null).map(row => row.value as number);
    return { metric, p75: percentile75(values), samples: values.length };
  });
  const vitalPaths = new Map<string, Record<"LCP" | "INP" | "CLS", number[]>>();
  for (const row of vitals) {
    if ((row.metric !== "LCP" && row.metric !== "INP" && row.metric !== "CLS") || row.value === null) continue;
    const measurements = vitalPaths.get(row.path) ?? { LCP: [], INP: [], CLS: [] };
    measurements[row.metric].push(row.value);
    vitalPaths.set(row.path, measurements);
  }
  const vitalsByPath = [...vitalPaths.entries()].map(([path, metrics]) => ({ path, LCP: percentile75(metrics.LCP), INP: percentile75(metrics.INP), CLS: percentile75(metrics.CLS) }));
  return {
    visitors: new Set(sessions.map(session => session.visitorId)).size,
    sessions: sessions.length, totalViews, measuredSessions,
    organicSessions: sessions.filter(session => session.channel === "organic").length,
    organicShare: percentage(sessions.filter(session => session.channel === "organic").length, sessions.length),
    abandonment: percentage(abandoned, mature), abandoned, mature,
    vitalDetails, vitalsByPath,
    notFound: Array.from(errors.values()).reduce((total, count) => total + count, 0),
    errors: counts(errors).slice(0, 15),
    forms, leads, formConversions, formRate: percentage(completed, forms),
    formViews, attempts, invalid, failed, completed, abandonedForms, activeForms, payments,
    exits: counts(exits), devices: counts(devices), interactions: counts(interactions), visibleSeconds,
    campaigns: Array.from(campaigns.values()).sort((a, b) => b.sessions - a.sessions),
    carts, checkouts, matureCarts, abandonedCarts, cartRate: percentage(abandonedCarts, matureCarts),
    bookings, purchases: paidOrders.length + externalOrders, revenue: externalRevenue + paidOrders.reduce((sum, order) => sum + order.value, 0),
    converted, conversionRate: percentage(converted, measuredSessions),
    origins: counts(origins).map(({ label, count }) => { const [channel, source] = label.split("|"); return { channel, source, count }; }),
    pages: counts(pages).slice(0, 20),
    landingPages: Array.from(landingPages, ([path, row]) => ({ path, ...row, rate: percentage(row.conversions, row.sessions) }))
      .sort((a, b) => b.sessions - a.sessions).slice(0, 20),
    trend: Array.from(trend, ([day, point]) => ({ day, ...point })).sort((a, b) => a.day.localeCompare(b.day)),
  };
}
export type AnalyticsReport = ReturnType<typeof calculateReport>;
