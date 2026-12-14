import { setTimeout } from "node:timers/promises";
import { Prisma } from "@prisma/client";
import { linkImportedContact } from "@/lib/clients/account-repository";
import { prisma } from "@/lib/db";
import { parseClientServiceInterests } from "@/lib/clients/service-interests";
import { sendpulseExecutiveScope } from "./executives";
import { fetchContactProfile, resolveContact, type ContactAction } from "./contact";

type ImportContact = NonNullable<ReturnType<typeof resolveContact>>;

const defaultAssignment = {
  key: "default",
  emails: ["cgallo@smartpro.cl", "iuribe@smartpro.cl"],
};

async function nextExecutive(tx: Prisma.TransactionClient, lastExecutiveId: string | null) {
  const executives = await tx.user.findMany({
    where: {
      email: { in: defaultAssignment.emails },
      ...sendpulseExecutiveScope,
    },
    select: { id: true, email: true },
  });
  const byEmail = new Map(executives.map(({ email, id }) => [email.toLowerCase(), id]));
  const eligible = defaultAssignment.emails.flatMap((email) => byEmail.get(email) ?? []);
  if (!eligible.length) return null;
  const last = eligible.findIndex((id) => id === lastExecutiveId);
  return eligible[(last + 1) % eligible.length];
}

export async function registerSendpulseContact(action: ContactAction): Promise<200 | 409 | 422 | 503> {
  try {
    if (!prisma) return 503;
    const linked = await prisma.sendpulseContact.findUnique({ where: { externalId: action.id }, select: { clientId: true } });
    if (linked) {
      if (!action.ad && !action.serviceInterests) return 200;
      await importSendpulseContact({
        externalId: action.id, firstName: "", lastName: "", phone: "", email: "",
        ad: action.ad, serviceInterests: action.serviceInterests, requestedAt: action.requestedAt,
      });
      return 200;
    }

    const apiKey = process.env.SENDPULSE_API_KEY?.trim();
    const profile = apiKey ? await fetchContactProfile(action.id, apiKey).catch(() => undefined) : undefined;
    const contact = resolveContact(action, profile);
    if (!contact) return apiKey && !profile ? 503 : 422;

    return await importSendpulseContact(contact) === "conflict" ? 409 : 200;
  } catch {
    console.error("[smartpro:sendpulse] No se pudo guardar la ficha.");
    return 503;
  }
}

function isRetryableConflict(error: unknown) {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return false;
  if (error.code === "P2002" || error.code === "P2034") return true;

  // Prisma wraps MariaDB transaction conflicts from raw queries differently from model writes.
  const adapterError = error.meta?.driverAdapterError;
  const cause = adapterError instanceof Error
    ? adapterError.cause as { kind?: string; originalCode?: string } | undefined
    : undefined;
  return error.code === "P2010" && (cause?.kind === "TransactionWriteConflict" ||
    ["1020", "1205", "1213"].includes(cause?.originalCode ?? ""));
}

async function findOrRegisterAd(tx: Prisma.TransactionClient, ad: ImportContact["ad"]) {
  if (!ad) return null;
  const rule = await tx.sendpulseAdRule.upsert({
    where: { adId: ad.id },
    create: { adId: ad.id, title: ad.title },
    update: {},
  });
  if (!rule.title && ad.title) {
    await tx.sendpulseAdRule.updateMany({
      where: { adId: ad.id, title: "" },
      data: { title: ad.title },
    });
  }
  return rule;
}

async function applyRequestedService(
  tx: Prisma.TransactionClient,
  clientId: string,
  contact: ImportContact,
  lastRequest?: Date | null,
) {
  const serviceInterests = contact.serviceInterests;
  if (!serviceInterests?.length || (lastRequest && (!contact.requestedAt || contact.requestedAt <= lastRequest))) return;
  const client = await tx.client.findFirst({
    where: { id: clientId, deletedAt: null },
    select: { businessId: true },
  });
  if (!client) return;
  const data = { serviceInterests };
  const result = client.businessId
    ? await tx.business.updateMany({ where: { id: client.businessId, deletedAt: null }, data })
    : await tx.client.updateMany({ where: { id: clientId, deletedAt: null }, data });
  if (result.count > 0) return contact.requestedAt ?? new Date();
}

