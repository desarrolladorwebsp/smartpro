export const SMARTPRO_SITE = "smartpro";
export const SESSION_IDLE_MS = 30 * 60_000;
export const INTERNAL_CONSENT_KEY = "smartpro:internal-analytics:v1";
export const CONTEXT_HEADER = "x-sp-analytics-context";
export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const publicPaths = ["/", "/tarifario", "/checkout", "/checkout/result"];

export const EVENT_NAMES = [
  "page_view", "engaged", "form_start", "cart_start", "checkout_start", "not_found", "web_vital",
  "form_view", "form_field", "form_attempt", "form_invalid", "form_error", "form_submitted",
  "section_view", "scroll_depth", "view_content", "contact_click", "quote_prepared", "schedule_click",
  "schedule_complete", "service_outbound", "payment_started", "visible_time",
] as const;
export type BrowserEventName = typeof EVENT_NAMES[number];
export type Channel = "organic" | "paid" | "social" | "email" | "referral" | "direct" | "unknown";
const channels: Channel[] = ["organic", "paid", "social", "email", "referral", "direct", "unknown"];
const sources = ["Google", "Bing", "Yahoo", "DuckDuckGo", "Facebook", "Instagram", "LinkedIn", "TikTok", "YouTube", "Meta", "WhatsApp", "Email", "Otra campaña", "Otra referencia", "Directo", "Desconocido"];
export type SessionContext = { id: string; visitorId: string; landingPath: string; channel: Channel; source: string;
  campaign?: string; ad?: string; device?: "mobile" | "tablet" | "desktop" };
export type BrowserEvent = { id: string; name: BrowserEventName; path: string; metric?: "LCP" | "INP" | "CLS"; value?: number; detail?: string };

export const fieldLabels = { name: "Nombre", phone: "Teléfono", email: "Correo", company: "Empresa", message: "Mensaje" };
const details: Partial<Record<BrowserEventName, readonly string[]>> = {
  form_field: Object.keys(fieldLabels),
  section_view: ["inicio", "servicios", "proyectos", "voceros", "nosotros", "contacto", "ubicacion"],
  scroll_depth: ["25", "50", "75", "90"],
  contact_click: ["email", "whatsapp"],
  payment_started: ["webpay", "mercadopago"],
};

// Only short, public campaign codes. Never persist arbitrary query strings or click IDs.
export function campaignCode(raw: unknown) {
  if (typeof raw !== "string" || !/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(raw) || /\d{7,}/.test(raw)) return undefined;
  return raw;
}

export function publicPath(path: unknown): path is string {
  return typeof path === "string" && publicPaths.includes(path);
}

// Exclude private links, arbitrary identifiers, query strings and long opaque segments.
export function missingPath(path: string): string | null {
  if (!path.startsWith("/") || /^\/(?:dashboard|api|_next|login|pagar|firmar|firmar-autorizacion|invitacion|cotizacion|cotizaciones)(?:\/|$)/i.test(path)) return null;
  const segments = path.split("/").filter(Boolean);
  if (path.length > 180 || segments.length === 0 || segments.length > 5 || segments.some(segment => !/^[a-z][a-z0-9_-]{0,39}$/i.test(segment) || /\d{5,}|[a-z0-9]{24,}/i.test(segment))) return "/ruta-no-identificada";
  return path;
}

