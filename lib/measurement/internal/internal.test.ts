import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { missingPath, parseBrowserEvent, parseSession, trafficSource } from "./contract";
import { calculateReport, percentile75 } from "./report";
import { formSteps, reportCsv } from "./summary";
import { extractInternalLinks, robotsAllows, runSeoAudit } from "./seo-audit";

const session = { id: randomUUID(), visitorId: randomUUID(), landingPath: "/", channel: "organic", source: "Google" };

test("solo conserva códigos de campaña y nombres de campo permitidos, nunca sus valores", () => {
  const id = randomUUID();
  assert.deepEqual(parseSession({ ...session, campaign: "promo_verano", ad: "video-1", device: "mobile" }),
    { ...session, campaign: "promo_verano", ad: "video-1", device: "mobile" });
  assert.deepEqual(parseSession({ ...session, campaign: "hola@ejemplo.cl", ad: "fono987654321", device: "user-agent" }), session);
  const field = { id, name: "form_field", path: "/", detail: "email" };
  assert.deepEqual(parseBrowserEvent({ ...field, value: "privado", email: "privado" }), field);
  assert.equal(parseBrowserEvent({ ...field, detail: "texto escrito" }), null);
  assert.equal(parseBrowserEvent({ ...field, path: "/checkout" }), null);
  assert.equal(parseBrowserEvent({ ...field, name: "visible_time", value: 61 }), null);
  assert.equal(parseBrowserEvent({ ...field, name: "section_view", detail: "cliente" }), null);
});

test("cuenta sesiones, distingue errores de abandono y exporta solo agregados", () => {
  const now = new Date("2026-12-29T14:00:00Z");
  const old = new Date(now.getTime() - 1800000);
  const sessions = ["a","b","c","d"].map(id => ({ ...session, id, startedAt: old, lastSeenAt: id === "c" ? now : old,
    campaign: "lanzamiento", ad: "video", device: "mobile" }));
  const event = (sessionId: string, name: string, count = 1) => ({ sessionId, name, count, path: "/" });
  const r = calculateReport(sessions, [
    ...sessions.flatMap(s => [event(s.id,"page_view"), event(s.id,"form_view")]),
    event("a","form_start",3), event("a","form_attempt",2), event("a","form_invalid"), event("a","form_submitted",2),
    event("b","form_start"), event("b","form_error"), event("c","form_start"),
    { ...event("b","form_field"), detail: "email", lastAt: old },
    { ...event("b","form_field"), detail: "phone", lastAt: new Date(old.getTime()-1) },
    { ...event("b","visible_time"), value: 22 },
  ], [], [], now);
  assert.deepEqual(formSteps(r).map(row => row[1]), [4,4,3,1,1,0]);
  assert.equal(r.activeForms, 1);
  assert.equal(r.abandonedForms, 1);
  assert.equal(r.visibleSeconds, 22);
  assert.equal(r.campaigns[0].completed, 1);
  assert.deepEqual(r.exits, [{ label: "Correo", count: 1 }]);
  const csv = reportCsv("=malicioso", old, now, r);
  assert.ok(csv.includes("'=malicioso") && csv.includes("lanzamiento"));
  assert.ok(!csv.includes(session.visitorId) && !csv.includes(session.id));
});

test("attribution recognizes organic, paid and direct traffic without retaining arbitrary search values", () => {
  assert.deepEqual(trafficSource(new URL("https://smartpro.cl/"), "https://www.google.cl/search?q=private"), { channel: "organic", source: "Google" });
  assert.deepEqual(trafficSource(new URL("https://smartpro.cl/?utm_source=facebook&utm_medium=cpc"), ""), { channel: "paid", source: "Facebook" });
  assert.deepEqual(trafficSource(new URL("https://smartpro.cl/?utm_source=person%40example.com"), ""), { channel: "referral", source: "Otra campaña" });
  assert.deepEqual(parseSession({ ...session, email: "not-recorded" }), session);
  assert.equal(parseSession({ ...session, landingPath: "/dashboard/clientes" }), null);
  assert.equal(parseSession({ ...session, source: "person@example.com" }), null);
});

