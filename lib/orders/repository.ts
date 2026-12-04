import type { Order, OrderItem, Prisma } from "@prisma/client";

import { getPrismaClient } from "../db";
import { notifyOrderCreated, notifyOrderPaid } from "../notifications/events";
import { quoteItemsGross } from "../quotes/pricing";
import { CheckoutValidationError } from "./checkout";
import { lockQuoteForPayment } from "./quote-payment-lock";
import { buildOrderItems, buildOrderTotals, generateOrderId, TAX_RATE, type CartItemDraft } from "./service";

export type CustomerOrder = {
  id: string;
  createdAt: string;
  orderStatus: "pending" | "confirmed" | "cancelled";
  status: "pending" | "confirmed" | "cancelled";
  customer: {
    name: string;
    email: string;
    phone: string;
    company?: string;
  };
  items: CartItemDraft[];
  subtotal: number;
  tax: number;
  total: number;
  paymentStatus: "pending" | "paid" | "failed" | "cancelled";
  paymentMethod: "simulated" | "transbank" | "mercadopago";
  preferenceId?: string;
  mercadopagoPaymentId?: string;
  webpayToken?: string;
  processedPaymentKeys?: string[];
  notificationEmailSentAt?: string;
  quoteId?: string;
  apiClientId?: string;
  apiReturnUrl?: string;
  apiExternalReference?: string;
};

const ORDER_INCLUDE = {
  items: {
    orderBy: { id: "asc" as const },
  },
} as const;

type OrderWithItems = Order & { items: OrderItem[] };

function getPrisma() {
  const client = getPrismaClient();

  if (!client) {
    throw new Error("No hay conexión a la base de datos.");
  }

  return client;
}

function decimalToNumber(value: Prisma.Decimal | number | null | undefined): number {
  if (typeof value === "number") {
    return value;
  }

  if (value == null) {
    return 0;
  }

  return Number(value);
}

function parseProcessedPaymentKeys(value: Prisma.JsonValue | null | undefined): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.filter((entry): entry is string => typeof entry === "string");
}

function normalizePaymentMethod(value: string | undefined | null): CustomerOrder["paymentMethod"] {
  if (value === "simulated" || value === "transbank" || value === "mercadopago") {
    return value;
  }

  return "transbank";
}

function normalizePaymentStatus(value: string | undefined | null): CustomerOrder["paymentStatus"] {
  if (value === "pending" || value === "paid" || value === "failed" || value === "cancelled") {
    return value;
  }

  return "pending";
}

function normalizeOrderStatus(value: string | undefined | null): CustomerOrder["orderStatus"] {
  if (value === "pending" || value === "confirmed" || value === "cancelled") {
    return value;
  }

  return "pending";
}

function buildItemCreateInput(items: CartItemDraft[]) {
  return buildOrderItems(items).map((item) => ({
    serviceId: item.id,
    name: item.name,
    category: item.category,
    quantity: item.quantity,
    unitPrice: item.unitPrice,
    priceDisplay: item.priceDisplay ?? null,
    taxRate: item.taxRate ?? TAX_RATE,
    source: item.source ?? null,
    subtotal: item.subtotal,
    tax: item.tax,
    total: item.total,
  }));
}

function rowToCustomerOrder(row: OrderWithItems): CustomerOrder {
  const orderStatus = row.orderStatus;

  return {
    id: row.id,
    createdAt: row.createdAt.toISOString(),
    orderStatus,
    status: orderStatus,
    customer: {
      name: row.customerName,
      email: row.customerEmail,
      phone: row.customerPhone,
      company: row.customerCompany ?? undefined,
    },
    items: row.items.map((item) => ({
      id: item.serviceId ?? item.id,
      name: item.name,
      category: item.category,
      quantity: item.quantity,
      unitPrice: decimalToNumber(item.unitPrice),
      priceDisplay: item.priceDisplay ?? undefined,
      taxRate: decimalToNumber(item.taxRate),
      source: item.source ?? undefined,
    })),
    subtotal: decimalToNumber(row.subtotal),
    tax: decimalToNumber(row.tax),
    total: decimalToNumber(row.total),
    paymentStatus: row.paymentStatus,
    paymentMethod: normalizePaymentMethod(row.paymentMethod),
    preferenceId: row.preferenceId ?? undefined,
    mercadopagoPaymentId: row.mercadopagoPaymentId ?? undefined,
    webpayToken: row.webpayToken ?? undefined,
    processedPaymentKeys: parseProcessedPaymentKeys(row.processedPaymentKeys),
    notificationEmailSentAt: row.notificationEmailSentAt?.toISOString(),
    quoteId: row.quoteId ?? undefined,
    apiClientId: row.apiClientId ?? undefined,
    apiReturnUrl: row.apiReturnUrl || undefined,
    apiExternalReference: row.apiExternalReference || undefined,
  };
}

