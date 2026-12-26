import assert from "node:assert/strict";
import test from "node:test";
import { confirmedPurchase, issueReceipt, receiptOrder } from "./receipt";
import { safePage } from "./pixel";

test("Only eligible public URLs can load the pixel", () => {
  const allowed = (path: string) => safePage(new URL(path, "https://smartpro.cl"));
  for (const path of ["/", "/#servicios", "/?utm_source=meta&fbclid=abc-123", "/tarifario",
    "/checkout", "/checkout/result?status=pending&web=1"]) assert.ok(allowed(path), path);
  for (const path of ["/login", "/dashboard", "/pagar/token", "/cotizacion/123", "/?email=ana",
    "/?servicio=user%40example.com", "/#token=123", "/checkout/result?status=approved&orderId=SP-2026-123456"])
    assert.equal(allowed(path), false, path);
});

test("An unsigned, modified or expired receipt cannot identify an order", () => {
  const receipt = issueReceipt("SP-2026-123456", "test");
  assert.equal(receiptOrder(receipt, "test"), "SP-2026-123456");
  for (const input of [undefined, "SP-2026-123456", receipt.replace("123456", "123457"), receipt + "0"])
    assert.equal(receiptOrder(input, "test"), undefined);
  assert.equal(receiptOrder(receipt, "other"), undefined);
  assert.equal(receiptOrder(receipt, "test", Date.now() + 86400001), undefined);
});

const webpay: Parameters<typeof confirmedPurchase>[0] = {
  id: "SP-2026-123456", paymentStatus: "paid", paymentMethod: "transbank", total: 19000,
  webpayToken: "token", processedPaymentKeys: ["webpay:token:authorized"],
};

test("Confirmed gateway events use a stable opaque purchase ID and disclose only the amount", () => {
  const purchase = confirmedPurchase(webpay, true, "test");
  assert.ok(purchase);
  assert.match(purchase.eventID, /^[0-9a-f]{64}$/);
  assert.deepEqual(purchase, { eventID: purchase.eventID, value: 19000, currency: "CLP" });
  assert.deepEqual(confirmedPurchase(webpay, true, "test"), purchase);
  assert.deepEqual(confirmedPurchase({ ...webpay, paymentMethod: "mercadopago", mercadopagoPaymentId: "99",
    processedPaymentKeys: ["99:approved"] }, true, "test"), purchase);
});

test("Declines, pending, manual, simulated and assisted orders are not purchases", () => {
  const excluded: Partial<typeof webpay>[] = [{ paymentStatus: "pending" }, { paymentStatus: "cancelled" }, { paymentStatus: "failed" },
    { paymentMethod: "simulated" }, { processedPaymentKeys: [] }, { quoteId: "q" }, { apiClientId: "a" },
    { total: 0 }, { paymentMethod: "mercadopago", mercadopagoPaymentId: "55" }];
  for (const changes of excluded)
    assert.equal(confirmedPurchase({ ...webpay, ...changes }, true, "test"), null);
  assert.equal(confirmedPurchase(webpay, false, "test"), null);
});
