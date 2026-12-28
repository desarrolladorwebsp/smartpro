import assert from "node:assert/strict";
import test from "node:test";
import { analyticsLocation, analyticsReferrer } from "./urls";

test("GA4 page metadata omits private query parameters, fragments and external paths", () => {
  assert.equal(analyticsLocation(new URL("https://smartpro.cl/checkout/result?status=approved&web=1#section")), "https://smartpro.cl/checkout/result");
  assert.equal(analyticsLocation(new URL("https://smartpro.cl/?utm_source=google&servicio=web&other=secret")), "https://smartpro.cl/?utm_source=google");
  assert.equal(analyticsReferrer("https://example.com/contact?email=test", "https://smartpro.cl"), "https://example.com/");
  assert.equal(analyticsReferrer("https://smartpro.cl/dashboard/clientes", "https://smartpro.cl"), "");
});

test("GA4 only starts with its own consent and deduplicates views and checkout events", async () => {
  process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID = "G-TEST12345";
  const storage = new Map<string, string>();
  const scripts: { src?: string }[] = [];
  const browserWindow: { dataLayer?: Array<ArrayLike<unknown>> } = {};
  for (const [key, value] of Object.entries({
    window: browserWindow, location: new URL("https://smartpro.cl/?utm_source=google"),
    localStorage: { getItem: (key: string) => storage.get(key) ?? null },
    document: { referrer: "https://example.com/path?x=secret", createElement: () => ({}), head: { append: (script: { src?: string }) => scripts.push(script) } },
  })) Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  const ga = await import("./ga4");
  storage.set("smartpro:marketing:v1", "yes");
  assert.equal(ga.startAnalytics(), false);
  assert.equal(scripts.length, 0);
  storage.set(ga.analyticsChoiceKey, "yes");
  assert.equal(ga.startAnalytics(), true);
  assert.equal(scripts.length, 1);
  assert.match(scripts[0].src ?? "", /G-TEST12345$/);
  const events = () => browserWindow.dataLayer?.map(entry => Array.from(entry)).filter(entry => entry[0] === "event") ?? [];
  assert.equal(events()[0][1], "page_view");
  assert.equal((events()[0][2] as Record<string, unknown>).page_referrer, "https://example.com/");
  ga.stopAnalytics();
  assert.equal(ga.startAnalytics(), true);
  assert.equal(events().length, 1);
  const items = ga.ecommerce([{ id: "web", name: "Web", category: "Servicios", quantity: 2, unitPrice: 1000 }]);
  assert.equal(ga.trackAnalytics("InitiateCheckout", {}, undefined, "checkout", { items, value: 2000, currency: "CLP" }), true);
  assert.equal(ga.trackAnalytics("InitiateCheckout", {}, undefined, "checkout"), false);
  assert.equal(events()[1][1], "begin_checkout");
  assert.deepEqual((events()[1][2] as Record<string, unknown>).items, items);
  ga.stopAnalytics(true);
  storage.set(ga.analyticsChoiceKey, "no");
  assert.equal(ga.trackAnalytics("Lead"), false);
  assert.equal(ga.startAnalytics(), false);
  assert.equal(events().length, 2);
});