export async function listOrders(): Promise<CustomerOrder[]> {
  const rows = await getPrisma().order.findMany({
    include: ORDER_INCLUDE,
    orderBy: { createdAt: "desc" },
  });

  return rows.map(rowToCustomerOrder);
}

export async function getOrderRecord(orderId: string): Promise<CustomerOrder | null> {
  const row = await getPrisma().order.findUnique({
    where: { id: orderId },
    include: ORDER_INCLUDE,
  });

  return row ? rowToCustomerOrder(row) : null;
}

export async function findOrderByPreferenceId(preferenceId: string): Promise<CustomerOrder | null> {
  const row = await getPrisma().order.findUnique({
    where: { preferenceId },
    include: ORDER_INCLUDE,
  });

  return row ? rowToCustomerOrder(row) : null;
}

export async function findOrderByMercadoPagoPaymentId(paymentId: string): Promise<CustomerOrder | null> {
  const row = await getPrisma().order.findUnique({
    where: { mercadopagoPaymentId: paymentId },
    include: ORDER_INCLUDE,
  });

  return row ? rowToCustomerOrder(row) : null;
}

export async function findOrderByWebpayToken(token: string): Promise<CustomerOrder | null> {
  const normalized = token.trim();
  if (!normalized) {
    return null;
  }

  const row = await getPrisma().order.findUnique({
    where: { webpayToken: normalized },
    include: ORDER_INCLUDE,
  });

  return row ? rowToCustomerOrder(row) : null;
}

export async function createOrderRecord(
  orderInput: Omit<CustomerOrder, "id" | "createdAt" | "status" | "orderStatus"> & {
    id?: string;
    createdAt?: string;
    status?: CustomerOrder["status"];
    orderStatus?: CustomerOrder["orderStatus"];
    paymentMethod?: CustomerOrder["paymentMethod"];
    quoteLinkVersion?: number;
    quoteUpdatedAt?: string;
  },
): Promise<CustomerOrder> {
  const safeItems = Array.isArray(orderInput.items) ? orderInput.items : [];
  const { quoteId, quoteLinkVersion, quoteUpdatedAt } = orderInput;
  const totals = quoteId
    ? { subtotal: orderInput.subtotal, tax: orderInput.tax, total: orderInput.total }
    : buildOrderTotals(safeItems);
  if (quoteId) {
    const itemTotals = quoteItemsGross(buildOrderItems(safeItems));
    if (Math.round(totals.total) < 1 || Math.round(itemTotals.total) !== Math.round(totals.total)) {
      throw new CheckoutValidationError("El monto del pago no coincide con la cotización.");
    }
  }
  const orderStatus = normalizeOrderStatus(orderInput.orderStatus ?? orderInput.status);
  const paymentStatus = normalizePaymentStatus(orderInput.paymentStatus);
  const createdAt = orderInput.createdAt ? new Date(orderInput.createdAt) : undefined;

  const wasPaid = paymentStatus === "paid";
  const createOrderArgs = {
    data: {
      id: orderInput.id ?? generateOrderId(),
      ...(createdAt ? { createdAt } : {}),
      orderStatus,
      customerName: String(orderInput.customer.name ?? "").trim(),
      customerEmail: String(orderInput.customer.email ?? "").trim(),
      customerPhone: String(orderInput.customer.phone ?? "").trim(),
      customerCompany: orderInput.customer.company ? String(orderInput.customer.company).trim() : null,
      subtotal: totals.subtotal,
      tax: totals.tax,
      total: totals.total,
      paymentStatus,
      paymentMethod: normalizePaymentMethod(orderInput.paymentMethod),
      preferenceId: orderInput.preferenceId ?? null,
      mercadopagoPaymentId: orderInput.mercadopagoPaymentId ?? null,
      webpayToken: orderInput.webpayToken ?? null,
      quoteId: orderInput.quoteId ?? null,
      apiClientId: orderInput.apiClientId ?? null,
      apiReturnUrl: orderInput.apiReturnUrl ?? "",
      apiExternalReference: orderInput.apiExternalReference ?? "",
      processedPaymentKeys: orderInput.processedPaymentKeys ?? [],
      notificationEmailSentAt: orderInput.notificationEmailSentAt
        ? new Date(orderInput.notificationEmailSentAt)
        : null,
      items: {
        create: buildItemCreateInput(safeItems),
      },
    },
    include: ORDER_INCLUDE,
  };

  const db = getPrisma();
  const row = quoteId
    ? await db.$transaction(async (tx) => {
        const quote = await lockQuoteForPayment(tx, quoteId);
        if (!quote?.clientId ||
          (quoteLinkVersion !== undefined && quote.publicLinkVersion !== quoteLinkVersion) ||
          (quoteUpdatedAt !== undefined && quote.updatedAt.toISOString() !== quoteUpdatedAt)) {
          throw new CheckoutValidationError("La cotización cambió. Actualiza la página antes de pagar.");
        }

        return tx.order.create(createOrderArgs);
      })
    : await db.order.create(createOrderArgs);

  const order = rowToCustomerOrder(row);
  await notifyOrderCreated(order);
  if (wasPaid) {
    await notifyOrderPaid(order);
  }
  return order;
}

