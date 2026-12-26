import { projectForSale } from "../tracking/sale";
import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";

import { prisma } from "../db";
import { parseBusinessRecipient } from "../clients/business";
import { parseCommercialClientId, parseContactSnapshot, recordBelongsToClient } from "../clients/commercial-clients";
import { resolveCommercialRecipient } from "../clients/commercial-recipient";
import { getAgencySnapshot } from "../agencies/repository";
import { ensureAgencySchema } from "../agencies/schema";
import { getSmartProFallback, parseAgencyIdentity, SMARTPRO_AGENCY_ID } from "../agencies/types";
import { getClientById } from "../clients/repository";
import { notifyPaymentReceived, notifySaleRegistered } from "../notifications/events";
import { lockQuoteForPayment } from "../orders/quote-payment-lock";
import { getQuoteById, listQuotes } from "../quotes/repository";
import { assertQuoteConvertible, getQuoteSaleConversionCheck } from "./conversion";
import { nextSaleNumber } from "./numbering";
import { getBalanceDue, parseSalePaymentAmount, sumPaidAmount } from "./balances";
import { parseSaleClpInput } from "./amounts";
import { ensureSaleReceiptStorage, removeSaleReceiptUpload, saveSaleReceiptUpload, validateSaleReceiptUpload } from "./receipt";
import { ensureSalePaymentTable, withSalePaymentTable } from "./schema";
import { buildSalesSummary } from "./summary";
import type { SalesPeriod } from "./summary";
import {
  isSaleManualPaymentMethod,
  isSalePaymentMethod,
  isSalePaymentSource,
  isSaleSource,
  isSaleStatus,
  LIOREN_INVOICE_STATUSES,
  calculateNetSaleAmounts,
  normalizeSaleQuoteAmounts,
  parseSaleObservation,
  withSalePaymentTotals,
  type QuoteForSaleConversion,
  type SaleManualPaymentMethod,
  type SalePaymentMethod,
  type SalePaymentRecord,
  type SalePaymentSource,
  type SaleRecord,
  type SaleSource,
  type LiorenInvoiceDraft,
  type LiorenInvoiceStatus,
  type LiorenInvoiceType,
} from "./types";

export { getSaleStatusLabel, type QuoteForSaleConversion, type SaleRecord, type SaleSource, type SaleStatus } from "./types";

type SaleRow = Prisma.SaleGetPayload<{ include: typeof saleInclude }>;

function getPrisma() {
  if (!prisma) {
    throw new Error("No hay conexión a la base de datos.");
  }

  return prisma;
}

function decimalToNumber(value: Prisma.Decimal | number | null | undefined): number {
  if (value == null) return 0;
  return Number(value);
}

function toPaymentRecord(row: SaleRow["payments"][number]): SalePaymentRecord {
  return {
    id: row.id,
    saleId: row.saleId,
    amount: decimalToNumber(row.amount),
    method: isSalePaymentMethod(row.method) ? row.method : "other",
    paidAt: row.paidAt.toISOString(),
    receiptPath: row.receiptPath,
    receiptFileName: row.receiptFileName,
    orderId: row.orderId ?? null,
    source: isSalePaymentSource(row.source) ? row.source : "MANUAL",
    createdByEmail: row.createdByEmail,
    observation: row.observation,
  };
}

