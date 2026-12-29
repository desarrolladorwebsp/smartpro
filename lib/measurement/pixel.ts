import { internalHeaders, startInternal, stopInternal, trackDetail, trackInternal } from "./internal/client";
import { analyticsMeasuring, startAnalytics, stopAnalytics, trackAnalytics, type EcommerceParams } from "./ga4";
import { measurementHost, safePage } from "./urls";
export { safePage } from "./urls";

const events = {
  PageView: "track", ViewContent: "track", Contact: "track", Lead: "track", Schedule: "track",
  AddToCart: "track", InitiateCheckout: "track", Purchase: "track",
  ScrollDepth: "trackCustom", SectionView: "trackCustom", LeadFormStart: "trackCustom",
  QuotePrepared: "trackCustom", PaymentStarted: "trackCustom", ScheduleClick: "trackCustom",
  ServiceOutbound: "trackCustom",
} as const;

type Params = {
  content_name?: string; content_category?: string; channel?: string; placement?: string;
  percent?: number; value?: number; currency?: "CLP"; num_items?: number;
};
type Pixel = ((...args: unknown[]) => void) & {
  queue: unknown[][]; callMethod?: (...args: unknown[]) => void; push?: Pixel;
  loaded: boolean; version: string; disablePushState: boolean;
};
declare global {
  interface Window { fbq?: Pixel; _fbq?: Pixel }
}

const pixelId = process.env.NEXT_PUBLIC_META_PIXEL_ID?.trim();
export const choiceKey = "smartpro:marketing:v1";
export const pendingKey = "smartpro:awaiting-payment";
let activePath = "";
let lastPath = "";
const seen = new Set<string>();

export function configured() {
  return !!pixelId && /^\d{8,20}$/.test(pixelId) && measurementHost();
}

export function choice() {
  try { return localStorage.getItem(choiceKey); } catch { return "no"; }
}

function metaMeasuring() {
  return typeof window !== "undefined" && !!activePath && activePath === location.pathname &&
    choice() === "yes" && safePage(new URL(location.href));
}

function trackMeta(name: keyof typeof events, params: Params = {}, eventID?: string, once?: string) {
  try {
    if (!metaMeasuring() || !window.fbq || (once && seen.has(once))) return false;
    const args = [events[name], name, { ...params, page_path: activePath }];
    window.fbq(...args, ...(eventID ? [{ eventID }] : []));
    if (once) seen.add(once);
    return true;
  } catch { return false; }
}

export function measuring() {
  return metaMeasuring() || analyticsMeasuring();
}

export function track(name: keyof typeof events, params: Params = {}, eventID?: string, once?: string, commerce?: EcommerceParams) {
  const meta = trackMeta(name, params, eventID, once);
  const analytics = trackAnalytics(name, params, eventID, once, commerce);
  // Los resultados comerciales se validan también en el servidor. La analítica interna
  // reutiliza las mismas interacciones sin cambiar el envío a Meta o Google.
  let internal = false;
  if (name === "LeadFormStart" && params.placement === "contacto") internal = trackInternal("form_start", "form:start");
  else if (name === "AddToCart") internal = trackInternal("cart_start", "cart:start");
  else if (name === "InitiateCheckout") internal = trackInternal("checkout_start", "checkout:start");
  else if (name === "Contact" && params.channel) internal = trackDetail("contact_click", params.channel);
  else if (name === "ViewContent") internal = trackInternal("view_content");
  else if (name === "SectionView" && params.content_name) internal = trackDetail("section_view", params.content_name, once);
  else if (name === "ScrollDepth") internal = trackDetail("scroll_depth", String(params.percent), once);
  else if (name === "QuotePrepared") internal = trackInternal("quote_prepared");
  else if (name === "ScheduleClick") internal = trackInternal("schedule_click");
  else if (name === "Schedule") internal = trackInternal("schedule_complete");
  else if (name === "ServiceOutbound") internal = trackInternal("service_outbound");
  else if (name === "PaymentStarted" && params.channel) internal = trackDetail("payment_started", params.channel);
  return meta || analytics || internal;
}

