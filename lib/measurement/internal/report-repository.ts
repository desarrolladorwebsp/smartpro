import { getPrismaClient } from "../../db";
import { getWebpayEnvironment } from "../../webpay/config";
import { confirmedPurchase } from "../receipt";
import { calculateReport } from "./report";

function requireDb() {
  const db = getPrismaClient();
  if (!db) throw new Error("Base de datos no disponible");
  return db;
}

export function listAnalyticsSites() {
  return requireDb().analyticsSite.findMany({ select: { id: true, name: true, domain: true }, orderBy: { name: "asc" } });
}

export async function getAnalyticsReport(siteId: string, days: number) {
  const db = requireDb();
  const now = new Date();
  const since = new Date(now.getTime() - days * 86400000);
  // Cohort: sessions that began during the selected period. Count their subsequent
  // interactions and confirmed orders, including an approval received later.
  const sessionWhere = { siteId, startedAt: { gte: since, lte: now } };
  const [sessions, eventGroups, vitalRows, attributions, audit, auditHistory] = await Promise.all([
    db.analyticsSession.findMany({ where: sessionWhere, select: { id: true, visitorId: true, landingPath: true, channel: true, source: true, campaign: true, ad: true, device: true, startedAt: true, lastSeenAt: true } }),
    db.analyticsEvent.groupBy({ by: ["sessionId", "name", "path", "detail"], where: { siteId, session: sessionWhere, occurredAt: { lte: now }, name: { not: "web_vital" } }, _count: { _all: true }, _sum: { value: true }, _max: { occurredAt: true } }),
    db.analyticsEvent.findMany({ where: { siteId, name: "web_vital", session: sessionWhere, occurredAt: { lte: now } }, select: { metric: true, value: true, path: true } }),
    db.analyticsOrderAttribution.findMany({
      where: { siteId, session: sessionWhere, order: { paymentStatus: "paid", quoteId: null, apiClientId: null, paymentMethod: { in: ["transbank", "mercadopago"] } } },
      select: { sessionId: true, order: { select: { id: true, paymentStatus: true, paymentMethod: true, total: true, quoteId: true, apiClientId: true, processedPaymentKeys: true, webpayToken: true, mercadopagoPaymentId: true } } },
    }),
    db.analyticsSeoAudit.findFirst({ where: { siteId }, orderBy: { checkedAt: "desc" }, select: { checkedAt: true, result: true } }),
    db.analyticsSeoAudit.findMany({ where: { siteId, checkedAt: { gte: since, lte: now } }, orderBy: { checkedAt: "desc" }, take: 30, select: { checkedAt: true, result: true } }),
  ]);
  const secret = process.env.ADMIN_SESSION_SECRET?.trim() ?? "";
  const paidOrders = attributions.flatMap(({ sessionId, order }) => {
    if (order.paymentStatus !== "paid" || (order.paymentMethod !== "transbank" && order.paymentMethod !== "mercadopago")) return [];
    const live = order.paymentMethod === "transbank" ? getWebpayEnvironment() === "production" : Boolean(process.env.MERCADOPAGO_ACCESS_TOKEN?.trim().startsWith("APP_USR-"));
    const confirmed = confirmedPurchase({ ...order, paymentStatus: "paid", paymentMethod: order.paymentMethod, total: Number(order.total), quoteId: order.quoteId ?? undefined, apiClientId: order.apiClientId ?? undefined,
      webpayToken: order.webpayToken ?? undefined, mercadopagoPaymentId: order.mercadopagoPaymentId ?? undefined,
      processedPaymentKeys: Array.isArray(order.processedPaymentKeys) ? order.processedPaymentKeys.filter((key): key is string => typeof key === "string") : [],
    }, live, secret);
    return confirmed ? [{ sessionId, value: confirmed.value }] : [];
  });
  const groups = eventGroups.map(({ sessionId, name, path, detail, _count, _sum, _max }) =>
    ({ sessionId, name, path, detail, count: _count._all, value: _sum.value, lastAt: _max.occurredAt }));
  return { report: calculateReport(sessions, groups, paidOrders, vitalRows, now), audit, auditHistory, since, now };
}