function toSaleRecord(row: SaleRow): SaleRecord {
  const invoiceDelivery = row as SaleRow & {
    liorenInvoicePdf?: string | null;
    liorenInvoiceEmailSentAt?: Date | null;
    liorenInvoiceEmailError?: string | null;
  };
  const executiveName = row.executive
    ? `${row.executive.firstName} ${row.executive.lastName ?? ""}`.trim() || row.executive.email
    : "Sin asignar";

  const payments = [...row.payments]
    .sort((a, b) => a.paidAt.getTime() - b.paidAt.getTime())
    .map(toPaymentRecord);

  let invoiceDraft: LiorenInvoiceDraft | null = null;
  try {
    invoiceDraft = row.liorenInvoiceDraft ? JSON.parse(row.liorenInvoiceDraft) as LiorenInvoiceDraft : null;
  } catch {
    invoiceDraft = null;
  }

  const businessRecipient = parseBusinessRecipient(row.businessRecipient);
  const contactSnapshot = parseContactSnapshot(row.contactSnapshot);
  return withSalePaymentTotals({
    id: row.id,
    number: row.number,
    status: isSaleStatus(row.status) ? row.status : "REGISTERED",
    source: isSaleSource(row.source) ? row.source : "MANUAL",
    clientId: row.clientId,
    businessId: row.businessId,
    accountName: row.business?.name,
    clientHidden: Boolean(row.client.deletedAt || (row.businessId ? row.business?.deletedAt : row.client.business?.deletedAt)),
    contactSnapshot,
    businessRecipient,
    clientCompany: businessRecipient?.name ?? (contactSnapshot ? contactSnapshot.legacyCompanyName ?? "" : row.client.companyName),
    clientName: contactSnapshot?.name ?? `${row.client.contactFirstName} ${row.client.contactLastName}`.trim(),
    agencyId: row.agencyId || SMARTPRO_AGENCY_ID,
    agency: parseAgencyIdentity(row.agencySnapshot, getSmartProFallback()),
    quoteId: row.quoteId ?? null,
    quoteNumber: row.quote?.number ?? null,
    orderId: row.orderId ?? row.order?.id ?? null,
    paymentMethod: isSalePaymentMethod(row.paymentMethod) ? row.paymentMethod : null,
    executiveId: row.executiveId,
    executiveName,
    apiClientId: row.apiClientId ?? null,
    externalReference: row.externalReference,
    createdByEmail: row.createdByEmail,
    soldAt: row.soldAt.toISOString(),
    observation: row.observation,
    archivedAt: row.archivedAt?.toISOString() ?? null,
    archivedByEmail: row.archivedByEmail ?? null,
    archiveReason: row.archiveReason ?? null,
    receiptPath: row.receiptPath,
    receiptFileName: row.receiptFileName,
    subtotal: decimalToNumber(row.subtotal),
    tax: decimalToNumber(row.tax),
    total: decimalToNumber(row.total),
    liorenInvoice: {
      status: LIOREN_INVOICE_STATUSES.includes(row.liorenInvoiceStatus as LiorenInvoiceStatus)
        ? row.liorenInvoiceStatus as LiorenInvoiceStatus
        : "NOT_ISSUED",
      type: row.liorenInvoiceType === "33" || row.liorenInvoiceType === "34"
        ? row.liorenInvoiceType as LiorenInvoiceType
        : null,
      documentId: row.liorenInvoiceDocumentId ?? null,
      folio: row.liorenInvoiceFolio ?? null,
      issuedAt: row.liorenInvoiceIssuedAt?.toISOString() ?? null,
      error: row.liorenInvoiceError ?? "",
      pdfAvailable: Boolean(invoiceDelivery.liorenInvoicePdf),
      emailSentAt: invoiceDelivery.liorenInvoiceEmailSentAt?.toISOString() ?? null,
      emailError: invoiceDelivery.liorenInvoiceEmailError ?? "",
      draft: invoiceDraft,
    },
    payments,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });
}

const saleInclude = {
  client: { include: { business: { select: { deletedAt: true } } } },
  business: { select: { name: true, deletedAt: true } },
  // Sales only needs the quote identifier and number. Selecting the full row
  // would also require optional quote schema changes to be deployed first.
  quote: { select: { id: true, number: true } },
  order: true,
  executive: true,
  payments: true,
} as const;

async function nextNumber(): Promise<string> {
  const latest = await getPrisma().sale.findFirst({
    where: { number: { startsWith: `VEN-${new Date().getFullYear()}-` } },
    orderBy: { number: "desc" },
    select: { number: true },
  });

  return nextSaleNumber(latest?.number);
}

function parseDirectSaleAmount(value: unknown, label: string): number {
  const amount = parseSaleClpInput(value);

  if (!Number.isSafeInteger(amount) || amount < 0) {
    throw new Error(`${label} debe ser un monto válido en pesos.`);
  }

  return amount;
}

function parseDirectSaleDate(value: unknown): Date {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;

  const raw = String(value ?? "").trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (match) {
    const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12));
    if (date.toISOString().slice(0, 10) === raw) return date;
  }

  throw new Error("Ingresa una fecha de venta válida.");
}

function parseSalePaymentDate(value: unknown): Date {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;

  const raw = String(value ?? "").trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (match) {
    const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12));
    if (date.toISOString().slice(0, 10) === raw) return date;
  }

  throw new Error("Ingresa una fecha de pago válida.");
}

async function resolveExecutiveId(assignedExecutiveId: string | null, createdByEmail: string): Promise<string | null> {
  if (assignedExecutiveId) return assignedExecutiveId;

  const user = await getPrisma().user.findUnique({
    where: { email: createdByEmail },
    select: { id: true },
  });

  return user?.id ?? null;
}

export type SalePaymentInput = {
  amount: number;
  method: SalePaymentMethod;
  source: SalePaymentSource;
  createdByEmail: string;
  observation?: string;
  orderId?: string | null;
  receipt?: File | null;
  paidAt?: Date;
};

