import assert from "node:assert/strict";
import test from "node:test";
import { INTERNAL_CONSENT_KEY } from "./contract";
import { internalHeaders, startInternal, stopInternal, trackDetail, trackInternal } from "./client";

test("solo el consentimiento propio habilita la captura y al retirarlo se descarta la sesión", () => {
  const store = new Map([["smartpro:analytics:v1", "yes"], ["smartpro:marketing:v1", "yes"]]);
  const calls: RequestInit[] = [];
  const location = new URL("https://smartpro.cl/?utm_source=instagram&utm_campaign=verano&utm_content=video");
  const globals = {
    window: { innerWidth: 390 }, location, document: { referrer: "" },
    localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k) },
    fetch: async (url: string, init: RequestInit) => {
      assert.equal(url, "/api/measurement/internal");
      calls.push(init);
      return new Response(null, { status: 204 });
    },
  };
  const previous = new Map(Object.keys(globals).map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  try {
    for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, value });
    assert.equal(startInternal(), false);
    assert.deepEqual(internalHeaders(), {});
    assert.equal(calls.length, 0);
    store.set(INTERNAL_CONSENT_KEY, "yes");
    assert.ok(startInternal());
    assert.ok(startInternal());
    assert.ok(trackInternal("form_view", "form:view"));
    assert.equal(trackInternal("form_view", "form:view"), false);
    assert.ok(trackDetail("form_field", "name"));
    assert.equal(calls.length, 3);
    assert.ok(calls.every(c => c.credentials === "omit" && c.referrerPolicy === "no-referrer"));
    const first = JSON.parse(String(calls[0].body)).session;
    assert.equal(first.device, "mobile");
    assert.equal(first.campaign, "verano");
    assert.equal(first.source, "Instagram");
    store.set(INTERNAL_CONSENT_KEY, "no");
    stopInternal(true);
    assert.equal(trackInternal("form_start"), false);
    assert.deepEqual(internalHeaders(), {});
    store.set(INTERNAL_CONSENT_KEY, "yes");
    assert.ok(startInternal());
    assert.notEqual(JSON.parse(String(calls[3].body)).session.visitorId, first.visitorId);
    location.pathname = "/dashboard/analitica";
    assert.equal(startInternal(), false);
    assert.equal(calls.length, 4);
  } finally {
    stopInternal(true);
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});
