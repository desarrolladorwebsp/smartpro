import test from "node:test";
import assert from "node:assert/strict";
import { strFromU8, unzipSync } from "fflate";
import { createKit } from "./kit";
import { validEvent } from "./contract";

test("Kit generado, consentimiento, acciones, rechazo de conversiones y retiro", async () => {
  const files = unzipSync(await createKit("demo.example", "sales", "http://127.0.0.1:3218"));
  const source = strFromU8(files["browser.mjs"]);
  const { startAnalytics } = await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));
  assert.ok(!source.includes("SMARTPRO_ANALYTICS_SECRET"));
  assert.equal(
    startAnalytics(() => false),
    null,
  );
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key),
    setItem: (key: string, v: string) => values.set(key, v),
    removeItem: (key: string) => values.delete(key),
  };
  const calls: RequestInit[] = [];
  const doc = Object.assign(new EventTarget(), { referrer: "", hidden: false, querySelectorAll: () => [] });
  const globals = {
    document: doc,
    window: new EventTarget(),
    localStorage: storage,
    sessionStorage: storage,
    innerWidth: 390,
    location: new URL("https://demo.example/privado?utm_medium=cpc&email=demo@example.test"),
    IntersectionObserver: class {
      disconnect() {}
    },
    fetch: async (url: string, init: RequestInit) => {
      assert.equal(url, "/api/medicion");
      calls.push(init);
      return new Response(null, { status: 204 });
    },
  };
  const previous = new Map(Object.keys(globals).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  let enabled = true;
  const tracker = (() => {
    for (const [key, value] of Object.entries(globals))
      Object.defineProperty(globalThis, key, { configurable: true, value });
    return startAnalytics(() => enabled);
  })();
  try {
    Object.assign(doc, { form: {} });
    for (let i = 0; i < 2; i++) doc.dispatchEvent(new Event("input"));
    doc.dispatchEvent(new Event("submit"));
    tracker.track("lead");
    tracker.track("booking");
    tracker.track("purchase", 900);
    tracker.track("contact_click");
    await tracker.flush();
    const submitted = String(calls[0].body);
    assert.ok(!/privado|email|@/.test(submitted));
    const sent = JSON.parse(submitted);
    assert.deepEqual(
      sent.map((e: { name: string }) => e.name),
      ["page_view", "form_start", "form_attempt", "contact_click"],
    );
    assert.equal(sent[0].channel, "paid");
    assert.equal(sent[0].device, "mobile");
    assert.ok(sent.every((e: unknown) => validEvent(e)));
    tracker.track("form_view");
    enabled = false;
    await tracker.flush();
    assert.equal(calls.length, 1);
    tracker.stop(true);
    assert.equal(values.size, 0);
    assert.equal(tracker.context(), null);
  } finally {
    tracker.stop(true);
    for (const [key, desc] of previous)
      if (desc) Object.defineProperty(globalThis, key, desc);
      else Reflect.deleteProperty(globalThis, key);
  }
});
