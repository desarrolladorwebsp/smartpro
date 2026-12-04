import type { AgencyIdentity } from "../agencies/types";

import type { QuoteProposal } from "./proposal";

export const QUOTE_STATUSES = ["DRAFT", "CREATED", "SENT", "ACCEPTED", "REJECTED"] as const;

export type QuoteStatus = (typeof QUOTE_STATUSES)[number];

export const QUOTE_STATUS_LABELS: Record<QuoteStatus, string> = {
  DRAFT: "Borrador",
  CREATED: "Creada",
  SENT: "Enviada",
  ACCEPTED: "Aceptada",
  REJECTED: "Rechazada",
};

export type QuoteDiscountType = "NONE" | "PERCENT" | "AMOUNT";

export type QuoteCatalogItemInput = {
  kind: "catalog";
  planId: string;
  quantity: number;
  unitPrice?: number;
};

export type QuoteCustomItemInput = {
  kind: "custom";
  name: string;
  unitPrice: number;
  quantity: number;
  includedItems: string[];
};

export type QuoteItemInput = QuoteCatalogItemInput | QuoteCustomItemInput;

export type QuoteItemRecord = {
  id: string;
  planId: string | null;
  planName: string;
  categoryName: string;
  subcategoryName: string;
  quantity: number;
  unitPrice: number;
  taxRate: number;
  includedItems: string[];
  subtotal: number;
  tax: number;
  total: number;
  sortOrder: number;
};

export type QuoteRecord = {
  id: string;
  number: string;
  status: QuoteStatus;
  clientId: string | null;
  clientName: string;
  businessId?: string | null;
  contactId?: string | null;
  contactSnapshot?: import("../clients/commercial-clients").ContactSnapshot | null;
  businessRecipient?: import("../clients/business").BusinessRecord | null;
  clientCompany: string;
  clientEmail: string;
  clientPhone: string;
  clientRut: string;
  clientAddress: string;
  publicLinkVersion?: number;
  agencyId: string;
  agency: AgencyIdentity;
  createdByEmail: string;
  notes: string;
  proposal?: QuoteProposal | null;
  validUntil: string | null;
  deliveryBusinessDays: number;
  initialPaymentPercent: number;
  discountType: QuoteDiscountType;
  discountValue: number;
  discountAmount: number;
  subtotal: number;
  tax: number;
  total: number;
  sentAt: string | null;
  createdAt: string;
  updatedAt: string;
  items: QuoteItemRecord[];
};

export type QuoteRecipientInput = {
  clientId?: string | null;
  accountId?: string | null;
};

export function parseQuoteRecipientInput(input: { clientId?: unknown; accountId?: unknown }): QuoteRecipientInput {
  function parseId(value: unknown, maxLength: number): string | null | undefined {
    if (value === undefined || value === null) return value;
    if (typeof value !== "string" || value.trim().length > maxLength) {
      throw new Error("El destinatario de la cotización no es válido.");
    }
    return value.trim() || null;
  }

  return {
    clientId: parseId(input.clientId, 191),
    accountId: parseId(input.accountId, 200),
  };
}

export type QuoteListFilters = {
  businessId?: string;
  individualOnly?: boolean;
  query?: string;
  status?: QuoteStatus | "ALL";
  clientId?: string;
  from?: string;
  to?: string;
};

export type QuoteCatalogPlan = {
  id: string;
  name: string;
  categoryId: string;
  categoryName: string;
  subcategoryId: string;
  subcategoryName: string;
  price: number;
  taxRate: number;
  taxLabel: string;
  summary: string;
  items: string[];
};

export type QuoteCatalogGroup = {
  id: string;
  name: string;
  plans: QuoteCatalogPlan[];
};

export function isQuoteStatus(value: unknown): value is QuoteStatus {
  return QUOTE_STATUSES.includes(value as QuoteStatus);
}

export function getQuoteStatusLabel(status: QuoteStatus): string {
  return QUOTE_STATUS_LABELS[status];
}
