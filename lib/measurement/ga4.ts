import type { CartItemDraft } from "../orders/service";
import { analyticsLocation, analyticsReferrer, measurementHost, safePage } from "./urls";

export const analyticsChoiceKey = "smartpro:analytics:v1";
const id = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID?.trim();
const names = {
  PageView: "page_view", ViewContent: "view_content", Contact: "contact", Lead: "generate_lead",
  Schedule: "schedule", AddToCart: "add_to_cart", InitiateCheckout: "begin_checkout", Purchase: "purchase",
  ScrollDepth: "scroll_depth", SectionView: "section_view", LeadFormStart: "lead_form_start",
  QuotePrepared: "quote_prepared", PaymentStarted: "payment_started", ScheduleClick: "schedule_click",
  ServiceOutbound: "service_outbound",
} as const;

type Gtag = (...args: unknown[]) => void;
declare global {
  interface Window { dataLayer?: unknown[]; gtag?: Gtag }
}

export function ecommerce(items: CartItemDraft[]) {
  return items.map(({ id, name, category, unitPrice, quantity }) => ({
    item_id: id, item_name: name, item_category: category, price: unitPrice, quantity,
  }));
}

export type EcommerceParams = { value: number; currency: "CLP"; items: ReturnType<typeof ecommerce>; tax?: number };
let activePath = "";
let lastPath = "";
let previousPage = "";
let currentReferrer = "";
let installed = false;
const seen = new Set<string>();

export function analyticsConfigured() {
  return !!id && /^G-[A-Z0-9]{5,20}$/.test(id) && measurementHost();
}

export function analyticsChoice() {
  try { return localStorage.getItem(analyticsChoiceKey); } catch { return "no"; }
}

export function analyticsMeasuring() {
  return typeof window !== "undefined" && !!activePath && activePath === location.pathname &&
    analyticsChoice() === "yes" && safePage(new URL(location.href));
}

function disable(value: boolean) {
  if (id) Object.assign(window, { ["ga-disable-" + id]: value });
}

function pageFields() {
  return {
    page_location: analyticsLocation(new URL(location.href)),
    page_referrer: currentReferrer,
    page_title: location.pathname === "/" ? "SmartPro" : location.pathname,
  };
}

function install() {
  if (installed) return;
  window.dataLayer = window.dataLayer || [];
  window.gtag = function gtag() {
    // The Google tag consumes command arguments from dataLayer.
    // eslint-disable-next-line prefer-rest-params
    window.dataLayer?.push(arguments);
  };
  window.gtag("consent", "default", {
    analytics_storage: "denied", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied",
  });
  window.gtag("consent", "update", { analytics_storage: "granted" });
  window.gtag("js", new Date());
  window.gtag("config", id, {
    send_page_view: false, allow_google_signals: false, allow_ad_personalization_signals: false, ...pageFields(),
  });
  const script = document.createElement("script");
  script.src = "https://www.googletagmanager.com/gtag/js?id=" + id;
  script.async = true;
  script.referrerPolicy = "no-referrer";
  document.head.append(script);
  installed = true;
}

export function stopAnalytics(reset = false) {
  activePath = "";
  if (reset) { lastPath = ""; previousPage = ""; currentReferrer = ""; seen.clear(); }
  try {
    disable(true);
    if (reset && installed) window.gtag?.("consent", "update", { analytics_storage: "denied" });
  } catch { /* Optional analytics */ }
}

export function startAnalytics() {
  if (!analyticsConfigured() || analyticsChoice() !== "yes" || !safePage(new URL(location.href))) return false;
  try {
    if (lastPath !== location.pathname) currentReferrer = previousPage || analyticsReferrer(document.referrer, location.origin);
    disable(false);
    install();
    window.gtag?.("consent", "update", { analytics_storage: "granted" });
    activePath = location.pathname;
    window.gtag?.("set", pageFields());
    if (lastPath !== activePath) {
      seen.clear();
      lastPath = activePath;
      trackAnalytics("PageView");
      previousPage = location.origin + activePath;
    }
    return true;
  } catch { return false; }
}

export function trackAnalytics(name: keyof typeof names, params: Record<string, unknown> = {}, eventID?: string, once?: string, commerce?: EcommerceParams) {
  try {
    if (!analyticsMeasuring() || !window.gtag || (once && seen.has(once))) return false;
    const transaction = name === "Purchase" ? { transaction_id: eventID } : {};
    window.gtag("event", names[name], { ...params, ...commerce, ...transaction, ...pageFields(), send_to: id });
    if (once) seen.add(once);
    return true;
  } catch { return false; }
}

export function clearAnalyticsCookies() {
  for (const entry of document.cookie.split(";")) {
    const name = entry.split("=")[0].trim();
    if (!/^_ga(?:_[a-z0-9]+)?$/i.test(name)) continue;
    document.cookie = name + "=; Path=/; Max-Age=0";
    document.cookie = name + "=; Path=/; Domain=smartpro.cl; Max-Age=0";
  }
}
