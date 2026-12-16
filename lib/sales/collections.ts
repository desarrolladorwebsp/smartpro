import { calendarToday, parseCalendarDate } from "../calendar-slots";
import { parseSaleClpInput } from "./amounts";
import { roundClp } from "./balances";

export type CollectionMode = "SINGLE" | "INSTALLMENTS" | "MANUAL";
export type CollectionDue = {
  id: string;
  sequence: number;
  dueOn: string;
  amount: number;
  remaining: number;
  status: "PAID" | "UPCOMING" | "DUE" | "OVERDUE";
};

export type SaleCollection = {
  saleId: string;
  saleNumber: string;
  clientName: string;
  total: number;
  canCorrectTotal: boolean;
  balanceDue: number;
  paidAmount: number;
  canSchedule: boolean;
  hasInstallments: boolean;
  installmentAmounts: number[];
  suggestedDate: string | null;
  firstDueOn: string | null;
  mode: CollectionMode | null;
  installments: CollectionDue[];
};

export type CalendarCollectionDue = CollectionDue & {
  saleId: string;
  saleNumber: string;
  clientName: string;
  clientKey: string;
  agencyId: string;
  executiveId: string | null;
  executiveName: string | null;
};

export type SaleCollectionSummary = { nextDue: CollectionDue | null };

type ScheduledAmount = Pick<CollectionDue, "id" | "sequence" | "dueOn" | "amount">;

// Sequence zero applies payments that existed when the manual schedule was saved.
// The row surfaces only if a later payment correction reopens part of that balance.
export const OPENING_PAYMENT_SEQUENCE = 0;

export function collectionInstallmentAmounts(proposal: unknown, saleTotal: number): number[] {
  const payments = (proposal as { payments?: unknown } | null)?.payments;
  if (!Array.isArray(payments) || payments.length === 0) return [];

  const installments: number[] = [];
  for (const payment of payments) {
    if (!payment || !["ONE_TIME", "INSTALLMENTS", "ANNUAL"].includes(payment.mode) ||
        !Array.isArray(payment.amounts) || payment.amounts.length === 0 || payment.amounts.length > 120 ||
        (payment.mode === "ONE_TIME" && payment.amounts.length !== 1)) return [];
    for (const [index, amount] of payment.amounts.entries()) {
      if (!Number.isSafeInteger(amount) || amount < 0) return [];
      installments[index] = (installments[index] ?? 0) + amount;
    }
  }
  return installments.length > 1 && installments.every((amount) => amount > 0) &&
    installments.reduce((total, amount) => total + amount, 0) === roundClp(saleTotal)
    ? installments : [];
}

export function allocateCollectionDues(dues: ScheduledAmount[], paidAmount: number, today = calendarToday()): CollectionDue[] {
  let credit = Math.max(0, roundClp(paidAmount));
  return [...dues].sort((a, b) => a.dueOn.localeCompare(b.dueOn) || a.sequence - b.sequence).map((due) => {
    const applied = Math.min(due.amount, credit);
    credit -= applied;
    const remaining = due.amount - applied;
    const status = remaining === 0 ? "PAID" : due.dueOn < today ? "OVERDUE" : due.dueOn === today ? "DUE" : "UPCOMING";
    return { ...due, remaining, status };
  });
}

export function buildManualCollectionSchedule(input: unknown, balance: number, paid: number): ScheduledAmount[] {
  if (!Array.isArray(input) || input.length === 0 || input.length > 120) {
    throw new Error("Ingresa entre 1 y 120 cuotas.");
  }
  const installments = input.map((entry) => {
    const date = parseCalendarDate(entry?.dueOn);
    const amount = parseSaleClpInput(entry?.amount);
    if (!date || !Number.isSafeInteger(amount) || amount < 1 || amount > balance) {
      throw new Error("Ingresa una fecha válida y un monto positivo para cada cuota.");
    }
    return { dueOn: date.toISOString().slice(0, 10), amount };
  }).sort((a, b) => a.dueOn.localeCompare(b.dueOn));
  if (installments.reduce((sum, installment) => sum + installment.amount, 0) !== balance) {
    throw new Error("Las cuotas deben sumar exactamente el saldo pendiente.");
  }
  return [
    { id: "opening-payment", sequence: OPENING_PAYMENT_SEQUENCE, dueOn: installments[0].dueOn, amount: paid },
    ...installments.map((installment, index) => ({ ...installment, sequence: index + 1, id: `preview-${index + 1}` })),
  ];
}

export function buildCollectionPreview(
  firstDueOn: string,
  amounts: number[],
  paidAmount: number,
  today = calendarToday(),
): CollectionDue[] {
  const first = parseCalendarDate(firstDueOn);
  if (!first) throw new Error("Ingresa una fecha válida para el primer vencimiento.");
  if (amounts.length === 0 || amounts.length > 120 || amounts.some((amount) => !Number.isSafeInteger(amount) || amount < 1)) {
    throw new Error("Los montos de cobro deben ser valores positivos en pesos.");
  }
  if (first.getUTCFullYear() * 12 + first.getUTCMonth() + amounts.length > 10000 * 12) {
    throw new Error("La fecha del último vencimiento queda fuera del rango permitido.");
  }

  const dues = amounts.map((amount, index) => {
    const year = first.getUTCFullYear();
    const month = first.getUTCMonth() + index;
    const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    const dueOn = new Date(Date.UTC(year, month, Math.min(first.getUTCDate(), lastDay))).toISOString().slice(0, 10);
    return { id: `preview-${index + 1}`, sequence: index + 1, dueOn, amount };
  });
  return allocateCollectionDues(dues, paidAmount, today);
}

export function calendarDuesByDate(dues: CalendarCollectionDue[], client: string, executives: string[], agencies: (string | null)[]) {
  const dates = new Map<string, CalendarCollectionDue[]>();
  for (const due of dues) {
    if (due.remaining <= 0 || due.status === "PAID") continue;
    if (client && client !== due.clientKey) continue;
    if (executives.length && (!due.executiveId || !executives.includes(due.executiveId))) continue;
    if (agencies.length && !agencies.includes(due.agencyId)) continue;
    const entries = dates.get(due.dueOn);
    if (entries) entries.push(due);
    else dates.set(due.dueOn, [due]);
  }
  return dates;
}
