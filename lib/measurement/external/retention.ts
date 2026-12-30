import { getPrismaClient } from "../../db";
import { retentionCutoff } from "./contract";

export async function purgeAnalyticsDetails(now = new Date()) {
  const db = getPrismaClient();
  if (!db) throw new Error("Sin base de datos");
  const connections = await db.analyticsConnection.findMany();
  let removed = 0;
  for (const { siteId, apiClientId, retentionMonths } of connections) {
    const cutoff = retentionCutoff(now, retentionMonths);
    removed += await db.$transaction(
      async (tx) => {
        const result = await tx.analyticsEvent.deleteMany({ where: { siteId, occurredAt: { lt: cutoff } } });
        await tx.analyticsSession.deleteMany({
          where: { siteId, lastSeenAt: { lt: cutoff }, events: { none: {} } },
        });
        await tx.apiRequestLog.deleteMany({ where: { apiClientId, createdAt: { lt: cutoff } } });
        await tx.apiIdempotencyRecord.deleteMany({
          where: { apiClientId, createdAt: { lt: new Date(now.getTime() - 7 * 86400000) } },
        });
        return result.count;
      },
      { timeout: 15000 },
    );
  }
  await db.apiRequestLog.deleteMany({
    where: {
      apiClientId: null,
      path: { startsWith: "/api/v1/analytics/" },
      createdAt: { lt: new Date(now.getTime() - 7 * 86400000) },
    },
  });
  await db.analyticsRateWindow.deleteMany({ where: { expiresAt: { lt: now } } });
  return removed;
}
