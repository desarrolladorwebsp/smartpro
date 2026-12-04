import test from "node:test";
import assert from "node:assert/strict";

import { buildQuotePaymentUrls, createQuoteAccessToken, verifyQuoteAccessToken } from "./access";

const SECRET = "quote-access-test-secret";

test("el token HMAC identifica la cotización y rechaza firmas ajenas", () => {
  const token = createQuoteAccessToken("quote-1", SECRET);
  assert.ok(token);
  assert.deepEqual(verifyQuoteAccessToken(token, SECRET), { quoteId: "quote-1", linkVersion: 0 });
  assert.equal(verifyQuoteAccessToken(token, "otra-clave"), null);
  assert.equal(verifyQuoteAccessToken("token-invalido", SECRET), null);
  assert.equal(verifyQuoteAccessToken("", SECRET), null);
});

test("la revisión se firma y los enlaces anteriores se interpretan como revisión cero", () => {
  const original = createQuoteAccessToken("quote-1", SECRET);
  const reassigned = createQuoteAccessToken("quote-1", SECRET, 1);
  assert.ok(original && reassigned);
  assert.notEqual(original, reassigned);
  assert.deepEqual(verifyQuoteAccessToken(original, SECRET), { quoteId: "quote-1", linkVersion: 0 });
  assert.deepEqual(verifyQuoteAccessToken(reassigned, SECRET), { quoteId: "quote-1", linkVersion: 1 });
  assert.equal(verifyQuoteAccessToken(`${reassigned.split(".")[0]}.${original.split(".")[1]}`, SECRET), null);
});

test("las URLs de pago no incluyen el monto ni el id crudo de la cotización", () => {
  const previousSecret = process.env.ADMIN_SESSION_SECRET;
  process.env.ADMIN_SESSION_SECRET = SECRET;

  try {
    const urls = buildQuotePaymentUrls({ id: "quote-secreta" }, "https://smartpro.cl");
    assert.ok(urls);
    assert.match(urls.viewUrl, /^https:\/\/smartpro\.cl\/cotizacion\//);
    assert.match(urls.webpayUrl, /pago=webpay/);
    assert.match(urls.mercadoPagoUrl, /pago=mercadopago/);
    assert.match(urls.bankUrl, /#datos-bancarios/);
    assert.doesNotMatch(urls.viewUrl, /quote-secreta/);
    assert.doesNotMatch(urls.webpayUrl, /119000|monto|amount/i);
  } finally {
    if (previousSecret === undefined) {
      delete process.env.ADMIN_SESSION_SECRET;
    } else {
      process.env.ADMIN_SESSION_SECRET = previousSecret;
    }
  }
});
