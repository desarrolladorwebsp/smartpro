import type { Prisma } from "@prisma/client";

import { parseContactSnapshot } from "../clients/commercial-clients";

const emailPattern = /^(?!\.)(?!.*\.\.)([a-z0-9_'+.-]*)[a-z0-9_+-]@([a-z0-9][a-z0-9-]*\.)+[a-z]{2,}$/i;

export const eligibleSaleWhere = {
  archivedAt: null,
  status: { not: "CANCELLED" },
  quote: { is: { status: "ACCEPTED" } },
  client: { deletedAt: null },
  OR: [
    { business: { is: { deletedAt: null } } },
    { businessId: null, client: { OR: [{ businessId: null }, { business: { is: { deletedAt: null } } }] } },
  ],
} satisfies Prisma.SaleWhereInput;

export const recipientSelect = {
  contact: { select: { firstName: true, lastName: true, email: true } },
  contactSnapshot: true,
  client: {
    select: {
      contactFirstName: true, contactLastName: true, email: true,
      commercialContact: { select: { contact: { select: { firstName: true, lastName: true, email: true } } } },
    },
  },
} satisfies Prisma.SaleSelect;

type SaleRecipient = Prisma.SaleGetPayload<{ select: typeof recipientSelect }>;

export function validRecipientEmail(email: string) {
  return email.length <= 191 && emailPattern.test(email);
}

export function getSaleRecipient(sale: SaleRecipient) {
  const contact = sale.contact ?? sale.client.commercialContact?.contact;
  const snapshot = parseContactSnapshot(sale.contactSnapshot);
  const email = (contact ? contact.email : sale.client.email).trim().toLowerCase();
  const name = contact
    ? [contact.firstName, contact.lastName].filter(Boolean).join(" ")
    : [sale.client.contactFirstName, sale.client.contactLastName].filter(Boolean).join(" ");
  return { name: name || snapshot?.name || "", email: validRecipientEmail(email) ? email : "" };
}

export function isProjectDeliveryRecipientCurrent(delivery: { recipientEmail: string; sale: SaleRecipient }) {
  const { email } = getSaleRecipient(delivery.sale);
  return !email || email === delivery.recipientEmail;
}
