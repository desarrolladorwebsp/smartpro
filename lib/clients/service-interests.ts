export const CLIENT_SERVICE_INTERESTS = {
  ADVERTISING: "Campañas publicitarias",
  WEB_DEVELOPMENT: "Desarrollo web",
  PODCAST: "Podcast",
  SOCIAL_CONTENT: "Redes Sociales y Contenido",
  AUDIOVISUAL_PRODUCTION: "Producción Audiovisual",
  AUTOMATION_CONVERSION: "Automatización y Conversión",
  MEMBERSHIPS_BUSINESS: "Membresías y Negocios",
  COMPLETE_BUSINESS: "Negocio Completo",
  SYSTEMS_DEVELOPMENT: "Desarrollo de Sistemas",
  BRAND_REGISTRATION: "Registro de Marca",
} as const;

export type ClientServiceInterest = keyof typeof CLIENT_SERVICE_INTERESTS;
export const CLIENT_SERVICE_INTEREST_KEYS = Object.keys(CLIENT_SERVICE_INTERESTS) as ClientServiceInterest[];

export function parseClientServiceInterests(value: unknown): ClientServiceInterest[] | null {
  if (!Array.isArray(value) || value.some((key) => typeof key !== "string" || !Object.hasOwn(CLIENT_SERVICE_INTERESTS, key))) return null;
  return CLIENT_SERVICE_INTEREST_KEYS.filter((key) => value.includes(key));
}

function normalizeServiceName(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").replace(/&/g, " y ").trim().replace(/\s+/g, " ").toLowerCase();
}

const interestsByName = new Map<string, ClientServiceInterest>(
  CLIENT_SERVICE_INTEREST_KEYS.map((key) => [normalizeServiceName(CLIENT_SERVICE_INTERESTS[key]), key]),
);
interestsByName.set("campana publicitaria", "ADVERTISING");
interestsByName.set("desarrollo sistemas", "SYSTEMS_DEVELOPMENT");

export function clientServiceInterestFromName(value: string): ClientServiceInterest | undefined {
  return interestsByName.get(normalizeServiceName(value));
}