async function persistSalePayment(saleId: string, input: SalePaymentInput): Promise<SaleRecord> {
  return withSalePaymentTable(() => persistSalePaymentOnce(saleId, input));
}

async function validatePaymentChange(tx: Prisma.TransactionClient, saleId: string, amount: number, paymentId?: string) {
  await tx.$queryRaw`SELECT id FROM Sale WHERE id = ${saleId} FOR UPDATE`;
  const current = await tx.sale.findUnique({ where: { id: saleId }, select: {
    total: true, archivedAt: true, status: true,
    payments: { select: { id: true, amount: true } },
    paymentRequests: { where: { OR: [{ status: "PENDING", webpayToken: { not: null } }, ...(paymentId ? [{ paymentId }] : [])] }, select: { paymentId: true } },
  } });
  if (!current || current.archivedAt || current.status === "CANCELLED") throw new Error("La venta no está disponible para modificar abonos.");
  if (current.paymentRequests.some((request) => request.paymentId === null)) throw new Error("Hay un pago en curso por Webpay. Espera su confirmación antes de modificar abonos.");
  if (current.paymentRequests.length) throw new Error("El abono confirmado por Webpay está asociado a su transacción y no se puede editar.");
  const paid = sumPaidAmount(current.payments.filter((payment) => payment.id !== paymentId).map((payment) => ({ amount: Number(payment.amount) })));
  parseSalePaymentAmount(amount, getBalanceDue(Number(current.total), paid));
}

async function persistSalePaymentOnce(saleId: string, input: SalePaymentInput): Promise<SaleRecord> {
  const db = getPrisma();
  const saved = input.receipt && input.receipt.size > 0 ? await saveSaleReceiptUpload(input.receipt) : null;
  const receipt = saved ? { receiptPath: saved.path, receiptFileName: saved.fileName } : {};
  const created = await db.$transaction(async (tx) => {
    if (input.source === "MANUAL") await validatePaymentChange(tx, saleId, input.amount);
    const payment = await tx.salePayment.create({ data: {
      saleId, amount: input.amount, method: input.method, source: input.source, createdByEmail: input.createdByEmail,
      observation: parseSaleObservation(input.observation), orderId: input.orderId ?? null, paidAt: input.paidAt ?? new Date(), ...receipt,
    } });
    await tx.sale.update({ where: { id: saleId }, data: { paymentMethod: input.method, ...receipt } });
    return payment;
  }).catch(async (error) => {
    if (saved) await removeSaleReceiptUpload(saved.path).catch(() => undefined);
    throw error;
  });

  const sale = await getSaleById(saleId);
  if (!sale) {
    throw new Error("No se pudo cargar la venta después de registrar el pago.");
  }

  await notifyPaymentReceived({
    id: created.id,
    saleId: sale.id,
    saleNumber: sale.number,
    clientId: sale.clientId,
    clientCompany: sale.clientCompany,
    amount: input.amount,
  });

  return sale;
}

export async function addSalePayment(
  saleId: string,
  input: {
    amount: unknown;
    method: unknown;
    createdByEmail: string;
    observation?: string;
    paidAt?: unknown;
    receipt?: File | null;
  },
): Promise<SaleRecord> {
  const sale = await getSaleById(saleId);
  if (!sale) {
    throw new Error("La venta no existe.");
  }
  if (sale.archivedAt) throw new Error("No se pueden registrar abonos en una venta oculta.");
  if (sale.status === "CANCELLED") {
    throw new Error("No se pueden registrar abonos en una venta cancelada.");
  }

  const amount = parseSalePaymentAmount(input.amount, sale.balanceDue);
  if (amount < 1) {
    throw new Error("El abono debe ser mayor a 0.");
  }
  if (!isSaleManualPaymentMethod(input.method)) {
    throw new Error("Selecciona un medio de pago válido.");
  }

  const receipt = input.receipt && input.receipt.size > 0 ? input.receipt : null;
  if (receipt) {
    validateSaleReceiptUpload(receipt);
  }

  return persistSalePayment(sale.id, {
    amount,
    method: input.method,
    source: "MANUAL",
    createdByEmail: String(input.createdByEmail ?? "").trim().toLowerCase(),
    observation: input.observation,
    receipt,
    paidAt: input.paidAt == null || input.paidAt === "" ? new Date() : parseSalePaymentDate(input.paidAt),
  });
}

