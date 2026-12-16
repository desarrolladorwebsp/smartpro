import { Prisma } from "@prisma/client";

import type { AdminSessionRole } from "../auth";
import { calendarToday, parseCalendarDate } from "../calendar-slots";
import { parseBusinessRecipient } from "../clients/business";
import { commercialClientId, parseContactSnapshot } from "../clients/commercial-clients";
import { prisma } from "../db";
import { formatCurrency } from "../orders/service";
import { parseSaleClpInput } from "./amounts";
import { getBalanceDue, roundClp, sumPaidAmount } from "./balances";
import {
  allocateCollectionDues,
  buildCollectionPreview,
  buildManualCollectionSchedule,
  collectionInstallmentAmounts,
  OPENING_PAYMENT_SEQUENCE,
  type CalendarCollectionDue,
  type CollectionMode,
  type SaleCollection,
  type SaleCollectionSummary,
} from "./collections";
import { calculateNetSaleAmounts } from "./types";

type CollectionSession = { email: string; role: AdminSessionRole };

const staffSelect = { id: true, email: true, firstName: true, lastName: true, status: true, deletedAt: true, role: true } as const;
const businessSelect = { id: true, name: true, deletedAt: true, responsible: { select: staffSelect } } as const;
const collectionSelect = {
  id: true,
  number: true,
  agencyId: true,
  clientId: true,
  businessId: true,
  businessRecipient: true,
  contactSnapshot: true,
  executive: { select: staffSelect },
  business: { select: businessSelect },
  client: {
    select: {
      companyName: true, contactFirstName: true, contactLastName: true, deletedAt: true,
      assignedExecutive: { select: staffSelect }, business: { select: businessSelect },
    },
  },
  total: true,
  payments: { select: { amount: true } },
  collectionDues: { select: { id: true, sequence: true, dueOn: true, amount: true }, orderBy: { sequence: "asc" } },
} as const satisfies Prisma.SaleSelect;
const scheduleSelect = {
  ...collectionSelect,
  source: true,
  orderId: true,
  quote: { select: { proposal: true } },
  liorenInvoiceStatus: true,
  liorenInvoiceDocumentId: true,
  liorenInvoiceFolio: true,
  liorenInvoiceDraft: true,
} as const satisfies Prisma.SaleSelect;

type CollectionSaleRow = Prisma.SaleGetPayload<{ select: typeof collectionSelect }>;
type ScheduleSaleRow = Prisma.SaleGetPayload<{ select: typeof scheduleSelect }>;

export class CollectionRequestError extends Error {
  constructor(message: string, readonly status: 400 | 404 | 409) {
    super(message);
  }
}

function db() {
  if (!prisma) throw new Error("No hay conexión a la base de datos.");
  return prisma;
}

function activeSaleFilter(session: CollectionSession): Prisma.SaleWhereInput {
  const filter: Prisma.SaleWhereInput = {
    archivedAt: null,
    status: { not: "CANCELLED" },
    client: { deletedAt: null },
    // A legacy sale may still be linked to a company through its contact.
    AND: [{ OR: [
      { business: { is: { deletedAt: null } } },
      { businessId: null, client: { OR: [{ businessId: null }, { business: { is: { deletedAt: null } } }] } },
    ] }],
  };
  if (session.role === "EXECUTIVE") {
    const staff = { email: session.email, role: "EXECUTIVE", status: "ACTIVE", deletedAt: null } as const;
    filter.OR = [
      { executive: { is: staff } },
      { business: { is: { responsible: { is: staff } } } },
      { client: { assignedExecutive: { is: staff } } },
      { client: { business: { is: { responsible: { is: staff } } } } },
    ];
  }
  return filter;
}

function currentExecutive(row: CollectionSaleRow) {
  return [row.executive, (row.business ?? row.client.business)?.responsible, row.client.assignedExecutive].find(
    (staff) => staff && !staff.deletedAt && staff.status === "ACTIVE" && (staff.role === "ADMIN" || staff.role === "EXECUTIVE"),
  ) ?? null;
}

function canViewSale(row: CollectionSaleRow, session: CollectionSession) {
  return session.role === "ADMIN" || currentExecutive(row)?.email.toLowerCase() === session.email.toLowerCase();
}

function getClientName(row: CollectionSaleRow) {
  const contact = parseContactSnapshot(row.contactSnapshot);
  const businessName = (row.business ?? row.client.business)?.name ?? parseBusinessRecipient(row.businessRecipient)?.name;
  return businessName || contact?.legacyCompanyName || row.client.companyName ||
    contact?.name || `${row.client.contactFirstName} ${row.client.contactLastName}`.trim() || "Cliente";
}

function paidAmount(row: CollectionSaleRow) {
  return sumPaidAmount(row.payments.map(({ amount }) => ({ amount: Number(amount) })));
}

