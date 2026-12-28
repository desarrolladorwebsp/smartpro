import test from "node:test";
import assert from "node:assert/strict";
import { contactSignal, verifyContact } from "./protection";

const real = { name: "Ángela De la Cruz", email: "ana@example.test", phone: "+54 11 1234 1234",
  company: "Sistemas LLC", message: "Quiero cotizar una campaña de redes." };

test("acepta nombres, acrónimos, empresas y teléfonos internacionales sin descartar consultas", () => {
  assert.equal(contactSignal(real, ""), null);
  assert.equal(contactSignal({ ...real, name: "QwErTyUiOpAsDfGh", company: "" }, ""), null);
  assert.equal(contactSignal({ ...real, message: "DESARROLLOWEBPARAEMPRESAS" }, ""), null);
  assert.ok(contactSignal(real, "https://example.test"));
  assert.ok(contactSignal({ ...real, name: "QwErTyUiOpAsDfGh", message: "TaRxYuLcOsTePwErQf" }, ""));
});

test("Turnstile exige token válido para la acción y el dominio, sin datos de contacto", async (t) => {
  process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "qa";
  process.env.TURNSTILE_SECRET_KEY = "qa";
  let result = { success: true, hostname: "smartpro.cl", action: "contact" };
  const calls: RequestInit[] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    calls.push(init);
    if (result.hostname === "offline") throw new Error();
    return Response.json(result);
  });
  for (const token of [null, {}, "", "a".repeat(2049)]) assert.ok(await verifyContact(token));
  assert.equal(calls.length, 0);
  assert.equal(await verifyContact("token"), null);
  assert.deepEqual([...(calls[0].body as URLSearchParams).keys()], ["secret", "response"]);
  for (const change of [{ success: false }, { action: "login" }, { hostname: "other.test" }, { hostname: "offline" }]) {
    result = { success: true, action: "contact", hostname: "smartpro.cl", ...change };
    assert.ok(await verifyContact("token"));
  }
});