export async function updateSalePayment(
  saleId: string,
  paymentId: string,
  input: {
    amount: unknown;
    method: unknown;
    paidAt: unknown;
    observation?: unknown;
    receipt?: File | null;
    removeReceipt?: boolean;
  },
): Promise<SaleRecord> {
  const sale = await getSaleById(saleId);
  if (!sale) throw new Error("La venta no existe.");
  if (sale.archivedAt) throw new Error("No se pueden modificar pagos de una venta oculta.");
  if (sale.status === "CANCELLED") throw new Error("No se pueden modificar pagos de una venta cancelada.");

  const payment = sale.payments.find((entry) => entry.id === paymentId);
  if (!payment) throw new Error("El pago no pertenece a esta venta.");

  const otherPayments = sale.payments
    .filter((entry) => entry.id !== paymentId)
    .reduce((sum, entry) => sum + entry.amount, 0);
  const maximumAmount = Math.max(0, sale.total - otherPayments);
  const amount = parseSalePaymentAmount(input.amount, maximumAmount);
  if (amount < 1) throw new Error("El monto del pago debe ser mayor a 0.");
  const method = input.method;
  if (!isSalePaymentMethod(method)) throw new Error("Selecciona un medio de pago válido.");

  const paidAt = parseSalePaymentDate(input.paidAt);

  const receipt = input.receipt && input.receipt.size > 0 ? input.receipt : null;
  if (receipt) validateSaleReceiptUpload(receipt);

  let uploaded: { path: string; fileName: string } | null = null;
  if (receipt) {
    uploaded = await saveSaleReceiptUpload(receipt);
  }

  try {
    await getPrisma().$transaction(async (transaction) => {
      await validatePaymentChange(transaction, saleId, amount, payment.id);
      await transaction.salePayment.update({
        where: { id: payment.id, saleId },
        data: {
          amount,
          method,
          paidAt,
          observation: parseSaleObservation(input.observation),
          ...(uploaded
            ? { receiptPath: uploaded.path, receiptFileName: uploaded.fileName }
            : input.removeReceipt
              ? { receiptPath: "", receiptFileName: "" }
              : {}),
        },
      });

      const payments = await transaction.salePayment.findMany({
        where: { saleId },
        orderBy: [{ paidAt: "desc" }, { createdAt: "desc" }],
        select: { method: true, receiptPath: true, receiptFileName: true },
      });
      const latestReceipt = payments.find((entry) => entry.receiptPath);
      await transaction.sale.update({
        where: { id: saleId },
        data: {
          paymentMethod: payments[0]?.method ?? null,
          receiptPath: latestReceipt?.receiptPath ?? "",
          receiptFileName: latestReceipt?.receiptFileName ?? "",
        },
      });
    });
  } catch (error) {
    if (uploaded) await removeSaleReceiptUpload(uploaded.path).catch((cleanupError) => console.error("[smartpro:sales:receipt:cleanup]", cleanupError));
    throw error;
  }

  if ((uploaded || input.removeReceipt) && payment.receiptPath) {
    await removeSaleReceiptUpload(payment.receiptPath).catch((cleanupError) => console.error("[smartpro:sales:receipt:cleanup]", cleanupError));
  }

  const updated = await getSaleById(saleId);
  if (!updated) throw new Error("No se pudo cargar la venta después de actualizar el pago.");
  return updated;
}

export async function getSalesSummary(period?: SalesPeriod) {
  return buildSalesSummary(await listSales(), new Date(), period);
}

export async function recordPaidOrderPayment(input: {
  saleId: string;
  amount: number;
  method: SalePaymentMethod;
  orderId: string;
  createdByEmail: string;
  observation: string;
}): Promise<SaleRecord> {
  return withSalePaymentTable(() => recordPaidOrderPaymentOnce(input));
}

async function recordPaidOrderPaymentOnce(input: {
  saleId: string;
  amount: number;
  method: SalePaymentMethod;
  orderId: string;
  createdByEmail: string;
  observation: string;
}): Promise<SaleRecord> {
  const existing = await getPrisma().salePayment.findUnique({
    where: { orderId: input.orderId },
  });
  if (existing) {
    const sale = await getSaleById(input.saleId);
    if (!sale) throw new Error("La venta no existe.");
    return sale;
  }

  const sale = await getSaleById(input.saleId);
  if (!sale) throw new Error("La venta no existe.");
  if (sale.archivedAt) throw new Error("No se puede asociar un pago a una venta oculta.");
  const amount = parseSalePaymentAmount(input.amount, sale.balanceDue);
  if (amount < 1) return sale;

  return persistSalePayment(sale.id, {
    amount,
    method: input.method,
    source: "ORDER_PAID",
    createdByEmail: input.createdByEmail,
    observation: input.observation,
    orderId: input.orderId,
  });
}

