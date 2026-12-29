import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { PrismaClient } from "@prisma/client";
import { CONTEXT_HEADER, serializeContext } from "./contract";

test("MariaDB stores and deduplicates visits, validates order attribution and keeps sites isolated", async () => {
  const explicit = process.env.ANALYTICS_TEST_DATABASE_URL;
  assert.ok(explicit, "Use an isolated test database.");
  const url = new URL(explicit);
  assert.ok(["localhost", "127.0.0.1"].includes(url.hostname) && url.pathname.endsWith("_test"), "Only a local test database is permitted.");
  process.env.DATABASE_URL = explicit;
  delete process.env.DB_HOST;
  process.env.ADMIN_SESSION_SECRET = "test-fixture-secret";
  process.env.WEBPAY_ENV = "production"; // Only selected for report verification; no gateway is invoked.
  // Multiple serverless instances have independent connections even when each pool is limited to one.
  const db = new PrismaClient({ adapter: new PrismaMariaDb({
    host: url.hostname, port: Number(url.port || 3306), database: url.pathname.slice(1),
    user: decodeURIComponent(url.username), password: decodeURIComponent(url.password), connectionLimit: 6,
  }) });
  const cache = globalThis as typeof globalThis & { prisma?: PrismaClient | null };
  const previous = cache.prisma;
  cache.prisma = db;
  const { recordBrowserEvent, recordContactConversion, attributeOrder } = await import("./repository");
  const { getAnalyticsReport } = await import("./report-repository");
  const session = { id: randomUUID(), visitorId: randomUUID(), landingPath: "/", channel: "organic" as const, source: "Google",
    campaign: "semana-test", ad: "video", device: "mobile" as const };
  const event = { id: randomUUID(), name: "page_view" as const, path: "/" };
  const other = `test-${randomUUID()}`;
  const orderId = `test-${randomUUID()}`;
  const request = new Request("https://smartpro.cl/api/contact", { method: "POST", headers: { origin: "https://smartpro.cl", [CONTEXT_HEADER]: serializeContext(session) } });
  try {
    const before = (await getAnalyticsReport("smartpro", 30)).report;
    assert.equal(await recordBrowserEvent(session, event), true);
    assert.equal(await recordBrowserEvent(session, event), true);
    assert.equal(await db.analyticsEvent.count({ where: { siteId: "smartpro", id: event.id } }), 1);
    assert.equal(await recordBrowserEvent({ ...session, visitorId: randomUUID() }, { ...event, id: randomUUID() }), false);
    // Scroll and section observers can report several events in the same frame.
    const burst = Array.from({ length: 12 }, () => ({
      id: randomUUID(), name: "section_view" as const, path: "/", detail: "contacto",
    }));
    const writes = await Promise.allSettled([...burst, burst[0]].map(item => recordBrowserEvent(session, item)));
    for (const result of writes) {
      if (result.status === "rejected") throw result.reason;
      assert.equal(result.value, true);
    }
    assert.equal(await db.analyticsEvent.count({
      where: { siteId: "smartpro", sessionId: session.id, name: "section_view" },
    }), burst.length);
    await recordBrowserEvent(session, { id: randomUUID(), name: "form_start", path: "/" });
    await recordBrowserEvent(session, { id: randomUUID(), name: "visible_time", path: "/", value: 15 });
    await recordBrowserEvent(session, { id: randomUUID(), name: "contact_click", path: "/", detail: "whatsapp" });
    const requestId = randomUUID();
    await recordContactConversion(request, requestId); await recordContactConversion(request, requestId);
    await db.order.create({ data: { id: orderId, customerName: "Prueba", customerEmail: "test@example.invalid", customerPhone: "000", subtotal: 1000, tax: 190, total: 1190, paymentStatus: "paid", orderStatus: "confirmed", paymentMethod: "transbank", webpayToken: `test-${randomUUID()}` } });
    const order = await db.order.findUniqueOrThrow({ where: { id: orderId } });
    await db.order.update({ where: { id: orderId }, data: { processedPaymentKeys: [`webpay:${order.webpayToken}:authorized`] } });
    await attributeOrder(request, { id: orderId }); await attributeOrder(request, { id: orderId });
    await db.analyticsSite.create({ data: { id: other, domain: `${other}.example.invalid`, name: "Sitio ficticio" } });
    await db.analyticsSession.create({ data: { siteId: other, id: randomUUID(), visitorId: randomUUID(), landingPath: "/", channel: "direct", source: "Directo" } });
    const after = (await getAnalyticsReport("smartpro", 30)).report;
    assert.equal(after.sessions, before.sessions + 1);
    assert.equal(after.totalViews, before.totalViews + 1);
    assert.equal(after.leads, before.leads + 1);
    assert.equal(after.completed, before.completed + 1);
    assert.equal(after.visibleSeconds, before.visibleSeconds + 15);
    assert.ok(after.interactions.some(row => row.label.includes("whatsapp")));
    assert.ok(after.campaigns.some(row => row.campaign === "semana-test" && row.completed === 1 && row.purchases === 1));
    assert.equal(after.purchases, before.purchases + 1);
    assert.equal(after.revenue, before.revenue + 1190);
    assert.equal((await getAnalyticsReport(other, 30)).report.sessions, 1);
  } finally {
    cache.prisma = previous;
    await db.analyticsSession.deleteMany({ where: { siteId: "smartpro", id: session.id } });
    await db.analyticsSite.deleteMany({ where: { id: other } });
    await db.order.deleteMany({ where: { id: orderId } });
    await db.$disconnect();
  }
});
