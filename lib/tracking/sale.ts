import { commercialClientId } from "../clients/commercial-clients";

// Nested create keeps the sale and its single project in the same transaction.
export function projectForSale(number: string, clientId: string, businessId?: string | null) {
  return { create: { name: "Venta " + number, clientKey: commercialClientId(clientId, businessId) } };
}
