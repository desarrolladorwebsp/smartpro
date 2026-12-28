import type { Prisma } from "@prisma/client";
import { prisma } from "../db";
import type { ClientCrmStage } from "./types";
import { parseCommercialClientId } from "./commercial-clients";

export function crmChangeNote(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

export async function recordCrmChange(tx: Prisma.TransactionClient, input: {
  accountId?: string | null;
  clientId?: string | null;
  event: "STAGE" | "CLASSIFICATION" | "ARCHIVE" | "REACTIVATION" | "DELETION" | "CALENDAR_ARCHIVE" | "CALENDAR_RESTORE";
  fromState: string;
  toState: string;
  note?: string;
  actorEmail: string;
  reactivateOn?: Date | null;
}) {
  if (input.fromState === input.toState) return;
  if (!input.actorEmail.trim()) throw new Error("Falta identificar al ejecutivo.");
  await tx.clientCrmHistory.create({ data: { ...input, note: input.note ?? "" } });
}

export async function recordCalendarArchive(tx: Prisma.TransactionClient, input: {
  clientKey: string | null;
  kind: "activity" | "meeting";
  title: string;
  start: string;
  archived: boolean;
  actorEmail: string;
}) {
  const client = input.clientKey && parseCommercialClientId(input.clientKey);
  if (!client) return;
  const where = { id: client.id };
  const linked = client.kind === "business"
    ? await tx.business.findUnique({ where, select: { id: true } })
    : await tx.client.findUnique({ where, select: { id: true } });
  if (!linked) return;

  const label = input.kind === "meeting" ? "Reunión en línea" : "Actividad";
  const when = input.start.slice(0, 10).split("-").reverse().join("/") + " " + input.start.slice(11);
  const visible = "En el calendario";
  const trash = "En la papelera";
  await recordCrmChange(tx, {
    ...(client.kind === "business" ? { accountId: linked.id } : { clientId: linked.id }),
    event: input.archived ? "CALENDAR_ARCHIVE" : "CALENDAR_RESTORE",
    fromState: input.archived ? visible : trash,
    toState: input.archived ? trash : visible,
    note: `${label} · ${input.title} · ${when}`,
    actorEmail: input.actorEmail,
  });
}

export async function moveCrmStage(
  tx: Prisma.TransactionClient,
  { clientId, businessId }: { clientId: string | null; businessId: string | null },
  fromStages: ClientCrmStage[] | null,
  nextStage: ClientCrmStage,
  reason: { actorEmail: string; note: string },
) {
  const ownerId = businessId ?? clientId;
  if (!ownerId) return false;
  const eligible = {
    deletedAt: null,
    ...(fromStages ? { crmArchiveState: null, crmStage: { in: fromStages } } : {}),
  };
  const select = { crmStage: true, crmArchiveState: true, crmReactivateOn: true } as const;
  const account = businessId
    ? await tx.business.findFirst({ where: { id: ownerId, ...eligible }, select })
    : await tx.client.findFirst({ where: { id: ownerId, businessId: null, ...eligible }, select });
  if (!account) return false;

  const fromState = account.crmArchiveState ?? account.crmStage;
  if (fromState === nextStage) return false;

  const conditions = {
    deletedAt: null,
    crmStage: account.crmStage,
    crmArchiveState: account.crmArchiveState,
    crmReactivateOn: account.crmReactivateOn,
  };
  const data = {
    crmStage: nextStage,
    ...(account.crmArchiveState ? { crmArchiveState: null, crmReactivateOn: null } : {}),
  };
  const { count } = businessId
    ? await tx.business.updateMany({ where: { id: ownerId, ...conditions }, data: { ...data, crmPosition: null } })
    : await tx.client.updateMany({ where: { id: ownerId, businessId: null, ...conditions }, data });
  if (!count) return false;

  await recordCrmChange(tx, {
    ...(businessId ? { accountId: ownerId } : { clientId: ownerId }),
    event: account.crmArchiveState ? "REACTIVATION" : "STAGE",
    fromState,
    toState: nextStage,
    ...reason,
    ...(account.crmArchiveState && account.crmReactivateOn ? { reactivateOn: account.crmReactivateOn } : {}),
  });
  return true;
}

export async function listCrmHistory(accountId: string | null, clientId?: string) {
  if (!accountId && !clientId) return [];
  if (!prisma) throw new Error("No hay conexión a la base de datos.");
  return prisma.clientCrmHistory.findMany({
    where: accountId ? { OR: [{ accountId }, { client: { businessId: accountId } }] } : { clientId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
}