export async function listSales(filters: { businessId?: string; contactId?: string } = {}): Promise<SaleRecord[]> {
  await ensureAgencySchema(getPrisma());
  return withSalePaymentTable(async () => {
    const rows = await getPrisma().sale.findMany({
      where: { archivedAt: null, businessId: filters.businessId, clientId: filters.contactId },
      include: saleInclude,
      orderBy: { soldAt: "desc" },
    });

    return rows.map(toSaleRecord);
  });
}

export async function getSaleByQuoteId(quoteId: string): Promise<SaleRecord | null> {
  const id = String(quoteId ?? "").trim();
  if (!id) return null;
  await ensureAgencySchema(getPrisma());

  return withSalePaymentTable(async () => {
    const row = await getPrisma().sale.findUnique({
      where: { quoteId: id },
      include: saleInclude,
    });

    return row ? toSaleRecord(row) : null;
  });
}

export async function getSaleById(id: string): Promise<SaleRecord | null> {
  const saleId = String(id ?? "").trim();
  if (!saleId) return null;
  await ensureAgencySchema(getPrisma());

  return withSalePaymentTable(async () => {
    const row = await getPrisma().sale.findUnique({
      where: { id: saleId },
      include: saleInclude,
    });

    return row ? toSaleRecord(row) : null;
  });
}

export async function archiveTestSale(saleId: string, archivedByEmail: string): Promise<void> {
  const id = String(saleId ?? "").trim();
  if (!id) throw new Error("La venta no existe.");

  await getPrisma().$transaction(async (transaction) => {
    const rows = await transaction.$queryRaw<Array<{
      id: string;
      observation: string;
      archivedAt: Date | null;
      quoteId: string | null;
      orderId: string | null;
    }>>`
      SELECT id, observation, archivedAt, quoteId, orderId FROM Sale WHERE id = ${id} FOR UPDATE
    `;
    const sale = rows[0];
    if (!sale) throw new Error("La venta no existe.");
    if (sale.archivedAt) throw new Error("La venta ya está oculta.");
    if (!/\bprueba\b/i.test(sale.observation)) {
      throw new Error("Solo se pueden ocultar ventas cuya observación las identifique como prueba.");
    }
    if (sale.quoteId || sale.orderId) throw new Error("Solo se pueden ocultar ventas directas de prueba.");

    const paymentCount = await transaction.salePayment.count({ where: { saleId: id } });
    if (paymentCount > 0) throw new Error("No se puede ocultar una venta con pagos registrados.");
    const checkout = await transaction.salePaymentRequest.findFirst({ where: { saleId: id, status: "PENDING", webpayToken: { not: null } }, select: { id: true } });
    if (checkout) throw new Error("No se puede ocultar la venta mientras hay un pago en curso.");

    await transaction.sale.update({
      where: { id },
      data: {
        archivedAt: new Date(),
        archivedByEmail: archivedByEmail.trim().toLowerCase(),
        archiveReason: "Venta de prueba; facturas conservadas.",
      },
    });
  });
}

export async function restoreArchivedSale(saleId: string): Promise<void> {
  const sale = await getPrisma().sale.findUnique({ where: { id: saleId }, select: { id: true, archivedAt: true } });
  if (!sale) throw new Error("La venta no existe.");
  if (!sale.archivedAt) throw new Error("La venta ya está visible.");
  await getPrisma().sale.update({
    where: { id: saleId },
    data: { archivedAt: null, archivedByEmail: null, archiveReason: null },
  });
}

export async function listSalesByApiClientId(apiClientId: string): Promise<SaleRecord[]> {
  await ensureAgencySchema(getPrisma());
  return withSalePaymentTable(async () => {
    const rows = await getPrisma().sale.findMany({
      where: { apiClientId, archivedAt: null },
      include: saleInclude,
      orderBy: { soldAt: "desc" },
    });

    return rows.map(toSaleRecord);
  });
}

export async function findSaleByExternalReference(
  apiClientId: string,
  externalReference: string,
): Promise<SaleRecord | null> {
  const reference = String(externalReference ?? "").trim();
  if (!reference) return null;
  await ensureAgencySchema(getPrisma());

  return withSalePaymentTable(async () => {
    const row = await getPrisma().sale.findFirst({
      where: { apiClientId, externalReference: reference },
      include: saleInclude,
    });

    return row ? toSaleRecord(row) : null;
  });
}

export type ExternalSaleInput = {
  apiClientId: string;
  clientId: string;
  assignedExecutiveId: string | null;
  createdByEmail: string;
  paymentMethod: SalePaymentMethod;
  subtotal: number;
  tax: number;
  total: number;
  soldAt: Date;
  observation: string;
  externalReference: string;
};

