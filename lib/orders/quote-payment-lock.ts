import type { Prisma } from "@prisma/client";

export async function lockQuoteForPayment(tx: Prisma.TransactionClient, quoteId: string) {
  const [quote] = await tx.$queryRaw<Array<{
    clientId: string | null;
    publicLinkVersion: number;
    updatedAt: Date;
  }>>`
    SELECT clientId, publicLinkVersion, updatedAt FROM Quote WHERE id = ${quoteId} FOR UPDATE
  `;

  return quote ?? null;
}
