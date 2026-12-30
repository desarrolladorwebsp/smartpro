import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import { unzipSync, strFromU8 } from "fflate";
import { POST as events } from "../../../app/api/v1/analytics/events/route";
import { POST as batch } from "../../../app/api/v1/analytics/batch/route";
import { POST as conversions } from "../../../app/api/v1/analytics/conversions/route";
import { GET as verify } from "../../../app/api/v1/analytics/verify/route";
import { GET as cron } from "../../../app/api/cron/analitica-retencion/route";
import { POST as leads } from "../../../app/api/v1/leads/route";
import { sha256Hex, signRequest } from "../../api/v1/signature";
import { getAnalyticsReport } from "../internal/report-repository";
import { analyticsDb, provision, manageConnection } from "./connections";
import { createKit } from "./kit";
import { retentionCutoff, chileDay, validEvent } from "./contract";
import { purgeAnalyticsDetails } from "./retention";

const fixture = () => ({
  id: randomUUID(),
  visitorId: randomUUID(),
  sessionId: randomUUID(),
  name: "page_view",
  path: "/",
});
test("Contrato cerrado, límites y fin de mes", () => {
  const event = fixture();
  assert.equal(validEvent(event), true);
  for (const patch of [
    { email: "demo@example.test" },
    { path: "/cotizar?id=1" },
    { name: "purchase" },
    { name: "visible_time", value: -1 },
    { name: "scroll_depth", value: 55 },
    { name: "constructor" },
    { visitorId: "x" },
  ])
    assert.equal(validEvent({ ...event, ...patch }), false);
  assert.equal(retentionCutoff(new Date("2024-02-29T08:22:00Z"), 12).toISOString(), "2023-02-28T08:22:00.000Z");
  assert.equal(chileDay(new Date("2026-01-01T01:00:00Z")), "2025-12-31");
});