export function startMeasurement() {
  const meta = startPixel();
  const analytics = startAnalytics();
  const internal = startInternal();
  return meta || analytics || internal;
}

export function stopMeasurement(reset = false) {
  stopPixel(reset);
  stopAnalytics(reset);
  stopInternal(reset);
}

function install() {
  if (window.fbq) return;
  const fbq: Pixel = Object.assign(function enqueue(...args: unknown[]) {
    if (fbq.callMethod) fbq.callMethod(...args);
    else fbq.queue.push(args);
  }, { queue: [] as unknown[][], loaded: true, version: "2.0", disablePushState: true });
  fbq.push = fbq;
  window.fbq = window._fbq = fbq;
  fbq("set", "autoConfig", false, pixelId);
  fbq("init", pixelId);
  const script = document.createElement("script");
  script.src = "https://connect.facebook.net/en_US/fbevents.js";
  script.async = true;
  script.referrerPolicy = "no-referrer";
  document.head.append(script);
}

export function stopPixel(reset = false) {
  activePath = "";
  if (reset) lastPath = "";
  try { window.fbq?.("consent", "revoke"); } catch { /* Optional analytics */ }
}

export function startPixel() {
  if (!configured() || choice() !== "yes" || !safePage(new URL(location.href))) return false;
  try {
    if (document.referrer) {
      const ref = new URL(document.referrer);
      const policy = ref.pathname === "/politica-privacidad" && !ref.search;
      if (ref.origin === location.origin ? !safePage(ref) && !policy : !!ref.search) return false;
    }
    install();
    window.fbq?.("consent", "grant");
    activePath = location.pathname;
    if (lastPath !== activePath) {
      seen.clear();
      lastPath = activePath;
      trackMeta("PageView");
    }
    return true;
  } catch { return false; }
}

const endpoint = "/api/measurement/purchase";
export function measurementHeaders(): Record<string, string> {
  return { ...internalHeaders(), ...(measuring() ? { "x-sp-measurement": "yes" } : {}) };
}

export function paymentStarted(channel: "webpay" | "mercadopago") {
  if (!track("PaymentStarted", { channel }) || !measuring()) return;
  try { localStorage.setItem(pendingKey, String(Date.now() + 86400000)); } catch { /* continue to payment */ }
}

export function clearReceipt() {
  try {
    if (!localStorage.getItem(pendingKey) && !localStorage.getItem("smartpro:last-purchase")) return;
    localStorage.removeItem(pendingKey);
    void fetch(endpoint, { method: "POST", headers: { "x-sp-measurement": "yes", "x-sp-clear": "yes" } }).catch(() => {});
  } catch { /* Expires automatically */ }
}

export async function checkPurchase(signal: AbortSignal) {
  try {
    if (!measuring()) return false;
    const pending = localStorage.getItem(pendingKey);
    if (!pending) return false;
    if (!(Number(pending) > Date.now())) {
      localStorage.removeItem(pendingKey);
      return false;
    }
    const response = await fetch(endpoint, { method: "POST", headers: measurementHeaders(), signal });
    if (response.status === 204) return false;
    if (!response.ok) return true;
    const purchase = await response.json();
    if (signal.aborted || !measuring() || localStorage.getItem(pendingKey) !== pending) return false;
    if (!purchase || (!window.fbq?.callMethod && !analyticsMeasuring())) return true;
    const { eventID, value, currency } = purchase;
    if (!/^[a-f0-9]{64}$/.test(eventID) || currency !== "CLP" || !Number.isSafeInteger(value) || value <= 0) return false;
    if (localStorage.getItem("smartpro:last-purchase") !== eventID) {
      if (!track("Purchase", { value, currency }, eventID, eventID, purchase.analytics)) return true;
      localStorage.setItem("smartpro:last-purchase", eventID);
    }
    // Keep the HttpOnly receipt until expiry so reloading the return still shows the order number.
    localStorage.removeItem(pendingKey);
    return false;
  } catch { return !signal.aborted; }
}