export function trafficSource(url: URL, referrer: string): Pick<SessionContext, "channel" | "source"> {
  let refHost = "";
  try { refHost = new URL(referrer).hostname.toLowerCase().replace(/^www\./, ""); } catch { /* Direct navigation */ }
  const medium = (url.searchParams.get("utm_medium") ?? "").toLowerCase();
  const rawSource = (url.searchParams.get("utm_source") ?? refHost).toLowerCase();
  const match = (pattern: RegExp) => pattern.test(rawSource);
  const source = match(/^(google(?:\.[a-z.]+)?|googleads)$/) ? "Google" :
    match(/^bing(?:\.com)?$/) ? "Bing" : match(/^search\.yahoo\.com$|^yahoo$/) ? "Yahoo" :
    match(/^duckduckgo(?:\.com)?$/) ? "DuckDuckGo" : match(/^(?:[a-z]+\.)?facebook(?:\.com)?$|^fb$/) ? "Facebook" :
    match(/^(?:[a-z]+\.)?instagram(?:\.com)?$|^ig$/) ? "Instagram" : match(/^linkedin(?:\.com)?$/) ? "LinkedIn" :
    match(/^tiktok(?:\.com)?$/) ? "TikTok" : match(/^youtube(?:\.com)?$/) ? "YouTube" :
    match(/^meta$/) ? "Meta" : match(/^wa\.me$|^(?:[a-z]+\.)?whatsapp(?:\.com)?$/) ? "WhatsApp" : undefined;
  if (url.searchParams.has("gclid") || /^(cpc|ppc|paid(?:[ _-](?:search|social))?|display|ads|cpm)$/.test(medium))
    return { channel: "paid", source: source ?? (url.searchParams.has("gclid") ? "Google" : "Otra campaña") };
  if (/^(email|newsletter|correo)$/.test(medium)) return { channel: "email", source: "Email" };
  if (/^(organic|seo)$/.test(medium) || ["Google", "Bing", "Yahoo", "DuckDuckGo"].includes(source ?? ""))
    return { channel: "organic", source: source ?? "Otra referencia" };
  if (/^(social|social-network|social_media)$/.test(medium) || ["Facebook", "Instagram", "LinkedIn", "TikTok", "YouTube", "Meta", "WhatsApp"].includes(source ?? ""))
    return { channel: "social", source: source ?? "Otra referencia" };
  if (url.searchParams.has("utm_source")) return { channel: "referral", source: source ?? "Otra campaña" };
  if (refHost && !["smartpro.cl", "localhost", "127.0.0.1"].includes(refHost)) return { channel: "referral", source: "Otra referencia" };
  return { channel: "direct", source: "Directo" };
}

export function parseSession(value: unknown): SessionContext | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Partial<SessionContext>;
  if (typeof v.id !== "string" || !UUID_PATTERN.test(v.id) || typeof v.visitorId !== "string" || !UUID_PATTERN.test(v.visitorId) ||
      !(typeof v.landingPath === "string" && (publicPath(v.landingPath) || missingPath(v.landingPath) === v.landingPath)) || !channels.includes(v.channel as Channel) || !sources.includes(v.source as string)) return null;
  const campaign = campaignCode(v.campaign), ad = campaignCode(v.ad);
  return { id: v.id.toLowerCase(), visitorId: v.visitorId.toLowerCase(), landingPath: v.landingPath, channel: v.channel as Channel, source: v.source as string,
    ...(campaign && { campaign }), ...(ad && { ad }),
    ...((v.device === "mobile" || v.device === "tablet" || v.device === "desktop") && { device: v.device }) };
}

export function parseBrowserEvent(value: unknown): BrowserEvent | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Partial<BrowserEvent>;
  if (typeof v.id !== "string" || !UUID_PATTERN.test(v.id) || !v.name || !EVENT_NAMES.includes(v.name) || typeof v.path !== "string") return null;
  if (v.name === "not_found") {
    const safe = missingPath(v.path);
    return safe ? { id: v.id, name: v.name, path: safe } : null;
  }
  if (!publicPath(v.path)) return null;
  if (v.name.startsWith("form_") && v.path !== "/") return null;
  const allowed = details[v.name];
  if (allowed) {
    if (typeof v.detail !== "string" || !allowed.includes(v.detail)) return null;
    return { id: v.id, name: v.name, path: v.path, detail: v.detail };
  }
  if (v.name === "visible_time") {
    if (typeof v.value !== "number" || !Number.isInteger(v.value) || v.value < 1 || v.value > 60) return null;
    return { id: v.id, name: v.name, path: v.path, value: v.value };
  }
  if (v.name === "web_vital") {
    if (!["LCP", "INP", "CLS"].includes(v.metric ?? "") || typeof v.value !== "number" || !Number.isFinite(v.value) || v.value < 0 || v.value > (v.metric === "CLS" ? 100 : 120_000)) return null;
    return { id: v.id, name: v.name, path: v.path, metric: v.metric, value: v.value };
  }
  return { id: v.id, name: v.name, path: v.path };
}

export function serializeContext(context: SessionContext) {
  return encodeURIComponent(JSON.stringify(context));
}

export function contextFromRequest(request: Request) {
  const value = request.headers.get(CONTEXT_HEADER);
  if (!value || value.length > 1400) return null;
  try { return parseSession(JSON.parse(decodeURIComponent(value))); } catch { return null; }
}
