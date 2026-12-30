import { randomUUID } from "node:crypto";
import { getPrismaClient } from "../../db";
import { generateApiCredentials } from "../../api/v1/keys";
import { goals, retentionOptions } from "./contract";

export function analyticsDb() {
  const db = getPrismaClient();
  if (!db) throw new Error("Base no disponible");
  return db;
}

export async function owners() {
  const db = analyticsDb();
  const [companies, persons] = await Promise.all([
    db.business.findMany({ where: { deletedAt: null }, select: { id: true, name: true } }),
    db.client.findMany({
      where: { deletedAt: null, businessId: null },
      select: { id: true, contactFirstName: true, contactLastName: true, companyName: true },
    }),
  ]);
  return [
    ...companies.map((c) => ({ key: "business:" + c.id, label: c.name })),
    ...persons.map((c) => ({
      key: "person:" + c.id,
      label: [c.contactFirstName, c.contactLastName].join(" ").trim() || c.companyName,
    })),
  ].sort((a, b) => a.label.localeCompare(b.label, "es"));
}

export function normalizeDomain(input: string) {
  const domain = input
    .trim()
    .toLowerCase()
    .replace(/^https:\/\//, "")
    .replace(/\/$/, "");
  if (
    domain.length > 150 ||
    !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain) ||
    ["smartpro.cl", "www.smartpro.cl"].includes(domain)
  )
    return null;
  return domain;
}

export async function provision(ownerKey: string, domainInput: string, goal: string, retentionMonths: number) {
  const domain = normalizeDomain(domainInput);
  if (!domain || !Object.hasOwn(goals, goal) || !retentionOptions.includes(retentionMonths))
    throw new Error("Configuración inválida");
  const owner = (await owners()).find((o) => o.key === ownerKey);
  if (!owner) throw new Error("Cliente no disponible");
  const siteId = randomUUID();
  const { secretKey, ...credentials } = generateApiCredentials(
    process.env.NODE_ENV === "production" ? "live" : "test",
  );
  await analyticsDb().analyticsConnection.create({
    data: {
      ownerKey,
      goal,
      retentionMonths,
      site: { create: { id: siteId, domain, name: owner.label.slice(0, 160) || domain } },
      apiClient: {
        create: {
          ...credentials,
          name: domain,
          slug: "analytics-" + siteId,
          allowedOrigins: [],
          scopes: ["analytics:write"],
        },
      },
    },
  });
  return { siteId, secretKey };
}

export async function manageConnection(siteId: string, action: string, months: number) {
  return analyticsDb().$transaction(async (tx) => {
    const link = await tx.analyticsConnection.findUniqueOrThrow({
      where: { siteId },
      include: { apiClient: true },
    });
    if (action === "retention" && retentionOptions.includes(months)) {
      await tx.analyticsConnection.update({ where: { siteId }, data: { retentionMonths: months } });
      return {};
    }
    const id = link.apiClientId;
    if (action === "renew") {
      const { secretKey, ...credentials } = generateApiCredentials(
        process.env.NODE_ENV === "production" ? "live" : "test",
      );
      await tx.analyticsConnection.update({ where: { siteId }, data: { verifiedAt: null } });
      await tx.apiClient.update({ where: { id }, data: { ...credentials, status: "ACTIVE", lastUsedAt: null } });
      return { secretKey };
    }
    const status =
      action === "pause" ? "SUSPENDED" : action === "resume" ? "ACTIVE" : action === "revoke" ? "REVOKED" : null;
    if (!status || link.apiClient.status === "REVOKED") throw new Error("Acción no disponible");
    const change = await tx.apiClient.updateMany({
      where: { id, status: link.apiClient.status },
      data: { status },
    });
    if (!change.count) throw new Error("Estado cambiado");
    return {};
  });
}
