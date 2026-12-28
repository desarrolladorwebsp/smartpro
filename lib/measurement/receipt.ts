import { createHmac, timingSafeEqual } from "node:crypto";
import type { NextResponse } from "next/server";
import type { CustomerOrder } from "../orders/repository";

export const receiptCookie = "sp_web_checkout";
const lifetime = 86400;
const sign = (data: string, secret: string) =>
  createHmac("sha256", secret).update("smartpro:checkout:v1:" + data).digest("hex");

export function issueReceipt(id: string, secret: string, now = Date.now()) {
  const body = id + "." + (now + lifetime * 1000);
  return body + "." + sign(body, secret);
}

export function receiptOrder(receipt?: string, secret = process.env.ADMIN_SESSION_SECRET?.trim(), now = Date.now()) {
  if (!secret || !receipt || !/^SP-\d{4}-\d{6}\.\d{13}\.[a-f0-9]{64}$/.test(receipt)) return;
  const [id, expires, signature] = receipt.split(".");
  if (Number(expires) <= now) return;
  if (timingSafeEqual(Buffer.from(signature), Buffer.from(sign(id + "." + expires, secret)))) return id;
}

// Issued only by the direct storefront, after a gateway creates a session.
export function withReceipt(request: Request, response: NextResponse, order: CustomerOrder) {
  const secret = process.env.ADMIN_SESSION_SECRET?.trim();
  if ((process.env.NEXT_PUBLIC_META_PIXEL_ID || process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID) && secret && request.headers.get("x-sp-measurement") === "yes" && !order.quoteId && !order.apiClientId) {
    response.cookies.set(receiptCookie, issueReceipt(order.id, secret), {
      httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: lifetime,
    });
  }
  return response;
}

type Payment = Pick<CustomerOrder, "id" | "paymentStatus" | "paymentMethod" | "total" | "quoteId" |
  "apiClientId" | "processedPaymentKeys" | "webpayToken" | "mercadopagoPaymentId">;

export function confirmedPurchase(order: Payment, live: boolean, secret: string) {
  const value = Math.round(order.total);
  if (!live || !secret || !Number.isSafeInteger(value) || value < 1 || order.paymentStatus !== "paid" ||
      order.apiClientId || order.quoteId) return null;
  const key = order.paymentMethod === "transbank" && order.webpayToken
    ? "webpay:" + order.webpayToken + ":authorized"
    : order.paymentMethod === "mercadopago" && order.mercadopagoPaymentId
      ? order.mercadopagoPaymentId + ":approved" : null;
  if (!key || !order.processedPaymentKeys?.includes(key)) return null;
  return { eventID: sign("purchase:" + order.id, secret), value, currency: "CLP" };
}