const enabled = process.env.RUN_EXTERNAL_ANALYTICS_TEST === "1";
test("API HTTP, kit y MariaDB aislada", { skip: !enabled }, async (t) => {
  const url = new URL(process.env.DATABASE_URL!);
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/smartpro_external_api_test");
  assert.ok(!process.env.DB_HOST);
  const db = analyticsDb();
  const routes: Record<string, typeof events> = { events, batch, conversions, verify, leads };
  const server = createServer(async (req, res) => {
    const data: Buffer[] = [];
    for await (const chunk of req) data.push(chunk);
    const route = routes[req.url!.split("/").pop()!];
    const request = new Request("http://127.0.0.1" + req.url, {
      method: req.method,
      headers: req.headers as HeadersInit,
      body: data.length ? Buffer.concat(data) : undefined,
    });
    const result = await route(request, { params: Promise.resolve({}) });
    res.writeHead(result.status, Object.fromEntries(result.headers));
    res.end(await result.text());
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    server.close();
    await db.$disconnect();
  });
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const base = "http://127.0.0.1:" + address.port;
  const owner = await db.business.create({ data: { name: "Prueba aislada" } });
  const domain = randomUUID() + ".example";
  const a = await provision("business:" + owner.id, domain, "leads", 12);
  const domainB = randomUUID() + ".example";
  const b = await provision("business:" + owner.id, domainB, "sales", 12);
  const link = await db.analyticsConnection.findUniqueOrThrow({
    where: { siteId: a.siteId },
    include: { apiClient: true },
  });
  const one = fixture();
  const event = (name: string) => ({ ...one, id: randomUUID(), name });
  async function post(
    op: string,
    input: unknown,
    secret = a.secretKey,
    extra: Record<string, string> = {},
    age = 0,
  ) {
    const body = JSON.stringify(input);
    const path = op === "leads" ? "/api/v1/leads" : "/api/v1/analytics/" + op;
    const timestamp = Math.floor(Date.now() / 1000) - age;
    const signature = signRequest({ secret, path, body, timestamp, method: "POST" });
    return fetch(base + path, {
      method: "POST",
      body,
      headers: {
        "x-smartpro-site": secret === b.secretKey ? domainB : domain,
        authorization: "Bearer " + secret,
        "x-smartpro-signature": signature,
        "x-smartpro-timestamp": String(timestamp),
        "idempotency-key": sha256Hex(body),
        ...extra,
      },
    });
  }
  await t.test("Anónimo, clave pública, firma, vigencia, cabecera, permisos y límites", async () => {
    assert.equal((await fetch(base + "/api/v1/analytics/verify")).status, 401);
    assert.equal(
      (await fetch(base + "/api/v1/analytics/verify", { headers: { "x-smartpro-key": link.apiClient.publicKey } }))
        .status,
      401,
    );
    assert.equal((await post("events", one, a.secretKey, { "x-smartpro-signature": "invalid" })).status, 401);
    assert.equal((await post("events", one, a.secretKey, {}, 301)).status, 401);
    assert.equal((await post("events", one, a.secretKey, { "idempotency-key": "cambio" })).status, 400);
    assert.equal((await post("events", one, a.secretKey, { origin: "https://" + domain })).status, 403);
    assert.equal((await post("leads", one)).status, 403);
    assert.equal((await post("events", one, a.secretKey, { "x-smartpro-site": domainB })).status, 403);
    assert.equal((await post("events", { ...one, siteId: b.siteId })).status, 422);
    assert.equal((await post("events", { ...one, phone: "1" })).status, 422);
    assert.equal((await post("events", { ...one, field: "x".repeat(17000) })).status, 400);
    assert.equal((await post("batch", { events: Array(21).fill(one) })).status, 422);
    assert.equal((await post("batch", { events: [one, event("lead")] })).status, 422);
    assert.equal((await post("conversions", one)).status, 422);
    assert.equal(await db.analyticsEvent.count({ where: { siteId: a.siteId } }), 0);
  });
  const files = unzipSync(await createKit(domain, "leads", base));
  const source = strFromU8(files["server.mjs"]);
  assert.ok(!JSON.stringify(Object.values(files).map((f) => strFromU8(f))).includes(a.secretKey));
  assert.equal(Object.keys(JSON.parse(strFromU8(files["openapi.json"])).paths).length, 4);
  const client = await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));
  process.env.SMARTPRO_ANALYTICS_SECRET = a.secretKey;
  await t.test("El kit verifica el sitio y separa la navegación de las conversiones", async () => {
    process.env.SMARTPRO_ANALYTICS_SECRET = b.secretKey;
    await assert.rejects(client.confirmConversion(event("lead")), /HTTP 403/);
    process.env.SMARTPRO_ANALYTICS_SECRET = a.secretKey;
    assert.equal((await client.verify()).domain, domain);
    assert.equal((await client.verify()).lastEventAt, null);
    function proxy(list: unknown[], allow = true) {
      const body = JSON.stringify(list);
      return client.receive(
        new Request("https://" + domain + "/api/medicion", {
          method: "POST",
          body,
          headers: {
            origin: "https://" + domain,
            "content-type": "application/json",
            "content-length": String(Buffer.byteLength(body)),
          },
        }),
        { consented: () => allow, withinLimit: () => true },
      );
    }
    assert.equal((await proxy([one], false)).status, 403);
    assert.equal((await proxy([event("lead")])).status, 422);
    assert.equal(
      (await proxy([one, event("form_start"), event("form_attempt"), event("form_submitted")])).status,
      204,
    );
    assert.equal((await client.confirmConversion(event("lead"))).accepted, 1);
    assert.ok((await client.verify()).lastEventAt);
  });
  await t.test("Aislamiento, reintentos concurrentes y transacción atómica", async () => {
    assert.equal((await (await post("events", one)).json()).data.duplicates, 1);
    const retry = await post("events", one);
    assert.equal(retry.headers.get("idempotent-replay"), "true");
    assert.equal((await post("events", one, b.secretKey)).status, 200);
    const click = event("click");
    const replies = await Promise.all([post("events", click), post("batch", { events: [click] })]);
    assert.deepEqual(
      replies.map((r) => r.status),
      [200, 200],
    );
    assert.equal(
      (await post("batch", { events: [event("cart_start"), { ...click, name: "form_view" }] })).status,
      409,
    );
    const report = (await getAnalyticsReport(a.siteId, 7)).report;
    assert.equal(report.totalViews, 1);
    assert.equal(report.formConversions, 1);
    assert.equal(report.sessions, 1);
    assert.equal(await db.analyticsEvent.count({ where: { siteId: a.siteId } }), 6);
    assert.equal((await getAnalyticsReport(b.siteId, 7)).report.formConversions, 0);
    assert.equal((await post("conversions", { ...event("purchase"), value: 13000 }, b.secretKey)).status, 200);
    assert.equal((await getAnalyticsReport(b.siteId, 7)).report.revenue, 13000);
    assert.equal((await getAnalyticsReport(a.siteId, 7)).report.revenue, 0);
    assert.equal(await db.analyticsDailyTotal.count({ where: { siteId: a.siteId } }), 6);
  });
  await t.test("Pausa, rotación, límites y revocación", async () => {
    await manageConnection(a.siteId, "pause", 12);
    assert.equal((await post("events", one)).status, 403);
    await manageConnection(a.siteId, "resume", 12);
    assert.equal((await post("events", one)).status, 200);
    const renew = await manageConnection(a.siteId, "renew", 12);
    assert.equal((await post("events", one)).status, 401);
    assert.equal((await post("events", one, renew.secretKey)).status, 200);
    await db.apiClient.update({ where: { id: link.apiClientId }, data: { rateLimitPerMinute: 1 } });
    assert.equal((await post("events", one, renew.secretKey)).status, 429);
    await manageConnection(a.siteId, "revoke", 12);
    assert.equal((await post("events", one, renew.secretKey)).status, 401);
    await assert.rejects(manageConnection(a.siteId, "resume", 12));
  });
  await t.test("Retención configurable conserva totales y no purga el segundo sitio", async () => {
    assert.equal((await cron(new Request(base))).status, 401);
    await manageConnection(a.siteId, "retention", 3);
    const old = new Date(Date.now() - 130 * 86400000);
    await db.analyticsEvent.updateMany({
      where: { siteId: { in: [a.siteId, b.siteId] } },
      data: { occurredAt: old },
    });
    await db.analyticsSession.updateMany({
      where: { siteId: { in: [a.siteId, b.siteId] } },
      data: { startedAt: old, lastSeenAt: old },
    });
    await purgeAnalyticsDetails();
    assert.equal(await db.analyticsSession.count({ where: { siteId: a.siteId } }), 0);
    assert.equal(await db.analyticsEvent.count({ where: { siteId: b.siteId } }), 2);
    assert.equal(await db.analyticsDailyTotal.count({ where: { siteId: a.siteId } }), 6);
    assert.equal(await db.apiRequestLog.count({ where: { apiClientId: link.apiClientId, NOT: { ip: "" } } }), 0);
  });
});