/// Registra una venta cerrada fuera del pago en línea (transferencia, efectivo
/// o acuerdo directo) reportada por una aplicación externa autorizada.
export async function createExternalSale(input: ExternalSaleInput): Promise<SaleRecord> {
  await ensureAgencySchema(getPrisma());
  await ensureSalePaymentTable();
  const agency = await getAgencySnapshot(SMARTPRO_AGENCY_ID);
  const number = await nextNumber();

  const { client, business: businessRecipient, contactSnapshot } = await resolveCommercialRecipient(input.clientId);
  const created = await getPrisma().sale.create({
    data: {
      number,
      status: "REGISTERED",
      source: "EXTERNAL_API",
      clientId: input.clientId,
      contactId: client.contactId,
      businessRecipient: businessRecipient ?? undefined,
      businessId: businessRecipient?.id,
      trackingProject: projectForSale(number, client.id, businessRecipient?.id ?? client.businessId),
      contactSnapshot,
      agencyId: agency.id,
      agencySnapshot: agency,
      executiveId: input.assignedExecutiveId,
      apiClientId: input.apiClientId,
      externalReference: input.externalReference,
      paymentMethod: input.paymentMethod,
      createdByEmail: input.createdByEmail,
      soldAt: input.soldAt,
      observation: input.observation,
      subtotal: input.subtotal,
      tax: input.tax,
      total: input.total,
    },
    include: saleInclude,
  });

  const sale = await persistSalePayment(created.id, {
    amount: input.total,
    method: input.paymentMethod,
    source: "EXTERNAL_API",
    createdByEmail: input.createdByEmail,
    observation: input.observation,
    paidAt: input.soldAt,
  });
  await notifySaleRegistered(sale);
  return sale;
}

export async function getSaleByOrderId(orderId: string): Promise<SaleRecord | null> {
  const id = String(orderId ?? "").trim();
  if (!id) return null;

  return withSalePaymentTable(async () => {
    const row = await getPrisma().sale.findUnique({
      where: { orderId: id },
      include: saleInclude,
    });

    return row ? toSaleRecord(row) : null;
  });
}

export async function listQuotesForSaleConversion(key: string): Promise<QuoteForSaleConversion[]> {
  const account = parseCommercialClientId(key);
  const quotes = (await listQuotes(account?.kind === "business"
    ? { businessId: account.id }
    : { clientId: account?.id ?? key, individualOnly: account?.kind === "person" })).filter(({ clientId }) => clientId !== null);
  const converted = await getPrisma().sale.findMany({
    where: { quoteId: { in: quotes.map((quote) => quote.id) } },
    select: { quoteId: true },
  });

  const convertedIds = new Set(converted.map((entry) => entry.quoteId).filter((id): id is string => Boolean(id)));

  return quotes.map((quote) => ({
    quote,
    ...getQuoteSaleConversionCheck(quote.status, convertedIds.has(quote.id), "MANUAL", quote.proposal),
  }));
}

