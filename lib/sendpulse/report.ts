import { Prisma } from "@prisma/client";
import { prisma } from "../db";
import type { SalesPeriod } from "../sales/summary";
import { chileStart, intakeMonths, summarizeLeads, type LeadRow } from "./metrics";

export function leadQuery(period: SalesPeriod, now: Date) {
  const months = intakeMonths(period);
  const start = chileStart(months[5] + "-01");
  const end = chileStart(new Date(Date.UTC(period.year, period.month, 1)).toISOString().slice(0, 10));
  // EXISTS keeps one row per acquisition even with several contacts, quotes or sales.
  return Prisma.sql`
    SELECT l.capturedAt,
      (b.id IS NOT NULL AND b.deletedAt IS NULL AND b.crmArchiveState IS NULL
       AND b.crmStage IN ('SENDPULSE','NEW')
       AND NOT EXISTS (SELECT 1 FROM Client c JOIN InitialContact i ON i.clientId = c.id
                       WHERE c.businessId = b.id)) AS pending,
      (l.capturedAt >= ${start} AND EXISTS (
        SELECT 1 FROM Quote q WHERE (q.businessId = l.businessId OR
          (q.businessId IS NULL AND q.clientId IN (SELECT id FROM Client WHERE businessId = l.businessId)))
          AND q.status <> 'DRAFT' AND (q.sentAt IS NOT NULL OR q.status IN ('SENT','ACCEPTED','REJECTED'))
          AND COALESCE(q.sentAt, q.createdAt) BETWEEN l.capturedAt AND ${now}
      )) AS quoted,
      (l.capturedAt >= ${start} AND EXISTS (
        SELECT 1 FROM Sale s WHERE (s.businessId = l.businessId OR
          (s.businessId IS NULL AND s.clientId IN (SELECT id FROM Client WHERE businessId = l.businessId)))
          AND s.status <> 'CANCELLED' AND s.archivedAt IS NULL
          AND s.soldAt BETWEEN l.capturedAt AND ${now}
      )) AS converted
    FROM SendpulseLead l
    LEFT JOIN Business b ON b.id = l.businessId AND l.capturedAt >= ${start}
    WHERE l.capturedAt >= ${chileStart(months[0] + "-01")} AND l.capturedAt < ${end}
      AND l.capturedAt <= ${now}`;
}

export async function getLeadReport(period: SalesPeriod) {
  if (!prisma) throw new Error("Sin conexión al CRM");
  const now = new Date();
  return summarizeLeads(period, await prisma.$queryRaw<LeadRow[]>(leadQuery(period, now)), now);
}
