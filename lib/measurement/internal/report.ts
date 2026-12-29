import { SESSION_IDLE_MS } from "./contract";

export type SessionRow = { id: string; visitorId: string; landingPath: string; channel: string; source: string; startedAt: Date; lastSeenAt: Date };
export type EventGroup = { sessionId: string; name: string; path: string; count: number };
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

export function calculateReport(sessions: SessionRow[], events: EventGroup[], paidOrders: PaidOrder[], vitals: VitalRow[], now = new Date()) {
  const bySession = new Map<string, Map<string, number>>();
  const pages = new Map<string, number>();
  const errors = new Map<string, number>();
  for (const event of events) {
    const summary = bySession.get(event.sessionId) ?? new Map<string, number>();
    summary.set(event.name, (summary.get(event.name) ?? 0) + event.count);
    bySession.set(event.sessionId, summary);
    const target = event.name === "page_view" ? pages : event.name === "not_found" ? errors : null;
    if (target) target.set(event.path, (target.get(event.path) ?? 0) + event.count);
  }
  const paid = new Map<string, number>();
  for (const order of paidOrders) paid.set(order.sessionId, (paid.get(order.sessionId) ?? 0) + 1);
  const origins = new Map<string, number>();
  const landingPages = new Map<string, { sessions: number; conversions: number; leads: number; orders: number }>();
  const trend = new Map<string, { sessions: number; views: number }>();
  let totalViews = 0, mature = 0, abandoned = 0, forms = 0, leads = 0, formConversions = 0, carts = 0, matureCarts = 0, abandonedCarts = 0, checkouts = 0, converted = 0, measuredSessions = 0;
  const dayLabel = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit" });
  for (const session of sessions) {
    const record = bySession.get(session.id);
    const count = (name: string) => record?.get(name) ?? 0;
    const views = count("page_view");
    const form = count("form_start") > 0;
    const lead = count("lead");
    const cart = count("cart_start") > 0 || count("checkout_start") > 0;
    const purchases = paid.get(session.id) ?? 0;
    const conversion = lead + purchases > 0;
    const expired = now.getTime() - session.lastSeenAt.getTime() >= SESSION_IDLE_MS;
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
        if (views === 1 && !count("engaged") && !form && !cart && !conversion) abandoned++;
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
    forms, leads, formConversions, formRate: percentage(formConversions, forms),
    carts, checkouts, matureCarts, abandonedCarts, cartRate: percentage(abandonedCarts, matureCarts),
    purchases: paidOrders.length, revenue: paidOrders.reduce((sum, order) => sum + order.value, 0),
    converted, conversionRate: percentage(converted, measuredSessions),
    origins: counts(origins).map(({ label, count }) => { const [channel, source] = label.split("|"); return { channel, source, count }; }),
    pages: counts(pages).slice(0, 20),
    landingPages: Array.from(landingPages, ([path, row]) => ({ path, ...row, rate: percentage(row.conversions, row.sessions) }))
      .sort((a, b) => b.sessions - a.sessions).slice(0, 20),
    trend: Array.from(trend, ([day, point]) => ({ day, ...point })).sort((a, b) => a.day.localeCompare(b.day)),
  };
}
export type AnalyticsReport = ReturnType<typeof calculateReport>;
