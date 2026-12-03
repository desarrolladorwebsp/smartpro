import { Prisma } from "@prisma/client";
import { z } from "zod";

import type { getCurrentAdminSession } from "@/lib/auth";
import { parseCalendarDate } from "@/lib/calendar-slots";
import { commercialClientId, parseCommercialClientId } from "@/lib/clients/commercial-clients";
import { prisma } from "@/lib/db";
import { listAssignableExecutives } from "@/lib/executives/repository";

import type { HostingClientOption, HostingPlanOption, HostingRecord } from "./types";

const id = z.string().uuid();
const foreignId = z.string().trim().min(1).max(191);
const version = z.iso.datetime();
const validDate = z.string().refine((value) => parseCalendarDate(value) !== null);
const periodFields = { planId: foreignId, startsOn: validDate, endsOn: validDate };

export const hostingWrite = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("hosting"), id, version: version.nullable(), ...periodFields,
    clientKey: foreignId, responsibleId: foreignId.nullable(),
    siteUrl: z.string().trim().min(1).max(2048), panelUrl: z.string().trim().max(2048).nullable(),
  }),
  z.object({ kind: z.literal("renew"), id, version, ...periodFields }),
  z.object({
    kind: z.literal("plan"), id, version: version.nullable(),
    name: z.string().trim().min(1).max(100), durationMonths: z.number().int().min(1).max(120),
    price: z.number().int().min(0).max(2_147_483_647).nullable(), active: z.boolean(),
  }),
]);

type HostingWrite = z.infer<typeof hostingWrite>;
type Session = NonNullable<Awaited<ReturnType<typeof getCurrentAdminSession>>>;

export class HostingError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

function getDatabase() {
  if (!prisma) throw new HostingError("No hay conexión con la base de datos.", 503);
  return prisma;
}

const businessSelect = { id: true, name: true, responsibleId: true } satisfies Prisma.BusinessSelect;
const personSelect = {
  id: true, contactFirstName: true, contactLastName: true, assignedExecutiveId: true,
} satisfies Prisma.ClientSelect;
const planSelect = {
  id: true, name: true, durationMonths: true, price: true, active: true, updatedAt: true,
} satisfies Prisma.HostingPlanSelect;
const hostingInclude = {
  responsible: { select: { firstName: true, lastName: true } },
  history: { orderBy: { startsOn: "desc" } },
} satisfies Prisma.HostingServiceInclude;

function businessScope(session: Session): Prisma.BusinessWhereInput {
  return {
    deletedAt: null,
    ...(session.role === "ADMIN" ? {} : {
      OR: [
        { responsibleId: session.id },
        { clients: { some: { deletedAt: null, assignedExecutiveId: session.id } } },
      ],
    }),
  };
}

function personScope(session: Session): Prisma.ClientWhereInput {
  return {
    deletedAt: null, businessId: null,
    ...(session.role === "ADMIN" ? {} : { assignedExecutiveId: session.id }),
  };
}

function businessOption(business: Prisma.BusinessGetPayload<{ select: typeof businessSelect }>): HostingClientOption {
  return { id: commercialClientId("", business.id), name: business.name, responsibleId: business.responsibleId };
}

function personOption(person: Prisma.ClientGetPayload<{ select: typeof personSelect }>): HostingClientOption {
  return {
    id: commercialClientId(person.id),
    name: [person.contactFirstName, person.contactLastName].filter(Boolean).join(" "),
    responsibleId: person.assignedExecutiveId,
  };
}

async function findClientOption(db: Prisma.TransactionClient, session: Session, key: string) {
  const client = parseCommercialClientId(key);
  if (!client) return null;
  if (client.kind === "business") {
    const business = await db.business.findFirst({ where: { id: client.id, ...businessScope(session) }, select: businessSelect });
    return business ? businessOption(business) : null;
  }
  const person = await db.client.findFirst({ where: { id: client.id, ...personScope(session) }, select: personSelect });
  return person ? personOption(person) : null;
}

function toDateString(date: Date) {
  return date.toISOString().slice(0, 10);
}

function toPlan({ updatedAt, ...row }: Prisma.HostingPlanGetPayload<{ select: typeof planSelect }>): HostingPlanOption {
  return { ...row, version: updatedAt.toISOString() };
}

