import type { Prisma } from "@prisma/client";

export const sendpulseExecutiveScope: Prisma.UserWhereInput = {
  role: { in: ["ADMIN", "EXECUTIVE"] },
  status: "ACTIVE",
  deletedAt: null,
};