export async function importSendpulseContact(contact: ImportContact) {
  const db = prisma;
  if (!db) throw new Error("No hay conexión a la base de datos.");

  const digits = contact.phone.slice(1);
  const phoneVariants = [digits, `00${digits}`];
  if (/^569\d{8}$/.test(digits)) phoneVariants.push(digits.slice(2));
  const matchPhone = digits
    ? Prisma.sql`REGEXP_REPLACE(COALESCE(p.phone, c.phone), '[^0-9]', '') IN (${Prisma.join(phoneVariants)})`
    : Prisma.sql`FALSE`;
  const matchEmail = contact.email
    ? Prisma.sql`LOWER(TRIM(COALESCE(p.email, c.email))) = ${contact.email}`
    : Prisma.sql`FALSE`;

  for (let attempt = 0; ; attempt++) {
    try {
      return await db.$transaction(async (tx) => {
        // Lock the shared turn before checking for matching clients so simultaneous imports use the same order.
        await tx.$executeRaw`
          INSERT INTO SendpulseAssignmentCursor (\`key\`) VALUES (${defaultAssignment.key})
          ON DUPLICATE KEY UPDATE \`key\` = \`key\`
        `;
        const linked = await tx.sendpulseContact.findUnique({ where: { externalId: contact.externalId } });
        const rule = await findOrRegisterAd(tx, contact.ad);
        if (linked) {
          const serviceRequestedAt = await applyRequestedService(tx, linked.clientId, contact, linked.serviceRequestedAt);
          const adId = linked.adId ? undefined : rule?.adId;
          if (serviceRequestedAt || adId) await tx.sendpulseContact.update({
            where: { externalId: contact.externalId }, data: { serviceRequestedAt, adId },
          });
          return "existing";
        }

        const matches = await tx.$queryRaw<{ id: string }[]>`
          SELECT c.id FROM Client c
          LEFT JOIN ClientContact cc ON cc.legacyClientId = c.id
          LEFT JOIN Contact p ON p.id = cc.contactId
          WHERE (${matchPhone}) OR (${matchEmail})
          LIMIT 2
        `;
        if (matches.length > 1) return "conflict";

        let clientId = matches[0]?.id;
        const created = !clientId;
        let serviceRequestedAt: Date | undefined;
        if (!clientId) {
          const activeRule = rule?.active ? rule : null;
          const assigned = activeRule?.executiveEmail ? await tx.user.findFirst({
            where: { email: activeRule.executiveEmail, ...sendpulseExecutiveScope },
            select: { id: true },
          }) : null;
          const cursor = assigned ? null : await tx.sendpulseAssignmentCursor.findUniqueOrThrow({
            where: { key: defaultAssignment.key },
          });
          const executiveId = assigned?.id ?? await nextExecutive(tx, cursor?.lastExecutiveId ?? null);
          const serviceInterests = contact.serviceInterests ??
            parseClientServiceInterests(activeRule?.serviceInterests) ?? undefined;
          const legacy = await tx.client.create({
            data: {
              companyName: "",
              contactFirstName: contact.firstName,
              contactLastName: contact.lastName,
              email: contact.email,
              phone: contact.phone,
              status: "ACTIVO",
              crmStage: "SENDPULSE",
              assignedExecutiveId: executiveId,
              serviceInterests,
            },
          });
          await linkImportedContact(tx, legacy, {
            origin: "SENDPULSE", registrationSource: "SENDPULSE", responsibleId: executiveId, serviceInterests,
          });
          if (contact.serviceInterests?.length) serviceRequestedAt = contact.requestedAt ?? new Date();
          if (!assigned && executiveId) await tx.sendpulseAssignmentCursor.update({
            where: { key: defaultAssignment.key }, data: { lastExecutiveId: executiveId },
          });
          clientId = legacy.id;
        } else {
          serviceRequestedAt = await applyRequestedService(tx, clientId, contact);
        }
        await tx.sendpulseContact.create({
          data: { externalId: contact.externalId, clientId, adId: rule?.adId, serviceRequestedAt },
        });
        return created ? "created" : "existing";
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (attempt >= 5 || !isRetryableConflict(error)) throw error;
      await setTimeout(25 * 2 ** attempt + Math.random() * 25);
    }
  }
}