function toHosting({
  responsible, history, startsOn, endsOn, updatedAt, ...row
}: Prisma.HostingServiceGetPayload<{ include: typeof hostingInclude }>, clientName = row.clientName): HostingRecord {
  return {
    ...row,
    clientName,
    startsOn: toDateString(startsOn),
    endsOn: toDateString(endsOn),
    responsibleName: responsible ? [responsible.firstName, responsible.lastName].filter(Boolean).join(" ") : null,
    version: updatedAt.toISOString(),
    history: history.map(({ id, planName, planPrice, startsOn, endsOn, renewedAt, renewedBy }) => ({
      id, planName, planPrice, startsOn: toDateString(startsOn), endsOn: toDateString(endsOn),
      renewedAt: renewedAt.toISOString(), renewedBy,
    })),
  };
}

export async function listHostingOverview(session: Session) {
  const db = getDatabase();
  const [businesses, people, staff, plans] = await Promise.all([
    db.business.findMany({ where: businessScope(session), select: businessSelect }),
    db.client.findMany({ where: personScope(session), select: personSelect }),
    listAssignableExecutives(),
    db.hostingPlan.findMany({ select: planSelect, orderBy: [{ active: "desc" }, { name: "asc" }] }),
  ]);
  const clients = [...businesses.map(businessOption), ...people.map(personOption)]
    .sort((left, right) => left.name.localeCompare(right.name, "es-CL"));
  const clientNames = new Map(clients.map(({ id, name }) => [id, name]));
  const rows = await db.hostingService.findMany({
    where: session.role === "ADMIN" ? {} : {
      OR: [{ responsibleId: session.id }, { clientKey: { in: [...clientNames.keys()] } }],
    },
    include: hostingInclude,
    orderBy: [{ endsOn: "asc" }, { id: "asc" }],
  });
  return {
    clients,
    executives: staff.map(({ id, firstName, lastName }) => ({ id, name: [firstName, lastName].filter(Boolean).join(" ") })),
    plans: plans.map(toPlan),
    hostings: rows.map((row) => toHosting(row, clientNames.get(row.clientKey))),
  };
}

function normalizeUrl(raw: string, field: string) {
  try {
    if (/[\p{Cc}\\]/u.test(raw)) throw new Error();
    const hasProtocol = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw);
    const url = new URL(hasProtocol ? raw : `https://${raw}`);
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.href.length > 2048) throw new Error();
    return url.href;
  } catch {
    throw new HostingError(`Ingresa una dirección HTTP o HTTPS válida para ${field}.`);
  }
}

function datePeriod(input: { startsOn: string; endsOn: string }) {
  const startsOn = parseCalendarDate(input.startsOn);
  const endsOn = parseCalendarDate(input.endsOn);
  if (!startsOn || !endsOn || endsOn <= startsOn) {
    throw new HostingError("La fecha de término debe ser posterior a la fecha de inicio.");
  }
  return { startsOn, endsOn };
}

function versionConflict() {
  return new HostingError("El registro cambió. Actualiza la página y vuelve a intentarlo.", 409);
}

function nextVersion(previous: Date) {
  return new Date(Math.max(Date.now(), previous.getTime() + 1));
}

async function activePlan(db: Prisma.TransactionClient, planId: string) {
  const plan = await db.hostingPlan.findFirst({ where: { id: planId, active: true }, select: { id: true, name: true, price: true } });
  if (!plan) throw new HostingError("Selecciona un plan de hosting activo.");
  return { planId: plan.id, planName: plan.name, planPrice: plan.price };
}

async function savePlan(input: Extract<HostingWrite, { kind: "plan" }>) {
  const db = getDatabase();
  const { id, version, name, durationMonths, price, active } = input;
  const details = { name, durationMonths, price, active };
  if (!version) return { plan: toPlan(await db.hostingPlan.create({ data: { id, ...details }, select: planSelect })) };
  const updatedAt = new Date(version);
  try {
    const plan = await db.hostingPlan.update({
      where: { id, updatedAt }, data: { ...details, updatedAt: nextVersion(updatedAt) }, select: planSelect,
    });
    return { plan: toPlan(plan) };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") throw versionConflict();
    throw error;
  }
}