export async function convertQuoteToSale(input: {
  quoteId: string;
  accountId?: string;
  contactId?: string;
  createdByEmail: string;
  observation?: string;
  receipt?: File | null;
  source?: SaleSource;
  paidAmount?: unknown;
  paymentMethod?: unknown;
}): Promise<SaleRecord> {
  await ensureSalePaymentTable();
  const source = input.source ?? "MANUAL";
  const createdByEmail = String(input.createdByEmail ?? "").trim().toLowerCase();
  if (!createdByEmail) {
    throw new Error("No se pudo identificar al ejecutivo.");
  }

  const quote = await getQuoteById(input.quoteId);
  if (!quote) {
    throw new Error("La cotización no existe.");
  }
  if (!quote.clientId) {
    throw new Error("Vincula un cliente y un contacto antes de registrar la venta.");
  }

  if (input.accountId !== undefined && !recordBelongsToClient(quote, input.accountId)) {
    throw new Error("La cotización no pertenece al cliente seleccionado.");
  }
  if (input.contactId !== undefined && quote.clientId !== input.contactId) {
    throw new Error("La venta debe conservar el contacto de la cotización.");
  }

  const existing = await getSaleByQuoteId(quote.id);
  assertQuoteConvertible(quote.status, Boolean(existing), source, quote.proposal);

  const client = await getClientById(quote.clientId);
  if (!client) {
    throw new Error("El cliente de la cotización no existe.");
  }

  const observation = parseSaleObservation(input.observation);
  const receipt = input.receipt && input.receipt.size > 0 ? input.receipt : null;
  if (receipt) {
    validateSaleReceiptUpload(receipt);
  }
  const saleAmounts = normalizeSaleQuoteAmounts(quote);
  const paidAmount = parseSalePaymentAmount(input.paidAmount ?? 0, saleAmounts.total);
  if (receipt && paidAmount < 1) throw new Error("Ingresa el monto recibido para adjuntar un comprobante.");
  let paymentMethod: SaleManualPaymentMethod | null = null;
  if (paidAmount > 0) {
    if (!isSaleManualPaymentMethod(input.paymentMethod)) {
      throw new Error("Selecciona un medio de pago para el monto recibido.");
    }
    paymentMethod = input.paymentMethod;
  }

  const executiveId = await resolveExecutiveId(client.assignedExecutiveId, createdByEmail);
  const number = await nextNumber();
  const db = getPrisma();

  try {
    const created = await db.$transaction(async (tx) => {
      const locked = await lockQuoteForPayment(tx, quote.id);
      if (!locked || locked.publicLinkVersion !== (quote.publicLinkVersion ?? 0)
        || locked.updatedAt.getTime() !== new Date(quote.updatedAt).getTime()) {
        throw new Error("La cotización cambió. Vuelve a cargarla antes de registrar la venta.");
      }

      return tx.sale.create({
        data: {
          number,
          status: "REGISTERED",
          source,
          clientId: client.id,
          contactId: quote.contactId ?? undefined,
          businessRecipient: quote.businessRecipient ?? undefined,
          businessId: quote.businessId,
          trackingProject: projectForSale(number, client.id, quote.businessId ?? client.businessId),
          contactSnapshot: quote.contactSnapshot ?? undefined,
          agencyId: quote.agencyId,
          agencySnapshot: quote.agency,
          quoteId: quote.id,
          executiveId,
          createdByEmail,
          observation,
          paymentMethod,
          ...saleAmounts,
        },
        include: saleInclude,
      });
    });

    if (paidAmount < 1) {
      const sale = toSaleRecord(created);
      await notifySaleRegistered(sale);
      return sale;
    }

    try {
      const sale = await persistSalePayment(created.id, {
        amount: paidAmount,
        method: paymentMethod ?? "other",
        source: "MANUAL",
        createdByEmail,
        observation,
        receipt,
      });
      await notifySaleRegistered(sale);
      return sale;
    } catch (error) {
      await db.sale.delete({ where: { id: created.id } }).catch(() => undefined);
      throw error;
    }
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new Error("Esta cotización ya fue convertida en venta.");
    }
    throw error;
  }
}

export class DirectSaleRequestConflict extends Error {
  constructor() {
    super("La solicitud de venta ya se registró con otros datos. Inicia una venta nueva.");
  }
}

function hashDirectRequest(value: string | Uint8Array) {
  return createHash("sha256").update(value).digest("hex");
}

