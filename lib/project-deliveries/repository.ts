import { Prisma } from "@prisma/client";

import { DEFAULT_AGENCIES, getSmartProFallback, parseAgencyIdentity } from "@/lib/agencies/types";
import { normalizeEmail, type AdminSessionRole } from "@/lib/auth";
import { prepareClientAttachment } from "@/lib/clients/attachment-repository";
import { prisma } from "@/lib/db";
import { getSaleCollection } from "@/lib/sales/collection-repository";
import { eligibleSaleWhere, getSaleRecipient, isProjectDeliveryRecipientCurrent, recipientSelect, validRecipientEmail } from "./eligibility";
import {
  PROJECT_DELIVERY_MAX_FILES, PROJECT_DELIVERY_MAX_UPLOAD_BYTES, PROJECT_DELIVERY_SUPPORT_EMAIL, type ProjectDeliveryAfterSales,
  type ProjectDeliveryDashboard, type ProjectDeliveryItem, type ProjectDeliveryRecord, type ProjectDeliveryResource,
  type PublicProjectDelivery,
} from "./types";
import { sendProjectDelivery } from "./dispatch";
import { readProjectDeliveryToken } from "./token";

type DeliverySession = { email: string; role: AdminSessionRole };

const itemSelect = { id: true, planName: true, quantity: true } satisfies Prisma.QuoteItemSelect;
const publicRecipientSelect = {
  recipientEmail: true,
  sale: { select: recipientSelect },
} satisfies Prisma.SaleProjectDeliverySelect;
const deliverySelect = {
  id: true,
  recipientName: true,
  recipientEmail: true,
  notes: true,
  resources: true,
  afterSales: true,
  createdAt: true,
  sentAt: true,
  lastSentAt: true,
  receivedAt: true,
  lastError: true,
  items: { select: { quoteItemId: true, name: true, quantity: true }, orderBy: [{ quoteItem: { sortOrder: "asc" } }, { id: "asc" }] },
  attachments: { select: { id: true, name: true }, orderBy: { id: "asc" } },
} satisfies Prisma.SaleProjectDeliverySelect;
type DeliveryRow = Prisma.SaleProjectDeliveryGetPayload<{ select: typeof deliverySelect }>;

export class ProjectDeliveryError extends Error {
  constructor(message: string, readonly status: 400 | 403 | 404 | 409 | 413) {
    super(message);
  }
}

function database() {
  if (!prisma) throw new Error("Base de datos no disponible.");
  return prisma;
}

function object(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function readText(value: unknown, max: number) {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text.length <= max ? text : null;
}

function readResources(value: unknown): ProjectDeliveryResource[] | null {
  if (!Array.isArray(value) || value.length > 10) return null;
  const result: ProjectDeliveryResource[] = [];
  for (const entry of value) {
    const resource = object(entry);
    const kind = resource?.kind;
    const label = readText(resource?.label, 120);
    const url = readText(resource?.url, 2048);
    if ((kind !== "LINK" && kind !== "ACCESS") || !label || !url) return null;
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.href.length > 2048) return null;
      result.push({ kind, label, url: parsed.href });
    } catch {
      return null;
    }
  }
  return result;
}

function readAfterSales(value: unknown): ProjectDeliveryAfterSales | null {
  const entry = object(value);
  const scope = readText(entry?.scope, 750);
  const term = readText(entry?.term, 191);
  return scope && term ? { scope, term, contact: PROJECT_DELIVERY_SUPPORT_EMAIL } : null;
}

function readRequest(value: unknown) {
  const input = object(value);
  const itemIds = input?.itemIds;
  if (!Array.isArray(itemIds) || !itemIds.length || itemIds.length > 100 ||
      itemIds.some((id) => typeof id !== "string" || !id.length || id.length > 191) ||
      new Set(itemIds).size !== itemIds.length) {
    throw new ProjectDeliveryError("Selecciona los servicios que quieres entregar.", 400);
  }
  const email = readText(input?.recipientEmail ?? "", 191);
  const recipientEmail = normalizeEmail(email ?? "");
  const recipientName = readText(input?.recipientName ?? "", 191);
  const notes = readText(input?.notes, 3000);
  const resources = readResources(input?.resources);
  const afterSales = readAfterSales(input?.afterSales);
  if (recipientName === null || email === null || (recipientEmail && !validRecipientEmail(recipientEmail))) {
    throw new ProjectDeliveryError("Revisa el nombre y el correo del contacto que recibirá la entrega.", 400);
  }
  if (notes === null || !resources || (input?.afterSales != null && !afterSales)) {
    throw new ProjectDeliveryError("Revisa las notas, los enlaces HTTPS y la información de postventa.", 400);
  }
  return { itemIds: itemIds as string[], recipientName, recipientEmail, notes, resources, afterSales };
}