async function validateResponsible(db: Prisma.TransactionClient, responsibleId: string | null) {
  if (!responsibleId) return;
  const owner = await db.user.findFirst({
    where: { id: responsibleId, role: { in: ["EXECUTIVE", "ADMIN"] }, status: "ACTIVE", deletedAt: null },
    select: { id: true },
  });
  if (!owner) throw new HostingError("Selecciona un responsable activo o la opción Sin asignar.");
}

async function createHosting(db: Prisma.TransactionClient, input: Extract<HostingWrite, { kind: "hosting" }>, session: Session) {
  const client = await findClientOption(db, session, input.clientKey);
  if (!client) throw new HostingError("El cliente seleccionado no está disponible.", 404);
  await validateResponsible(db, input.responsibleId);
  const row = await db.hostingService.create({
    data: {
      id: input.id, clientKey: client.id, clientName: client.name, responsibleId: input.responsibleId,
      siteUrl: normalizeUrl(input.siteUrl, "el sitio"), panelUrl: input.panelUrl ? normalizeUrl(input.panelUrl, "el panel") : null,
      ...datePeriod(input), ...await activePlan(db, input.planId),
    },
    include: hostingInclude,
  });
  return toHosting(row);
}

async function updateHosting(db: Prisma.TransactionClient, input: Exclude<HostingWrite, { kind: "plan" }>, session: Session) {
  const current = await db.hostingService.findUnique({ where: { id: input.id } });
  if (!current) throw new HostingError("El hosting no está disponible.", 404);
  const currentClient = await findClientOption(db, session, current.clientKey);
  if (session.role !== "ADMIN" && current.responsibleId !== session.id && !currentClient) {
    throw new HostingError("El hosting no está disponible.", 404);
  }
  if (current.updatedAt.toISOString() !== input.version) throw versionConflict();

  const period = datePeriod(input);
  let changes: Prisma.HostingServiceUncheckedUpdateManyInput;
  if (input.kind === "renew") {
    if (period.startsOn <= current.endsOn) {
      throw new HostingError("La renovación debe comenzar después del vencimiento anterior.");
    }
    changes = { ...period, ...await activePlan(db, input.planId) };
  } else {
    if (input.startsOn !== toDateString(current.startsOn) || input.endsOn !== toDateString(current.endsOn)) {
      throw new HostingError("Registra una renovación para modificar las fechas del periodo.");
    }
    const sameClient = input.clientKey === current.clientKey;
    const client = sameClient ? currentClient : await findClientOption(db, session, input.clientKey);
    if (!sameClient && !client) throw new HostingError("El cliente seleccionado no está disponible.", 404);
    if (input.responsibleId !== current.responsibleId) await validateResponsible(db, input.responsibleId);
    changes = {
      clientKey: client?.id ?? current.clientKey, clientName: client?.name ?? current.clientName,
      responsibleId: input.responsibleId,
      siteUrl: normalizeUrl(input.siteUrl, "el sitio"), panelUrl: input.panelUrl ? normalizeUrl(input.panelUrl, "el panel") : null,
      ...(input.planId === current.planId ? {} : await activePlan(db, input.planId)),
    };
  }

  const result = await db.hostingService.updateMany({
    where: { id: current.id, updatedAt: current.updatedAt },
    data: { ...changes, updatedAt: nextVersion(current.updatedAt) },
  });
  if (result.count !== 1) throw versionConflict();

  if (input.kind === "renew") {
    await db.hostingRenewal.create({
      data: {
        hostingId: current.id, planName: current.planName, planPrice: current.planPrice,
        startsOn: current.startsOn, endsOn: current.endsOn, renewedBy: session.email,
      },
    });
  }
  const saved = await db.hostingService.findUniqueOrThrow({ where: { id: current.id }, include: hostingInclude });
  return toHosting(saved, input.kind === "renew" ? currentClient?.name : undefined);
}

export async function saveHosting(input: HostingWrite, session: Session) {
  try {
    if (input.kind === "plan") return await savePlan(input);
    const hosting = await getDatabase().$transaction((db) => input.kind === "hosting" && !input.version
      ? createHosting(db, input, session)
      : updateHosting(db, input, session));
    return { hosting };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2034") throw versionConflict();
      if (error.code === "P2002") {
        throw new HostingError(input.kind === "plan"
          ? "Ya existe un plan con estos datos."
          : "Ya existe un registro con estos datos. Actualiza la página para revisarlo.", 409);
      }
    }
    throw error;
  }
}