/** Registra una venta manual directamente, sin cotización ni orden asociada. */
export async function createDirectSale(input: {
  clientId: string;
  requestKey: string | null;
  accountId?: string;
  serviceName: string;
  netAmount: unknown;
  soldAt?: unknown;
  createdByEmail: string;
  observation?: string;
  receipt?: File | null;
  paidAmount?: unknown;
  paymentMethod?: unknown;
}): Promise<SaleRecord> {
  return withSalePaymentTable(async () => {
    await ensureAgencySchema(getPrisma());
    const agency = await getAgencySnapshot(SMARTPRO_AGENCY_ID);
    await ensureSalePaymentTable();
    const clientId = String(input.clientId ?? "").trim();
    if (!clientId) throw new Error("Selecciona un cliente.");

    const serviceName = String(input.serviceName ?? "").trim();
    if (!serviceName) throw new Error("Describe el servicio de la venta.");
    if (serviceName.length > 160) throw new Error("El detalle del servicio no puede superar 160 caracteres.");

    const netAmount = parseDirectSaleAmount(input.netAmount, "El monto neto");
    if (netAmount < 1) throw new Error("El monto neto de la venta debe ser mayor a 0.");
    const { subtotal, tax, total } = calculateNetSaleAmounts(netAmount);

    const createdByEmail = String(input.createdByEmail ?? "").trim().toLowerCase();
    if (!createdByEmail) throw new Error("No se pudo identificar al ejecutivo.");

    const observation = parseSaleObservation(
      [`Servicio: ${serviceName}`, String(input.observation ?? "").trim()].filter(Boolean).join("\n\n"),
    );
    const receipt = input.receipt && input.receipt.size > 0 ? input.receipt : null;
    if (receipt) validateSaleReceiptUpload(receipt);

    const soldAt = input.soldAt == null || input.soldAt === "" ? new Date() : parseDirectSaleDate(input.soldAt);
    const paidAmount = parseDirectSaleAmount(input.paidAmount ?? 0, "El monto recibido");
    if (receipt && paidAmount < 1) throw new Error("Ingresa el monto recibido para adjuntar un comprobante.");
    if (paidAmount > total) throw new Error("El abono no puede superar el total de la venta.");
    const paymentMethod = isSaleManualPaymentMethod(input.paymentMethod) ? input.paymentMethod : null;
    if (paidAmount > 0 && !paymentMethod) {
      throw new Error("Selecciona un medio de pago para el monto recibido.");
    }
    const requestKey = input.requestKey?.trim();
    if (!requestKey || !/^[A-Za-z0-9_-]{16,128}$/.test(requestKey)) {
      throw new Error("No se identificó esta operación. Vuelve a abrir el formulario de venta.");
    }

    const directRequestKey = hashDirectRequest(JSON.stringify([createdByEmail, requestKey]));
    const directRequestHash = hashDirectRequest(JSON.stringify([
      input.accountId ?? null, clientId, netAmount, input.soldAt ? soldAt.toISOString() : null,
      observation, paidAmount, paidAmount > 0 ? paymentMethod : null,
      receipt && [receipt.name, receipt.type, hashDirectRequest(new Uint8Array(await receipt.arrayBuffer()))],
    ]));

    const db = getPrisma();
    async function findExisting() {
      const existing = await db.sale.findUnique({ where: { directRequestKey }, include: saleInclude });
      if (existing && existing.directRequestHash !== directRequestHash) throw new DirectSaleRequestConflict();
      return existing ? toSaleRecord(existing) : null;
    }

    const existing = await findExisting();
    if (existing) return existing;

    const { client, business: businessRecipient, contactSnapshot } = await resolveCommercialRecipient(clientId, input.accountId);
    const executiveId = await resolveExecutiveId(client.assignedExecutiveId, createdByEmail);
    if (receipt) await ensureSaleReceiptStorage(db);

    for (let attempt = 0; attempt < 5; attempt++) {
      const number = await nextNumber();
      try {
        const created = await db.$transaction(async (tx) => {
          const savedReceipt = receipt ? await saveSaleReceiptUpload(receipt, tx, { storageReady: true }) : null;
          return tx.sale.create({
            data: {
              number,
              status: "REGISTERED",
              source: "MANUAL",
              clientId: client.id,
              contactId: client.contactId,
              businessRecipient: businessRecipient ?? undefined,
              businessId: businessRecipient?.id,
              trackingProject: projectForSale(number, client.id, businessRecipient?.id ?? client.businessId),
              contactSnapshot,
              agencyId: agency.id,
              agencySnapshot: agency,
              executiveId,
              createdByEmail,
              soldAt,
              observation,
              directRequestKey,
              directRequestHash,
              paymentMethod: paidAmount > 0 ? paymentMethod : null,
              subtotal,
              tax,
              total,
              ...(savedReceipt && { receiptPath: savedReceipt.path, receiptFileName: savedReceipt.fileName }),
              ...(paidAmount > 0 && paymentMethod && {
                payments: { create: {
                  amount: paidAmount,
                  method: paymentMethod,
                  source: "MANUAL",
                  createdByEmail,
                  observation,
                  paidAt: soldAt,
                  receiptPath: savedReceipt?.path,
                  receiptFileName: savedReceipt?.fileName,
                } },
              }),
            },
            include: saleInclude,
          });
        });

        const sale = toSaleRecord(created);
        const payment = sale.payments?.[0];
        if (payment) await notifyPaymentReceived({
          id: payment.id,
          saleId: sale.id,
          saleNumber: sale.number,
          clientId: sale.clientId,
          clientCompany: sale.clientCompany,
          amount: payment.amount,
        });
        await notifySaleRegistered(sale);
        return sale;
      } catch (error) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError) ||
          (error.code !== "P2002" && error.code !== "P2034")) throw error;
        const replay = await findExisting();
        if (replay) return replay;
        if (attempt === 4) throw error;
      }
    }
    throw new Error("No se pudo registrar la venta.");
  });
}

/** Punto de entrada para convertir una cotización aceptada. No registra pagos. */
export async function convertAcceptedQuoteToSale(quoteId: string, createdByEmail: string): Promise<SaleRecord> {
  return convertQuoteToSale({
    quoteId,
    createdByEmail,
    source: "QUOTE_ACCEPTED",
  });
}
