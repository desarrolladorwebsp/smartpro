import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { confirmedPurchase, receiptCookie, receiptOrder } from "@/lib/measurement/receipt";
import { ecommerce } from "@/lib/measurement/ga4";
import { getOrderRecord } from "@/lib/orders/repository";
import { getWebpayEnvironment } from "@/lib/webpay/config";

export async function POST(request: NextRequest) {
  const secret = process.env.ADMIN_SESSION_SECRET?.trim();
  const id = receiptOrder(request.cookies.get(receiptCookie)?.value, secret);
  if (request.headers.get("x-sp-measurement") !== "yes" || !id || !secret)
    return new NextResponse(null, { status: 204 });
  if (request.headers.get("x-sp-clear") === "yes") {
    const response = new NextResponse(null, { status: 204 });
    response.cookies.delete(receiptCookie);
    return response;
  }
  const order = await getOrderRecord(id);
  if (!order) return new NextResponse(null, { status: 204 });
  const live = order.paymentMethod === "transbank"
    ? getWebpayEnvironment() === "production"
    : Boolean(process.env.MERCADOPAGO_ACCESS_TOKEN?.trim().startsWith("APP_USR-"));
  const purchase = confirmedPurchase(order, live, secret);
  return NextResponse.json(purchase && { ...purchase, analytics: {
    value: order.subtotal, tax: order.tax, currency: "CLP", items: ecommerce(order.items),
  } }, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