async function validateFiles(files: File[]) {
  if (files.length > PROJECT_DELIVERY_MAX_FILES || files.reduce((sum, file) => sum + file.size, 0) > PROJECT_DELIVERY_MAX_UPLOAD_BYTES) {
    throw new ProjectDeliveryError("Puedes adjuntar hasta 3 archivos con un peso total de 4 MB.", 413);
  }
  return Promise.all(files.map(async (file) => {
    const prepared = await prepareClientAttachment(file);
    if (!prepared.data) throw new ProjectDeliveryError(prepared.error, 400);
    return { name: prepared.data.fileName, mimeType: prepared.data.mimeType, content: prepared.data.bytes };
  }));
}

function mapDelivery(row: DeliveryRow): ProjectDeliveryRecord {
  return {
    id: row.id,
    recipientName: row.recipientName,
    recipientEmail: row.recipientEmail,
    items: row.items.map(({ quoteItemId, name, quantity }) => ({ id: quoteItemId, name, quantity })),
    notes: row.notes,
    resources: readResources(row.resources) ?? [],
    afterSales: readAfterSales(row.afterSales),
    files: row.attachments,
    createdAt: row.createdAt.toISOString(),
    sentAt: row.sentAt?.toISOString() ?? null,
    lastSentAt: row.lastSentAt?.toISOString() ?? null,
    receivedAt: row.receivedAt?.toISOString() ?? null,
    lastError: row.lastError || null,
  };
}

export async function getSaleProjectDeliveries(saleId: string, session: DeliverySession): Promise<ProjectDeliveryDashboard | null> {
  if (!saleId || saleId.length > 191 || !await getSaleCollection(saleId, session)) return null;
  const sale = await database().sale.findFirst({
    where: { id: saleId, ...eligibleSaleWhere },
    select: {
      ...recipientSelect,
      quote: { select: { items: { select: itemSelect, orderBy: [{ sortOrder: "asc" }, { id: "asc" }] } } },
      projectDeliveries: { select: deliverySelect, orderBy: [{ createdAt: "desc" }, { id: "desc" }] },
    },
  });
  if (!sale?.quote) return null;
  const assigned = new Map(
    sale.projectDeliveries.flatMap((delivery) => delivery.items.map((item) => [item.quoteItemId, delivery] as const)),
  );
  const items: ProjectDeliveryItem[] = sale.quote.items.map(({ id, planName: name, quantity }) => {
    const delivery = assigned.get(id);
    return {
      id, name, quantity,
      status: delivery?.receivedAt ? "RECEIVED" : delivery?.sentAt ? "AWAITING_RECEIPT" : "PENDING",
      deliveryId: delivery?.id,
    };
  });
  return {
    canManage: session.role === "ADMIN",
    recipient: getSaleRecipient(sale),
    items,
    deliveries: sale.projectDeliveries.map(mapDelivery),
  };
}

function requireManager(session: DeliverySession) {
  if (session.role !== "ADMIN") throw new ProjectDeliveryError("Solo un administrador puede enviar o reenviar entregas.", 403);
}

async function dispatchSavedDelivery(deliveryId: string) {
  try {
    return { deliveryId, ...await sendProjectDelivery(deliveryId) };
  } catch {
    // The saved record must stay visible and reusable if the provider call cannot finish.
    return { deliveryId, status: "failed" as const, message: "La entrega quedó guardada. Intenta reenviarla desde el historial." };
  }
}

export async function createSaleProjectDelivery(saleId: string, session: DeliverySession, data: unknown, files: File[]) {
  requireManager(session);
  if (!saleId || saleId.length > 191) throw new ProjectDeliveryError("La venta no está disponible.", 404);
  const { itemIds, recipientName: suppliedName, recipientEmail: suppliedEmail, notes, resources, afterSales } = readRequest(data);
  const attachments = await validateFiles(files);

  const delivery = await database().$transaction(async (tx) => {
    // Synchronize creation on the sale so two administrators cannot claim the same line.
    await tx.$queryRaw`SELECT id FROM \`Sale\` WHERE id = ${saleId} FOR UPDATE`;
    const sale = await tx.sale.findFirst({
      where: { id: saleId, ...eligibleSaleWhere },
      select: { ...recipientSelect, quote: { select: { items: { select: itemSelect, where: { id: { in: itemIds } } } } } },
    });
    if (!sale?.quote || !await getSaleCollection(saleId, session, tx)) {
      throw new ProjectDeliveryError("La venta necesita una cotización aceptada para registrar entregas.", 404);
    }
    const contact = getSaleRecipient(sale);
    const recipientName = suppliedName || contact.name;
    const recipientEmail = suppliedEmail || contact.email;
    if (!recipientName || recipientName.length > 191 || !recipientEmail) {
      throw new ProjectDeliveryError("Revisa el nombre y el correo del contacto que recibirá la entrega.", 400);
    }
    if (contact.email && recipientEmail !== contact.email) {
      throw new ProjectDeliveryError("El correo del contacto de la venta cambió. Actualiza la ficha para volver a confirmarlo.", 409);
    }
    if (sale.quote.items.length !== itemIds.length) {
      throw new ProjectDeliveryError("Alguno de los servicios ya no pertenece a esta venta.", 409);
    }
    if (await tx.saleProjectDeliveryItem.findFirst({ where: { quoteItemId: { in: itemIds } }, select: { id: true } })) {
      throw new ProjectDeliveryError("Alguno de los servicios pertenece a una entrega guardada. Revisa el historial antes de continuar.", 409);
    }
    return tx.saleProjectDelivery.create({
      data: {
        saleId, recipientName, recipientEmail, createdByEmail: session.email, notes, resources,
        afterSales: afterSales ?? Prisma.DbNull,
        items: { create: sale.quote.items.map(({ id, planName, quantity }) => ({ quoteItemId: id, name: planName, quantity })) },
        attachments: { create: attachments },
      },
      select: { id: true },
    });
  }).catch((error: unknown) => {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new ProjectDeliveryError("Alguno de los servicios pertenece a una entrega guardada. Revisa el historial antes de continuar.", 409);
    }
    throw error;
  });
  return dispatchSavedDelivery(delivery.id);
}

