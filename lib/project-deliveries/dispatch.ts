import { DEFAULT_AGENCIES, getSmartProFallback, parseAgencyIdentity, type AgencyIdentity } from "../agencies/types";
import { getAppUrl } from "../app-url";
import { prisma } from "../db";
import { corporateEmailAgencyBrand, normalizeAppUrl } from "../email/brand";
import { sendEmail } from "../email/resend";
import { renderCorporateEmail } from "../email/template";
import { eligibleSaleWhere, isProjectDeliveryRecipientCurrent, recipientSelect } from "./eligibility";
import { createProjectDeliveryToken, PROJECT_DELIVERY_LINK_DAYS } from "./token";

const hourMs = 60 * 60 * 1_000;
const reminderIntervalMs = 7 * 24 * hourMs;
const sendLeaseMs = 5 * 60 * 1_000;
const providerRetryWindowMs = 23 * hourMs;
const outdatedRecipient = "El correo del contacto ya no coincide con el destinatario de la entrega.";

type SendOptions = { now?: Date; transport?: typeof sendEmail };
type SendResult = { status: "sent" | "failed" | "skipped"; message?: string };
type DeliveryEmail = {
  agency: AgencyIdentity;
  recipientName: string;
  saleNumber: string;
  items: { name: string; quantity: number }[];
  hasDocuments: boolean;
  hasAfterSales: boolean;
  href: string;
  isReminder: boolean;
};

function database() {
  if (!prisma) throw new Error("No hay conexión a la base de datos.");
  return prisma;
}

export function buildProjectDeliveryEmail(delivery: DeliveryEmail, appUrl = getAppUrl()) {
  const { agency, recipientName, saleNumber, items, hasDocuments, hasAfterSales, href, isReminder } = delivery;
  const subject = isReminder ? `Confirma la recepción de tu entrega · ${saleNumber}` : `Tu entrega está disponible · ${saleNumber}`;
  return {
    subject,
    ...renderCorporateEmail({
      ...corporateEmailAgencyBrand(agency),
      appUrl,
      title: subject,
      preheader: isReminder ? "Tu confirmación de recepción sigue pendiente." : "Revisa los servicios incluidos en esta entrega.",
      heading: isReminder ? "Tu recepción sigue pendiente" : "Preparamos tu entrega",
      greeting: `Hola, ${recipientName}.`,
      intro: isReminder
        ? "Te recordamos que puedes revisar los servicios entregados y confirmar su recepción en línea."
        : "Ya puedes revisar los servicios entregados. Cuando los hayas recibido, confirma la recepción en línea.",
      details: [{ label: "Venta", value: saleNumber }, ...items.map(({ name, quantity }) => ({
        label: "Servicio entregado",
        value: quantity === 1 ? name : `${name} × ${quantity}`,
      }))],
      cta: { href, label: "Revisar entrega" },
      notices: [
        ...(hasDocuments ? ["Los documentos de la entrega están disponibles en el enlace."] : []),
        ...(hasAfterSales ? ["En la entrega encontrarás la información de postventa, su plazo y el canal de contacto."] : []),
        `El enlace es personal y vence en ${PROJECT_DELIVERY_LINK_DAYS} días.`,
      ],
      closing: "Gracias por trabajar con nosotros.",
      signature: `Equipo ${agency.brandName}`,
    }),
  };
}

