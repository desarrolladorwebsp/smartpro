import type { ClientAcquisitionOrigin, ClientRegistrationSource } from "@prisma/client";

export const CLIENT_ACQUISITION_ORIGINS = {
  CAMPAIGN_WEB: "Campaña web",
  REFERRAL: "Referido",
  SENDPULSE: "SendPulse +56 9 2250 7731",
} satisfies Record<ClientAcquisitionOrigin, string>;

const registrationLabels = {
  MANUAL: "Manual",
  SENDPULSE: "SendPulse",
  WEB_ORDER: "Pedido web",
} satisfies Record<ClientRegistrationSource, string>;

export function getClientRegistrationLabel({ registrationSource, origin }: {
  registrationSource?: ClientRegistrationSource | null;
  origin?: ClientAcquisitionOrigin | null;
}) {
  if (registrationSource) return registrationLabels[registrationSource];
  if (origin === "SENDPULSE") return registrationLabels.SENDPULSE;
  return origin ? CLIENT_ACQUISITION_ORIGINS[origin] : "Origen sin registrar";
}

export function parseClientAcquisitionOrigin(value: unknown): ClientAcquisitionOrigin | null | undefined {
  if (value === undefined) return undefined;
  if (value === "" || value === null) return null;
  if (typeof value === "string" && Object.hasOwn(CLIENT_ACQUISITION_ORIGINS, value)) {
    return value as ClientAcquisitionOrigin;
  }
  throw new Error("Selecciona un origen válido o deja el campo vacío.");
}
