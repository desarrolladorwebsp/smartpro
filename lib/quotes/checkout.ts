import { CheckoutValidationError, normalizeCustomer } from "../orders/checkout";
import { buildOrderItems, formatCurrency, TAX_RATE, type CartItemDraft } from "../orders/service";
import { quoteDepositAmounts } from "./fields";
import { PAYMENT_SETUP_NOTICE } from "./proposal";
import { applyQuoteDiscount, quoteItemsGross } from "./pricing";
import { canPayQuote, isQuoteExpired } from "./status";
import type { QuoteRecord } from "./types";

export const QUOTE_PAYMENT_REQUIRES_CONTACT =
  "El pago en línea estará disponible cuando SmartPro asocie un cliente con datos de contacto completos a esta cotización.";

export type QuoteCheckoutOrder = {
  customer: ReturnType<typeof normalizeCustomer>;
  items: CartItemDraft[];
  subtotal: number;
  tax: number;
  total: number;
};

function getQuotePaymentCustomer(quote: QuoteRecord) {
  if (!quote.clientId) return null;

  try {
    return normalizeCustomer({
      name: quote.clientName || quote.clientCompany,
      email: quote.clientEmail,
      phone: quote.clientPhone,
      company: quote.clientCompany,
    });
  } catch (error) {
    if (error instanceof CheckoutValidationError) return null;
    throw error;
  }
}

export function hasQuotePaymentRecipient(quote: QuoteRecord): boolean {
  return Boolean(getQuotePaymentCustomer(quote));
}

export function getQuotePaymentBlockReason(quote: QuoteRecord, alreadySold = false): string | null {
  if (quote.status === "REJECTED") {
    return "Esta cotización ya no está disponible para pago.";
  }

  if (quote.status === "DRAFT") {
    return "Esta cotización aún no está disponible para pago en línea.";
  }

  if (!canPayQuote(quote.status)) {
    return "Esta cotización ya no está disponible para pago.";
  }

  if (isQuoteExpired(quote.validUntil)) {
    return "Esta cotización venció y ya no se puede pagar en línea.";
  }

  if (alreadySold) {
    return "Esta cotización ya fue registrada como venta.";
  }

  if (!hasQuotePaymentRecipient(quote)) return QUOTE_PAYMENT_REQUIRES_CONTACT;
  if (quote.proposal) return PAYMENT_SETUP_NOTICE;

  if (!quote.items.length || Math.round(quote.total) < 1) {
    return "Esta cotización no tiene un monto pagable.";
  }

  return null;
}

export function buildQuoteCheckoutOrder(quote: QuoteRecord): QuoteCheckoutOrder {
  const customer = getQuotePaymentCustomer(quote);
  if (!customer) throw new CheckoutValidationError(QUOTE_PAYMENT_REQUIRES_CONTACT);
  if (quote.proposal) throw new CheckoutValidationError(PAYMENT_SETUP_NOTICE);

  const items = quote.items.map((item) => ({
    id: item.planId || item.id,
    name: item.planName,
    category: item.categoryName || "Servicios",
    quantity: item.quantity,
    unitPrice: item.unitPrice,
    priceDisplay: formatCurrency(item.unitPrice),
    taxRate: item.taxRate,
    source: "quote",
  }));

  if (!items.length) {
    throw new CheckoutValidationError("La cotización no incluye servicios pagables.");
  }

  const totals = applyQuoteDiscount(quoteItemsGross(buildOrderItems(items)), {
    type: quote.discountType,
    value: quote.discountValue,
  });

  if (Math.round(totals.total) !== Math.round(quote.total)) {
    throw new CheckoutValidationError("Los montos de la cotización no coinciden con los registrados.");
  }

  const deposit = quoteDepositAmounts(quote);
  if (deposit.isFull) {
    const payableItems = totals.discountAmount > 0 ? [{
      id: quote.id,
      name: `Cotización ${quote.number}`,
      category: "Cotización",
      quantity: 1,
      unitPrice: quote.subtotal,
      priceDisplay: formatCurrency(quote.subtotal),
      taxRate: quote.tax / quote.subtotal,
      source: "quote",
    }] : items;

    return {
      customer,
      items: payableItems,
      subtotal: quote.subtotal,
      tax: quote.tax,
      total: quote.total,
    };
  }

  return {
    customer,
    items: [
      {
        id: `abono-${quote.id}`,
        name: `Abono inicial ${deposit.percent}% — ${quote.number}`,
        category: "Abono",
        quantity: 1,
        unitPrice: deposit.subtotal,
        priceDisplay: formatCurrency(deposit.subtotal),
        taxRate: deposit.subtotal > 0 ? deposit.tax / deposit.subtotal : TAX_RATE,
        source: "quote-abono",
      },
    ],
    subtotal: deposit.subtotal,
    tax: deposit.tax,
    total: deposit.total,
  };
}