async function claimProjectDelivery(deliveryId: string, now: Date, automatic: boolean) {
  return database().$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM SaleProjectDelivery WHERE id = ${deliveryId} FOR UPDATE`;
    const delivery = await tx.saleProjectDelivery.findFirst({
      where: { id: deliveryId, receivedAt: null, sale: { is: eligibleSaleWhere } },
      include: {
        sale: {
          select: { ...recipientSelect, number: true, agencyId: true, agencySnapshot: true },
        },
        items: { orderBy: { quoteItem: { sortOrder: "asc" } }, select: { name: true, quantity: true } },
        _count: { select: { attachments: true } },
      },
    });
    if (!delivery?.items.length) return null;
    if (automatic && (!delivery.nextReminderAt || delivery.nextReminderAt > now)) return null;
    if (!isProjectDeliveryRecipientCurrent(delivery)) {
      await tx.saleProjectDelivery.update({
        where: { id: deliveryId },
        data: { nextReminderAt: null, lastError: outdatedRecipient },
      });
      return null;
    }
    if (delivery.attemptStartedAt && delivery.lastAttemptAt &&
        now.getTime() - delivery.lastAttemptAt.getTime() < sendLeaseMs) return null;

    const attemptExpired = delivery.attemptStartedAt &&
      now.getTime() - delivery.attemptStartedAt.getTime() >= providerRetryWindowMs;
    if (automatic && attemptExpired) {
      await tx.saleProjectDelivery.update({
        where: { id: deliveryId },
        data: { nextReminderAt: null, lastError: "El envío anterior sigue sin confirmarse. Revisa la entrega antes de reenviar." },
      });
      return null;
    }

    const attemptStartedAt = attemptExpired ? now : delivery.attemptStartedAt ?? now;
    const attemptCount = delivery.attemptStartedAt && !attemptExpired ? delivery.attemptCount : delivery.attemptCount + 1;
    await tx.saleProjectDelivery.update({
      where: { id: deliveryId },
      data: { attemptStartedAt, attemptCount, lastAttemptAt: now },
    });
    return { delivery, attemptCount, attemptStartedAt };
  });
}

async function dispatchProjectDelivery(deliveryId: string, options: SendOptions, automatic: boolean): Promise<SendResult> {
  const now = options.now ?? new Date();
  const claim = await claimProjectDelivery(deliveryId, now, automatic);
  if (!claim) return { status: "skipped", message: "La entrega no requiere otro envío en este momento." };

  const { delivery, attemptCount, attemptStartedAt } = claim;
  // Receipt confirmation can run while a job is waiting for the provider. Recheck the claim before dispatch.
  const where = { id: deliveryId, receivedAt: null, attemptCount, lastAttemptAt: now };
  const dispatchable = await database().saleProjectDelivery.findFirst({
    where: { ...where, sale: { is: eligibleSaleWhere } },
    select: { recipientEmail: true, sale: { select: recipientSelect } },
  });
  if (!dispatchable) return { status: "skipped" };
  if (!isProjectDeliveryRecipientCurrent(dispatchable)) {
    await database().saleProjectDelivery.updateMany({
      where,
      data: { nextReminderAt: null, lastError: outdatedRecipient },
    });
    return { status: "skipped", message: outdatedRecipient };
  }

  let failure = "El proveedor no confirmó el envío. Puedes reintentar desde la ficha.";
  let uncertain = false;
  if (!options.transport && !process.env.RESEND_API_KEY?.trim()) {
    failure = "El envío de correos de SmartPro no está configurado.";
  } else {
    try {
      const appUrl = normalizeAppUrl();
      const baseAgency = DEFAULT_AGENCIES.find(({ id }) => id === delivery.sale.agencyId) ?? getSmartProFallback();
      const agency = parseAgencyIdentity(delivery.sale.agencySnapshot, baseAgency);
      const token = createProjectDeliveryToken(deliveryId, attemptStartedAt);
      const input = {
        to: delivery.recipientEmail,
        ...buildProjectDeliveryEmail({
          agency,
          recipientName: delivery.recipientName,
          saleNumber: delivery.sale.number,
          items: delivery.items,
          hasDocuments: delivery._count.attachments > 0,
          hasAfterSales: delivery.afterSales !== null,
          href: `${appUrl}/entregas#token=${encodeURIComponent(token)}`,
          isReminder: Boolean(delivery.sentAt),
        }, appUrl),
        idempotencyKey: `project-delivery/${deliveryId}/${attemptCount}`,
        tags: [{ name: "source", value: "project-delivery" }],
      };
      uncertain = true;
      const result = await (options.transport ?? sendEmail)(input);
      if (result.delivered) {
        const sentAt = options.now ?? new Date();
        await database().saleProjectDelivery.updateMany({
          where,
          data: {
            sentAt: delivery.sentAt ?? sentAt,
            lastSentAt: sentAt,
            nextReminderAt: new Date(sentAt.getTime() + reminderIntervalMs),
            attemptStartedAt: null,
            lastError: "",
          },
        });
        return { status: "sent" };
      }
      uncertain = Boolean(result.uncertain);
    } catch {
      // Keep the provider retry key when delivery is uncertain.
    }
  }

  await database().saleProjectDelivery.updateMany({
    where,
    data: {
      lastError: failure,
      ...(uncertain ? {} : { attemptStartedAt: null }),
      ...(automatic ? { nextReminderAt: new Date(now.getTime() + hourMs) } : {}),
    },
  });
  return { status: "failed", message: failure };
}

export function sendProjectDelivery(deliveryId: string, options: SendOptions = {}): Promise<SendResult> {
  return dispatchProjectDelivery(deliveryId, options, false);
}

export async function sendProjectDeliveryReminders(options: SendOptions = {}) {
  const now = options.now ?? new Date();
  const pending = await database().saleProjectDelivery.findMany({
    where: {
      receivedAt: null,
      sentAt: { not: null },
      nextReminderAt: { lte: now },
      sale: { is: eligibleSaleWhere },
    },
    orderBy: [{ nextReminderAt: "asc" }, { id: "asc" }],
    select: { id: true },
    take: 20,
  });
  const result = { checked: pending.length, sent: 0, failed: 0, skipped: 0 };
  for (const { id } of pending) {
    try {
      const { status } = await dispatchProjectDelivery(id, options, true);
      result[status]++;
    } catch {
      console.error("[smartpro:entregas] Falló el recordatorio de una entrega.");
      result.failed++;
    }
  }
  return result;
}