export async function updateOrderRecord(
  orderId: string,
  updates: Partial<Omit<CustomerOrder, "id" | "customer" | "items">> & {
    customer?: CustomerOrder["customer"];
    items?: CartItemDraft[];
  },
): Promise<CustomerOrder | null> {
  const existing = await getPrisma().order.findUnique({
    where: { id: orderId },
    include: ORDER_INCLUDE,
  });

  if (!existing) {
    return null;
  }

  const nextOrderStatus = normalizeOrderStatus(updates.orderStatus ?? updates.status ?? existing.orderStatus);
  const data: Prisma.OrderUpdateInput = {
    orderStatus: nextOrderStatus,
    paymentStatus: normalizePaymentStatus(updates.paymentStatus ?? existing.paymentStatus),
    paymentMethod: normalizePaymentMethod(updates.paymentMethod ?? existing.paymentMethod),
    preferenceId: updates.preferenceId === undefined ? existing.preferenceId : updates.preferenceId,
    mercadopagoPaymentId:
      updates.mercadopagoPaymentId === undefined ? existing.mercadopagoPaymentId : updates.mercadopagoPaymentId,
    webpayToken: updates.webpayToken === undefined ? existing.webpayToken : updates.webpayToken,
    processedPaymentKeys: updates.processedPaymentKeys ?? parseProcessedPaymentKeys(existing.processedPaymentKeys),
    notificationEmailSentAt:
      updates.notificationEmailSentAt === undefined
        ? existing.notificationEmailSentAt
        : updates.notificationEmailSentAt
          ? new Date(updates.notificationEmailSentAt)
          : null,
    ...(updates.quoteId !== undefined
      ? {
          quote: updates.quoteId ? { connect: { id: updates.quoteId } } : { disconnect: true },
        }
      : {}),
  };

  if (updates.customer) {
    data.customerName = String(updates.customer.name ?? existing.customerName).trim();
    data.customerEmail = String(updates.customer.email ?? existing.customerEmail).trim();
    data.customerPhone = String(updates.customer.phone ?? existing.customerPhone).trim();
    data.customerCompany = updates.customer.company
      ? String(updates.customer.company).trim()
      : existing.customerCompany;
  }

  if (updates.items) {
    const totals = buildOrderTotals(updates.items);
    data.subtotal = totals.subtotal;
    data.tax = totals.tax;
    data.total = totals.total;
    data.items = {
      deleteMany: {},
      create: buildItemCreateInput(updates.items),
    };
  }

  const row = await getPrisma().order.update({
    where: { id: orderId },
    data,
    include: ORDER_INCLUDE,
  });

  const order = rowToCustomerOrder(row);
  const becamePaid = existing.paymentStatus !== "paid" && order.paymentStatus === "paid";
  if (becamePaid) {
    await notifyOrderPaid(order);
  }
  return order;
}

export async function updateOrderStatus(
  orderId: string,
  updates: Partial<Pick<CustomerOrder, "orderStatus" | "status" | "paymentStatus" | "paymentMethod">>,
): Promise<CustomerOrder | null> {
  return updateOrderRecord(orderId, updates);
}

export async function deleteOrderRecord(orderId: string): Promise<void> {
  await getPrisma().order.delete({ where: { id: orderId } }).catch(() => undefined);
}
