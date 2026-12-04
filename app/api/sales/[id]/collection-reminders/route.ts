import { SMARTPRO_AGENCY_ID } from "@/lib/agencies/types";
import { getCurrentAdminSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { collectionAlertDates } from "@/lib/sales/collection-alerts";
import { getSaleCollection } from "@/lib/sales/collection-repository";
import {
  dispatchSaleCollectionReminders,
  getSaleCollectionReminderRecipient,
  isSaleCollectionReminderRecipient,
  resolveSaleCollectionReminderRecipient,
} from "@/lib/sales/collection-reminder-delivery";
import type { CollectionReminderView } from "@/lib/sales/collection-reminder-view";

type Context = { params: Promise<{ id: string }> };
type Action = { action: "enable"; recipient: string } | { action: "disable" } | { action: "send"; recipient: string; dueOn: string };

function parseAction(body: unknown): Action | null {
  if (!body || typeof body !== "object" || !("action" in body)) return null;
  if (body.action === "disable") return { action: "disable" };
  if ((body.action !== "enable" && body.action !== "send") || !("recipient" in body) || typeof body.recipient !== "string") {
    return null;
  }
  const recipient = body.recipient.trim().toLowerCase();
  if (!isSaleCollectionReminderRecipient(recipient)) return null;
  if (body.action === "enable") return { action: "enable", recipient };
  if (!("dueOn" in body) || typeof body.dueOn !== "string") return null;
  return { action: "send", recipient, dueOn: body.dueOn };
}

function reply(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

async function withReminders(context: Context, action?: Action) {
  const session = await getCurrentAdminSession();
  if (!session) return reply({ error: "Inicia sesión para revisar los recordatorios." }, 401);
  if (session.role !== "ADMIN") return reply({ error: "Solo un administrador puede gestionar los recordatorios por correo." }, 403);

  try {
    const db = prisma;
    if (!db) throw new Error("No hay conexión a la base de datos.");
    const { id: saleId } = await context.params;
    const [collection, sale] = await Promise.all([
      getSaleCollection(saleId, session),
      db.sale.findFirst({ where: { id: saleId, agencyId: SMARTPRO_AGENCY_ID }, select: { id: true } }),
    ]);
    if (!collection || !sale) return reply({ error: "La venta no está disponible para gestionar recordatorios." }, 404);

    const { tomorrow } = collectionAlertDates(new Date());
    const pendingDues = collection.installments.filter(({ remaining }) => remaining > 0);
    const [registeredRecipient, savedPreference] = await Promise.all([
      getSaleCollectionReminderRecipient(saleId),
      db.saleCollectionEmailPreference.findUnique({
        where: { saleId },
        select: { recipient: true, disabled: true, recipientManuallyConfirmed: true },
      }),
    ]);

    let preference = savedPreference;
    let message: string | undefined;
    if (action?.action === "enable") {
      if (registeredRecipient && action.recipient !== registeredRecipient) {
        return reply({ error: "El correo del contacto cambió. Actualiza la página antes de activar." }, 409);
      }
      if (registeredRecipient && !(preference?.recipientManuallyConfirmed && preference.recipient === registeredRecipient)) {
        await db.saleCollectionEmailPreference.deleteMany({ where: { saleId } });
        preference = null;
      } else {
        const updates = { recipient: action.recipient, recipientManuallyConfirmed: true, disabled: false };
        preference = await db.saleCollectionEmailPreference.upsert({
          where: { saleId }, create: { saleId, ...updates }, update: updates,
        });
      }
      message = "Recordatorios por correo activados.";
    } else if (action?.action === "disable") {
      const updates = { disabled: true };
      preference = await db.saleCollectionEmailPreference.upsert({
        where: { saleId }, create: { saleId, ...updates }, update: updates,
      });
      message = "Recordatorios por correo desactivados para esta venta.";
    } else if (action?.action === "send") {
      if (action.recipient !== resolveSaleCollectionReminderRecipient(registeredRecipient, preference)) {
        return reply({ error: "Revisa el correo de cobranza y el estado de los recordatorios antes de enviar." }, 409);
      }
      if (action.dueOn !== tomorrow || !pendingDues.some(({ dueOn }) => dueOn === tomorrow)) {
        return reply({ error: "La cuota cambió o ya no vence mañana. Actualiza la página antes de enviar." }, 409);
      }
      const result = await dispatchSaleCollectionReminders({
        saleId, expectedRecipient: action.recipient, expectedDueOn: action.dueOn,
      });
      if (result.failed > 0) message = "Hay recordatorios sin confirmación del proveedor. Revisa el historial.";
      else if (result.sent > 0) message = "El proveedor de correo aceptó el recordatorio.";
      else message = "No se inició otro envío. Revisa el historial y los datos del próximo cobro.";
    }

    const records = await db.saleCollectionEmailDelivery.findMany({
      where: { saleId },
      orderBy: [{ dueOn: "desc" }, { sequence: "desc" }],
      take: 12,
      select: { id: true, sequence: true, dueOn: true, amount: true, recipient: true, attemptedAt: true, sentAt: true, lastError: true },
    });
    const reminder: CollectionReminderView = {
      registeredRecipient,
      activeRecipient: resolveSaleCollectionReminderRecipient(registeredRecipient, preference),
      savedManualRecipient: preference?.recipientManuallyConfirmed ? preference.recipient : null,
      disabled: preference?.disabled ?? false,
      tomorrow,
      tomorrowPendingAmounts: pendingDues.filter(({ dueOn, sequence }) =>
        dueOn === tomorrow && !records.some((entry) =>
          entry.sentAt && entry.sequence === sequence && entry.dueOn.toISOString().slice(0, 10) === dueOn))
        .map(({ remaining }) => remaining),
      deliveries: records.map(({ dueOn, amount, attemptedAt, sentAt, lastError, ...entry }) => ({
        ...entry,
        dueOn: dueOn.toISOString().slice(0, 10),
        amount: Number(amount),
        attemptedAt: attemptedAt?.toISOString() ?? null,
        sentAt: sentAt?.toISOString() ?? null,
        failed: Boolean(lastError),
      })),
    };
    return reply({ reminder, message });
  } catch {
    console.error("[smartpro:cobros] No se pudieron gestionar los recordatorios.");
    return reply({ error: "No se pudieron gestionar los recordatorios de cobro." }, 500);
  }
}

export function GET(_request: Request, context: Context) {
  return withReminders(context);
}

export async function POST(request: Request, context: Context) {
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return reply({ error: "Envía una solicitud válida." }, 415);
  }
  const action = parseAction(await request.json().catch(() => null));
  if (!action) return reply({ error: "Revisa la acción y el correo del recordatorio." }, 400);
  return withReminders(context, action);
}
