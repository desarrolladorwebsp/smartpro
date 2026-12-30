// Códigos cerrados. Nunca transmitir la URL real, datos de formularios o texto del DOM.
export const pages = [
  "/",
  "/contacto",
  "/servicios",
  "/producto",
  "/carrito",
  "/checkout",
  "/cotizar",
  "/gracias",
  "/otra",
] as const;
export const channels = ["direct", "organic", "paid", "social", "referral", "email", "unknown"] as const;
export const devices = ["desktop", "tablet", "mobile"] as const;
export const actions = [
  "page_view",
  "engaged",
  "scroll_depth",
  "contact_click",
  "click",
  "visible_time",
  "form_view",
  "form_start",
  "form_step_1",
  "form_step_2",
  "quote_click",
  "search",
  "filter_applied",
  "document_view",
  "request_open",
  "form_attempt",
  "form_invalid",
  "form_error",
  "form_submitted",
  "view_content",
  "cart_start",
  "checkout_start",
  "schedule_click",
  "payment_started",
  "not_found",
] as const;
export const conversions = ["lead", "purchase", "booking"] as const;
export const goals = { leads: "Captación de contactos", sales: "Ventas", bookings: "Reservas" };
export const retentionOptions = [3, 6, 12, 24];
export const uuidV4 = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export const maxBatch = 20;
export type ExternalEvent = {
  id: string;
  sessionId: string;
  visitorId: string;
  name: (typeof actions)[number] | (typeof conversions)[number];
  path: (typeof pages)[number];
  value?: number;
  device?: (typeof devices)[number];
  channel?: (typeof channels)[number];
};
export function validEvent(input: unknown, confirmed = false): input is ExternalEvent {
  if (!input || typeof input !== "object" || Array.isArray(input)) return false;
  const row = input as ExternalEvent;
  if (
    Object.keys(row).some(
      (k) => !["id", "sessionId", "visitorId", "path", "name", "value", "device", "channel"].includes(k),
    )
  )
    return false;
  if (![row.id, row.sessionId, row.visitorId].every((id) => typeof id === "string" && uuidV4.test(id)))
    return false;
  if (row.device !== undefined && !devices.includes(row.device)) return false;
  if (row.channel !== undefined && !channels.includes(row.channel)) return false;
  const names: readonly string[] = confirmed ? conversions : actions;
  if (!names.includes(row.name) || !pages.includes(row.path)) return false;
  if (row.name === "visible_time") return Number.isInteger(row.value) && row.value! > 0 && row.value! <= 3600;
  if (row.name === "scroll_depth") return [25, 50, 75, 90].includes(row.value ?? 0);
  if (row.name === "purchase") return Number.isSafeInteger(row.value) && row.value! > 0 && row.value! <= 1e10;
  return row.value === undefined;
}
export function chileDay(date: Date) {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Santiago",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
}
export function retentionCutoff(now: Date, months: number) {
  const cutoff = new Date(now);
  const day = cutoff.getUTCDate();
  cutoff.setUTCDate(1);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - months);
  const end = new Date(cutoff);
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  cutoff.setUTCDate(Math.min(day, end.getUTCDate()));
  return cutoff;
}