function readDues(row: CollectionSaleRow, today: string, paid = paidAmount(row)) {
  return allocateCollectionDues(row.collectionDues.map((due) => ({
    ...due, dueOn: due.dueOn.toISOString().slice(0, 10), amount: Number(due.amount),
  })), paid, today).filter((due) => due.sequence !== OPENING_PAYMENT_SEQUENCE || due.remaining > 0);
}

function invoiceDueOn(row: ScheduleSaleRow): string | null {
  if (row.liorenInvoiceStatus !== "ISSUED" || !row.liorenInvoiceDraft) return null;
  try {
    const parsed: unknown = JSON.parse(row.liorenInvoiceDraft);
    const value = (parsed as { vencimiento?: unknown } | null)?.vencimiento;
    return parseCalendarDate(value) ? String(value) : null;
  } catch {
    return null;
  }
}

function canCorrectTotal(row: ScheduleSaleRow, session: CollectionSession) {
  return session.role === "ADMIN" && row.source === "MANUAL" && !row.quote && !row.orderId &&
    row.liorenInvoiceStatus === "NOT_ISSUED" && !row.liorenInvoiceDocumentId && !row.liorenInvoiceFolio;
}

function saleCollection(row: ScheduleSaleRow, today: string, session: CollectionSession): SaleCollection {
  const paid = paidAmount(row);
  const total = Number(row.total);
  const balanceDue = getBalanceDue(total, paid);
  const installmentAmounts = collectionInstallmentAmounts(row.quote?.proposal, total);
  const installments = readDues(row, today, paid);
  const manual = row.collectionDues.some(({ sequence }) => sequence === OPENING_PAYMENT_SEQUENCE);
  return {
    saleId: row.id, saleNumber: row.number, clientName: getClientName(row), balanceDue, paidAmount: paid,
    total, canCorrectTotal: canCorrectTotal(row, session),
    canSchedule: balanceDue > 0, hasInstallments: installmentAmounts.length > 0, installmentAmounts,
    suggestedDate: invoiceDueOn(row), firstDueOn: installments[0]?.dueOn ?? null,
    mode: manual ? "MANUAL" : installments.length === 0 ? null : installments.length === 1 ? "SINGLE" : "INSTALLMENTS",
    installments,
  };
}

export async function getSaleCollection(saleId: string, session: CollectionSession, client: Prisma.TransactionClient = db()): Promise<SaleCollection | null> {
  const row = await client.sale.findFirst({ where: { id: saleId, ...activeSaleFilter(session) }, select: scheduleSelect });
  return row && canViewSale(row, session) ? saleCollection(row, calendarToday(), session) : null;
}

type CollectionInput = { firstDueOn?: unknown; mode?: unknown; installments?: unknown; correction?: unknown };

async function correctSaleTotal(
  tx: Prisma.TransactionClient, row: ScheduleSaleRow, current: SaleCollection, session: CollectionSession, input: unknown,
) {
  if (!current.canCorrectTotal) throw new CollectionRequestError("Esta venta no admite una corrección del total.", 409);
  const correction = input as { total?: unknown; previousTotal?: unknown; reason?: unknown } | null;
  const total = parseSaleClpInput(correction?.total);
  const previous = parseSaleClpInput(correction?.previousTotal);
  const reason = typeof correction?.reason === "string" ? correction.reason.trim() : "";
  if (!Number.isSafeInteger(total) || total <= current.paidAmount || total > 9_999_999_999 || !reason || reason.length > 500) {
    throw new CollectionRequestError("Ingresa un total mayor a lo abonado y un motivo de hasta 500 caracteres.", 400);
  }
  if (total === current.total) return row.total;
  if (previous !== current.total) throw new CollectionRequestError("El total cambió. Vuelve a abrir el plan antes de corregirlo.", 409);
  if (await tx.salePaymentRequest.findFirst({ where: { saleId: row.id, status: "PENDING" }, select: { id: true } })) {
    throw new CollectionRequestError("Cancela el enlace de abono activo antes de corregir el total.", 409);
  }
  const amounts = calculateNetSaleAmounts(Math.round(total * 100 / 119));
  if (amounts.total !== total) {
    throw new CollectionRequestError("El total no cuadra con el IVA del 19% en pesos enteros. Revisa el importe.", 400);
  }
  const updated = await tx.sale.update({ where: { id: row.id }, data: amounts, select: { total: true } });
  await tx.saleInternalComment.create({ data: {
    saleId: row.id, authorEmail: session.email,
    body: `Corrección del total con IVA de ${formatCurrency(current.total)} a ${formatCurrency(total)}. Abonos conservados: ${formatCurrency(current.paidAmount)}. Motivo: ${reason}`,
  } });
  return updated.total;
}

