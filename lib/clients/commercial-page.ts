import { Prisma, type PrismaClient } from "@prisma/client";
import { z } from "zod";
import { chileDate } from "../tracking/plan";
import { commercialClientId } from "./commercial-clients";

const date = z.union([z.literal(""), z.iso.date().refine(d => d >= "1000-01-01" && d < "9999-12-31")]);
export const commercialFilters = z.object({
  section: z.enum(["ventas", "cotizaciones"]),
  page: z.coerce.number().int().positive().max(10000000).default(1),
  query: z.string().trim().max(300).default(""),
  status: z.string().max(32).default(""),
  from: date.default(""), until: date.default(""),
});

// Find the first instant of a Chilean day, including days that start at 01:00.
function boundary(day: string, after: boolean) {
  let low = Date.parse(day) + (after ? 86400000 : 0);
  let high = low + 8 * 3600000;
  while (high - low > 60000) {
    const mid = low + Math.floor((high - low) / 120000) * 60000;
    const local = chileDate(new Date(mid));
    if (local < day || (after && local === day)) low = mid;
    else high = mid;
  }
  return new Date(high);
}

type RecordRow = {
  id: string; number: string; contact: string; date: Date; validUntil: Date | null;
  status: string; total: Prisma.Decimal; paid: Prisma.Decimal;
};
type Actor = { id: string; role: "ADMIN" | "EXECUTIVE" };
export async function commercialPage(db: PrismaClient, businessId: string, actor: Actor, input: z.infer<typeof commercialFilters>) {
  const sales = input.section === "ventas";
  const pageSize = 10;
  const date = sales ? Prisma.sql`r.soldAt` : Prisma.sql`r.createdAt`;
  const table = sales ? Prisma.sql`Sale` : Prisma.sql`Quote`;
  const paid = sales ? Prisma.sql`COALESCE((SELECT SUM(ROUND(p.amount)) FROM SalePayment p WHERE p.saleId=r.id),0)` : Prisma.sql`0`;
  const contact = Prisma.sql`COALESCE(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(r.contactSnapshot,'$.name')), 'null'),
    TRIM(CONCAT_WS(' ',c.contactFirstName,c.contactLastName)))`;
  const pattern = "%" + input.query.replace(/[!%_]/g, "!$&") + "%";
  const base = Prisma.sql`
    SELECT r.id, r.number, ${contact} AS contact, ${date} AS date,
      ${sales ? Prisma.sql`NULL` : Prisma.sql`r.validUntil`} AS validUntil,
      r.status AS originalStatus, r.total, ${paid} AS paid
    FROM ${table} r LEFT JOIN Client c ON c.id=r.clientId
    WHERE r.businessId=${businessId}
    ${sales ? Prisma.sql`AND r.archivedAt IS NULL` : Prisma.empty}
    ${input.from ? Prisma.sql`AND ${date} >= ${boundary(input.from, false)}` : Prisma.empty}
    ${input.until ? Prisma.sql`AND ${date} < ${boundary(input.until, true)}` : Prisma.empty}
    ${input.query ? Prisma.sql`AND CONCAT_WS(' ',r.number,${contact}) COLLATE utf8mb4_unicode_ci LIKE ${pattern} ESCAPE '!'` : Prisma.empty}`;
  const state = sales ? Prisma.sql`CASE WHEN originalStatus='CANCELLED' THEN 'CANCELLED'
    WHEN paid<=0 THEN 'UNPAID' WHEN paid>=ROUND(total) THEN 'PAID' ELSE 'PARTIAL' END` : Prisma.sql`originalStatus`;
  const rows = Prisma.sql`SELECT rawRows.*, ${state} AS status FROM (${base}) rawRows`;
  return db.$transaction(async tx => {
    const groups = await tx.$queryRaw<{status:string; qty:bigint; amount:Prisma.Decimal}[]>`
      SELECT status, COUNT(*) AS qty, SUM(total) AS amount FROM (${rows}) grouped GROUP BY status`;
    const cards: Record<string,number> = { "": 0 };
    let total = 0;
    for (const group of groups) {
      if (!input.status || input.status === group.status) total += Number(group.qty);
      if (group.status === "CANCELLED") continue;
      cards[group.status] = Number(sales ? group.amount : group.qty);
      cards[""] += cards[group.status];
    }
    const page = Math.min(input.page, Math.max(1, Math.ceil(total / pageSize)));
    const result = total ? await tx.$queryRaw<RecordRow[]>`
      SELECT * FROM (${rows}) paged
      ${input.status ? Prisma.sql`WHERE status=${input.status}` : Prisma.empty}
      ORDER BY date DESC, id DESC LIMIT ${pageSize} OFFSET ${(page-1)*pageSize}` : [];
    const projects = sales && result.length ? await tx.trackingProject.findMany({
      where: { clientKey: commercialClientId("", businessId), saleId: { in: result.map(r => r.id) },
        ...(actor.role !== "ADMIN" && { tasks: { some: { deletedAt: null, assignments: { some: { userId: actor.id } } } } }) },
      select: { id: true, saleId: true },
    }) : [];
    return { page, pageSize, total, cards, records: result.map(r => ({
      id: r.id, number: r.number, contact: r.contact, date: chileDate(r.date), total: Number(r.total),
      validUntil: r.validUntil ? chileDate(r.validUntil) : null, status: r.status,
      balance: Math.max(0, Math.round(Number(r.total)) - Number(r.paid)),
      projectId: projects.find(p => p.saleId === r.id)?.id,
    })) };
  });
}
export type CommercialPage = Awaited<ReturnType<typeof commercialPage>>;