test("public endpoint accepts only safe events and cannot forge a CRM conversion", () => {
  const id = randomUUID();
  assert.equal(parseBrowserEvent({ id, name: "lead", path: "/" }), null);
  assert.equal(parseBrowserEvent({ id, name: "purchase", path: "/checkout" }), null);
  assert.equal(parseBrowserEvent({ id, name: "page_view", path: "/checkout/result?email=a" }), null);
  assert.equal(parseBrowserEvent({ id, name: "not_found", path: "/dashboard/clientes/ficha/secret" }), null);
  assert.deepEqual(parseBrowserEvent({ id, name: "page_view", path: "/tarifario", contact: "private" }), { id, name: "page_view", path: "/tarifario" });
  assert.equal(missingPath("/desconocida"), "/desconocida");
  assert.equal(missingPath("/pasaporte-12345678"), "/ruta-no-identificada");
  assert.equal(parseBrowserEvent({ id, name: "web_vital", path: "/", metric: "LCP", value: NaN }), null);
});

test("funnel distinguishes mature abandoned sessions, paid orders, validated leads and repeated browsers", () => {
  const now = new Date("2026-12-29T10:00:00Z");
  const old = new Date(now.getTime() - 3600000);
  const rows = [
    { ...session, id: "a", channel: "organic", source: "Google", startedAt: old, lastSeenAt: old },
    { ...session, id: "b", channel: "direct", source: "Directo", startedAt: old, lastSeenAt: old },
    { ...session, id: "c", visitorId: "different", channel: "direct", source: "Directo", startedAt: now, lastSeenAt: now },
  ];
  const grouped = [
    { sessionId: "a", name: "page_view", path: "/", count: 1 },
    { sessionId: "a", name: "cart_start", path: "/", count: 1 },
    { sessionId: "b", name: "page_view", path: "/", count: 1 },
    { sessionId: "b", name: "form_start", path: "/", count: 1 },
    { sessionId: "b", name: "lead", path: "/", count: 1 },
    { sessionId: "c", name: "page_view", path: "/", count: 1 },
  ];
  let r = calculateReport(rows, grouped, [], [{ metric: "LCP", value: 2200, path: "/" }], now);
  assert.equal(r.visitors, 2); assert.equal(r.mature, 2); assert.equal(r.abandoned, 0); assert.equal(r.abandonedCarts, 1);
  assert.equal(r.leads, 1); assert.equal(r.forms, 1); assert.equal(r.conversionRate, 33.3); assert.equal(r.purchases, 0);
  r = calculateReport(rows, grouped, [{ sessionId: "a", value: 119000 }], [], now);
  assert.equal(r.abandonedCarts, 0); assert.equal(r.purchases, 1); assert.equal(r.revenue, 119000); assert.equal(r.conversionRate, 66.7);
  assert.equal(percentile75([100, 200, 300, 400]), 300);
});

test("SEO crawl evaluates internal links, sitemap and robots without requesting external or private URLs", async () => {
  const origin = "https://smartpro.cl";
  const xml = `<urlset><url><loc>${origin}/</loc></url><url><loc>${origin}/tarifario</loc></url><url><loc>https://external.example/</loc></url></urlset>`;
  const home = `<html><head><link rel="canonical" href="${origin}/"></head><body><a href="/tarifario">Tarifario</a><a href="/desconocida">Roto</a><a href="https://external.example/">Externo</a><a href="/dashboard">Privado</a></body></html>`;
  const tariff = `<html><head><meta name="robots" content="noindex"><link rel="canonical" href="${origin}/tarifario"></head></html>`;
  const visited: string[] = [];
  const fakeFetch: typeof fetch = async input => {
    const url = new URL(String(input));
    assert.equal(url.origin, origin);
    visited.push(url.pathname);
    if (url.pathname === "/robots.txt") return new Response("User-agent: *\nDisallow: /_next/\nAllow: /\n");
    if (url.pathname === "/sitemap.xml") return new Response(xml);
    if (url.pathname === "/") return new Response(home);
    if (url.pathname === "/tarifario") return new Response(tariff);
    if (url.pathname === "/politica-privacidad") return new Response(`<head><link rel="canonical" href="${origin}/politica-privacidad"></head>`);
    return new Response("missing", { status: 404 });
  };
  assert.deepEqual(extractInternalLinks(home, origin, "/"), ["/tarifario", "/desconocida"]);
  assert.equal(robotsAllows("User-agent: *\nDisallow: /_next/\nAllow: /_next/static/", "/_next/static/style.css"), true);
  const result = await runSeoAudit({ id: "smartpro", domain: "smartpro.cl" }, fakeFetch);
  assert.equal(result.sitemapCount, 2); assert.equal(result.indexableCount, 1);
  assert.equal(result.broken[0]?.path, "/desconocida"); assert.ok(result.issues.some(issue => issue.includes("Next.js")));
  assert.ok(!visited.includes("/dashboard"));
  await assert.rejects(runSeoAudit({ id: "another", domain: "external.example" }, fakeFetch));
});
