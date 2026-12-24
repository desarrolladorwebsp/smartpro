import type { Prisma } from "@prisma/client";
import { automaticExecutiveEmail } from "./assignment-config.mjs";

export async function automaticExecutiveId(db: Pick<Prisma.TransactionClient, "user">) {
  const executive = await db.user.findFirst({
    where: {
      email: automaticExecutiveEmail,
      role: { in: ["ADMIN", "EXECUTIVE"] },
      status: "ACTIVE",
      deletedAt: null,
    },
    select: { id: true },
  });
  return executive?.id ?? null;
}
