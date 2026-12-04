import type { Prisma } from "@prisma/client";

import { getSmartProFallback, SMARTPRO_AGENCY_ID } from "../agencies/types";
import { getAppUrl } from "../app-url";
import { parseContactSnapshot } from "../clients/commercial-clients";
import { prisma } from "../db";
import { corporateEmailAgencyBrand } from "../email/brand";
import { sendEmail } from "../email/resend";
import { renderCorporateEmail } from "../email/template";
import { formatCurrency } from "../orders/service";
import { collectionAlertDates } from "./collection-alerts";
import { getSaleCollection, listCollectionDues } from "./collection-repository";
import type { CalendarCollectionDue } from "./collections";

const collectionSession = { role: "ADMIN", email: "" } as const;
const retryDelayMs = 10 * 60 * 1_000;
const dueDateFormat = new Intl.DateTimeFormat("es-CL", { dateStyle: "long", timeZone: "UTC" });
const recipientPattern = /^(?!\.)(?!.*\.\.)([a-z0-9_'+.-]*)[a-z0-9_+-]@([a-z0-9][a-z0-9-]*\.)+[a-z]{2,}$/i;

export type SaleCollectionReminderResult = { sent: number; skipped: number; failed: number };

export function isSaleCollectionReminderRecipient(value: string) {
  return value.length <= 191 && recipientPattern.test(value);
}

function database() {
  if (!prisma) throw new Error("No hay conexión a la base de datos.");
  return prisma;
}

export async function getSaleCollectionReminderRecipient(saleId: string, client: Prisma.TransactionClient = database()) {
  const sale = await client.sale.findUnique({
    where: { id: saleId },
    select: {
      agencyId: true,
      contact: { select: { email: true } },
      contactSnapshot: true,
      client: { select: { email: true } },
    },
  });
  if (sale?.agencyId !== SMARTPRO_AGENCY_ID) return null;
  const addresses = [sale.contact?.email, parseContactSnapshot(sale.contactSnapshot)?.email, sale.client.email];
  return addresses.map((value) => value?.trim().toLowerCase() ?? "").find(isSaleCollectionReminderRecipient) ?? null;
}

type ReminderEmail = { saleNumber: string; clientName: string; dueOn: Date; amount: number };

export function buildSaleCollectionReminderEmail(reminder: ReminderEmail, appUrl = getAppUrl()) {
  const { saleNumber, clientName, dueOn, amount } = reminder;
  const subject = `Recordatorio de pago · Venta ${saleNumber}`;
  const date = dueDateFormat.format(dueOn);
  return {
    subject,
    ...renderCorporateEmail({
      ...corporateEmailAgencyBrand(getSmartProFallback()),
      appUrl,
      title: subject,
      preheader: `Tu cuota vence el ${date}.`,
      heading: "Tu cuota vence mañana",
      greeting: clientName && clientName !== "Cliente" ? `Hola, ${clientName}.` : "Hola.",
      intro: `Te recordamos que el ${date} vence una cuota de la venta ${saleNumber}.`,
      highlight: { label: "Monto pendiente de la cuota", value: formatCurrency(amount) },
      notices: ["Si ya realizaste el pago, puedes omitir este recordatorio."],
      closing: "Gracias.",
      signature: "Equipo SmartPro",
    }),
  };
}

async function claimReminder(candidate: CalendarCollectionDue, now: Date) {
  return database().$transaction(async (tx) => {
    // Schedule changes also take this lock. A retry must inspect the current balance and due date.
    await tx.$queryRaw`SELECT id FROM \`Sale\` WHERE id = ${candidate.saleId} FOR UPDATE`;
    const preference = await tx.saleCollectionEmailPreference.findUnique({
      where: { saleId: candidate.saleId },
      include: { sale: { select: { agencyId: true } } },
    });
    if (preference?.sale.agencyId !== SMARTPRO_AGENCY_ID || !isSaleCollectionReminderRecipient(preference.recipient)) {
      return null;
    }
    const recipient = preference.recipient;
    const currentAddress = await getSaleCollectionReminderRecipient(candidate.saleId, tx);
    if (currentAddress ? currentAddress !== recipient : !preference.recipientManuallyConfirmed) return null;

    const sale = await getSaleCollection(candidate.saleId, collectionSession, tx);
    const due = sale?.installments.find((entry) => entry.sequence === candidate.sequence && entry.dueOn === candidate.dueOn);
    if (!sale || !due || due.remaining <= 0) return null;

    const identity = { saleId: candidate.saleId, sequence: due.sequence, dueOn: new Date(`${due.dueOn}T00:00:00Z`) };
    const existing = await tx.saleCollectionEmailDelivery.findUnique({ where: { saleId_sequence_dueOn: identity } });
    if (existing) {
      if (existing.sentAt || (existing.attemptedAt && now.getTime() - existing.attemptedAt.getTime() < retryDelayMs)) {
        return null;
      }
      if (existing.recipient !== recipient || Number(existing.amount) !== due.remaining) {
        // Resend reuses the original request for an idempotency key. Do not retry an obsolete notice.
        await tx.saleCollectionEmailDelivery.update({
          where: { id: existing.id },
          data: { lastError: "La cuota o el correo cambiaron después del primer intento." },
        });
        return null;
      }
    }
    const row = existing
      ? await tx.saleCollectionEmailDelivery.update({ where: { id: existing.id }, data: { attemptedAt: now } })
      : await tx.saleCollectionEmailDelivery.create({ data: { ...identity, recipient, amount: due.remaining, attemptedAt: now } });
    return { row, mail: { saleNumber: sale.saleNumber, clientName: sale.clientName } };
  });
}

type DispatchOptions = { saleId?: string; now?: Date; send?: typeof sendEmail };

export async function dispatchSaleCollectionReminders(options: DispatchOptions = {}): Promise<SaleCollectionReminderResult> {
  const db = database();
  const result: SaleCollectionReminderResult = { sent: 0, skipped: 0, failed: 0 };
  const tomorrow = collectionAlertDates(options.now ?? new Date()).tomorrow;
  const preferences = await db.saleCollectionEmailPreference.findMany({
    ...(options.saleId ? { where: { saleId: options.saleId } } : {}),
    select: { saleId: true },
  });
  if (preferences.length === 0) return result;

  const enabledSales = new Set(preferences.map(({ saleId }) => saleId));
  const candidates = (await listCollectionDues(collectionSession, { dueOn: [tomorrow] }))
    .filter((entry) => enabledSales.has(entry.saleId));
  const send = options.send ?? sendEmail;

  for (const candidate of candidates) {
    try {
      const now = options.now ?? new Date();
      const claimed = collectionAlertDates(now).tomorrow === candidate.dueOn ? await claimReminder(candidate, now) : null;
      if (!claimed || collectionAlertDates(options.now ?? new Date()).tomorrow !== candidate.dueOn) {
        result.skipped++;
        continue;
      }

      const { row, mail } = claimed;
      let lastError = "El proveedor no confirmó el envío del recordatorio.";
      if (options.send || process.env.RESEND_API_KEY?.trim()) {
        const answer = await Promise.resolve().then(() => send({
          to: row.recipient,
          ...buildSaleCollectionReminderEmail({ ...mail, dueOn: row.dueOn, amount: Number(row.amount) }),
          idempotencyKey: `sale-collection-reminder/${row.id}`,
          tags: [{ name: "source", value: "sale-collection-reminder" }],
        })).catch(() => null);
        if (answer?.delivered) {
          await db.saleCollectionEmailDelivery.updateMany({ where: { id: row.id, sentAt: null }, data: {
            sentAt: options.now ?? new Date(), providerMessageId: answer.id ?? null, lastError: "",
          } });
          result.sent++;
          continue;
        }
      } else {
        lastError = "El envío de correos de SmartPro no está configurado.";
      }
      await db.saleCollectionEmailDelivery.updateMany({
        where: { id: row.id, sentAt: null, attemptedAt: row.attemptedAt },
        data: { lastError },
      });
      result.failed++;
    } catch {
      console.error("[smartpro:recordatorios-cobro] No se pudo completar un recordatorio de cuota.");
      result.failed++;
    }
  }
  return result;
}