export async function resendSaleProjectDelivery(saleId: string, deliveryId: string, session: DeliverySession) {
  requireManager(session);
  if (!saleId || saleId.length > 191 || !deliveryId || deliveryId.length > 191 || !await getSaleCollection(saleId, session)) {
    throw new ProjectDeliveryError("La entrega no está disponible.", 404);
  }
  const delivery = await database().saleProjectDelivery.findFirst({
    where: { id: deliveryId, saleId, sale: { is: eligibleSaleWhere } },
    select: { id: true, receivedAt: true, ...publicRecipientSelect },
  });
  if (!delivery) throw new ProjectDeliveryError("La entrega no está disponible.", 404);
  if (delivery.receivedAt) throw new ProjectDeliveryError("El cliente ya confirmó esta entrega.", 409);
  if (!isProjectDeliveryRecipientCurrent(delivery)) {
    throw new ProjectDeliveryError("Cambió el contacto de la venta. Revisa el destinatario de la entrega.", 409);
  }
  return dispatchSavedDelivery(delivery.id);
}

function publicDeliveryWhere(id: string) {
  return { id, sentAt: { not: null }, sale: { is: eligibleSaleWhere } } satisfies Prisma.SaleProjectDeliveryWhereInput;
}

export async function getPublicProjectDelivery(token: string): Promise<PublicProjectDelivery | null> {
  const id = readProjectDeliveryToken(token);
  if (!id) return null;
  const row = await database().saleProjectDelivery.findFirst({
    where: publicDeliveryWhere(id),
    select: { ...deliverySelect, sale: { select: { ...recipientSelect, number: true, agencyId: true, agencySnapshot: true } } },
  });
  if (!row?.sentAt || !isProjectDeliveryRecipientCurrent(row)) return null;
  const { recipientName, items, notes, resources, afterSales, files, receivedAt } = mapDelivery(row);
  const agency = DEFAULT_AGENCIES.find(({ id }) => id === row.sale.agencyId) ?? getSmartProFallback();
  return {
    recipientName, items, notes, resources, afterSales, files, receivedAt,
    sentAt: row.sentAt.toISOString(),
    saleNumber: row.sale.number,
    agencyName: parseAgencyIdentity(row.sale.agencySnapshot, agency).brandName,
  };
}

export async function confirmPublicProjectDelivery(token: string): Promise<{ receivedAt: string } | null> {
  const id = readProjectDeliveryToken(token);
  if (!id) return null;
  return database().$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM \`SaleProjectDelivery\` WHERE id = ${id} FOR UPDATE`;
    const delivery = await tx.saleProjectDelivery.findFirst({
      where: publicDeliveryWhere(id), select: { id: true, receivedAt: true, ...publicRecipientSelect },
    });
    if (!delivery || !isProjectDeliveryRecipientCurrent(delivery)) return null;
    if (delivery.receivedAt) return { receivedAt: delivery.receivedAt.toISOString() };
    const receivedAt = new Date();
    await tx.saleProjectDelivery.update({ where: { id }, data: { receivedAt, nextReminderAt: null } });
    return { receivedAt: receivedAt.toISOString() };
  });
}

export async function getPublicProjectDeliveryFile(token: string, attachmentId: string) {
  const id = readProjectDeliveryToken(token);
  if (!id || !attachmentId || attachmentId.length > 191) return null;
  const attachment = await database().saleProjectDeliveryAttachment.findFirst({
    where: { id: attachmentId, deliveryId: id, delivery: { is: publicDeliveryWhere(id) } },
    select: { name: true, mimeType: true, content: true, delivery: { select: publicRecipientSelect } },
  });
  if (!attachment || !isProjectDeliveryRecipientCurrent(attachment.delivery)) return null;
  return { name: attachment.name, mimeType: attachment.mimeType, content: attachment.content };
}