export async function saveSaleCollection(
  saleId: string,
  session: CollectionSession,
  input: CollectionInput,
): Promise<SaleCollection> {
  if (input.mode !== "SINGLE" && input.mode !== "INSTALLMENTS" && input.mode !== "MANUAL") {
    throw new CollectionRequestError("Selecciona cómo pagará el cliente.", 400);
  }
  const mode: CollectionMode = input.mode;
  const firstDueOn = parseCalendarDate(input.firstDueOn);
  if (mode !== "MANUAL" && !firstDueOn) throw new CollectionRequestError("Ingresa una fecha válida para el primer vencimiento.", 400);
  if (input.correction !== undefined && mode !== "MANUAL") throw new CollectionRequestError("Define las cuotas manuales para el total corregido.", 400);
  return db().$transaction(async (tx) => {
    // Serializes schedule changes for a sale and makes retries converge on one schedule.
    await tx.$queryRaw`SELECT id FROM \`Sale\` WHERE id = ${saleId} FOR UPDATE`;
    const row = await tx.sale.findFirst({ where: { id: saleId, ...activeSaleFilter(session) }, select: scheduleSelect });
    if (!row || !canViewSale(row, session)) throw new CollectionRequestError("La venta no está disponible para programar cobros.", 404);
    const today = calendarToday();
    const current = saleCollection(row, today, session);
    const total = input.correction === undefined ? row.total : await correctSaleTotal(tx, row, current, session, input.correction);
    const balance = getBalanceDue(Number(total), current.paidAmount);
    if (balance === 0) throw new CollectionRequestError("La venta ya está pagada.", 409);
    if (mode === "INSTALLMENTS" && !current.hasInstallments) {
      throw new CollectionRequestError("La venta no tiene cuotas que se puedan programar.", 400);
    }

    let next: ReturnType<typeof buildManualCollectionSchedule>;
    try {
      const amounts = mode === "SINGLE" ? [roundClp(Number(total))] : current.installmentAmounts;
      next = (mode === "MANUAL"
        ? buildManualCollectionSchedule(input.installments, balance, current.paidAmount)
        : buildCollectionPreview(firstDueOn!.toISOString().slice(0, 10), amounts, current.paidAmount, today))
        .map((due) => ({ ...due, id: `${row.id}-${due.sequence}` }));
    } catch (error) {
      throw new CollectionRequestError(error instanceof Error ? error.message : "Revisa las fechas y montos de cobro.", 400);
    }
    const collectionDues = next.map((due) => ({
      id: due.id, saleId, sequence: due.sequence, dueOn: new Date(`${due.dueOn}T00:00:00Z`), amount: due.amount,
    }));
    if (collectionDues.length !== row.collectionDues.length || collectionDues.some((due, index) => {
      const previous = row.collectionDues[index];
      return previous.sequence !== due.sequence || Number(previous.amount) !== due.amount || previous.dueOn.getTime() !== due.dueOn.getTime();
    })) {
      await tx.saleCollectionDue.deleteMany({ where: { saleId } });
      await tx.saleCollectionDue.createMany({ data: collectionDues });
    }
    return saleCollection({
      ...row, total,
      collectionDues: collectionDues.map((due) => ({ ...due, amount: new Prisma.Decimal(due.amount) })),
    }, today, session);
  });
}

export async function listSaleCollectionSummaries(session: CollectionSession): Promise<Record<string, SaleCollectionSummary>> {
  const rows = await db().sale.findMany({ where: activeSaleFilter(session), select: collectionSelect });
  const today = calendarToday();
  return Object.fromEntries(rows.flatMap((row) => canViewSale(row, session) && getBalanceDue(Number(row.total), paidAmount(row)) > 0
    ? [[row.id, { nextDue: readDues(row, today).find(({ remaining }) => remaining > 0) ?? null }]]
    : []));
}

export async function listCollectionDues(
  session: CollectionSession,
  options?: { dueOn?: string[]; saleId?: string; agencyId?: string },
): Promise<CalendarCollectionDue[]> {
  const dates = options?.dueOn;
  if (dates?.length === 0) return [];
  const dateScope = dates ? new Set(dates) : null;
  const rows = await db().sale.findMany({
    where: {
      ...activeSaleFilter(session),
      id: options?.saleId,
      agencyId: options?.agencyId,
      collectionDues: { some: dateScope ? { dueOn: { in: Array.from(dateScope, (date) => new Date(`${date}T00:00:00Z`)) } } : {} },
    },
    select: collectionSelect,
  });
  const today = calendarToday();
  return rows.flatMap((row) => {
    if (!canViewSale(row, session)) return [];
    const executive = currentExecutive(row);
    const clientName = getClientName(row);
    const clientKey = commercialClientId(row.clientId, row.businessId ?? row.client.business?.id);
    const executiveName = executive ? `${executive.firstName} ${executive.lastName ?? ""}`.trim() || executive.email : null;
    return readDues(row, today).flatMap((due) => due.remaining > 0 && (!dateScope || dateScope.has(due.dueOn)) ? [{
      ...due,
      saleId: row.id, saleNumber: row.number, clientName, clientKey, agencyId: row.agencyId, executiveId: executive?.id ?? null, executiveName,
    }] : []);
  }).sort((a, b) => a.dueOn.localeCompare(b.dueOn) || a.saleNumber.localeCompare(b.saleNumber) || a.sequence - b.sequence);
}
