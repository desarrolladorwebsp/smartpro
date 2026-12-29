import { CONTEXT_HEADER, INTERNAL_CONSENT_KEY, SESSION_IDLE_MS, UUID_PATTERN, campaignCode, missingPath, parseSession, serializeContext, trafficSource, type BrowserEvent, type BrowserEventName, type SessionContext } from "./contract";
import { measurementHost, safePage } from "../urls";

const visitorKey = "smartpro:internal-visitor:v1";
const sessionKey = "smartpro:internal-session:v1";
const endpoint = "/api/measurement/internal";
let activePath = "";
let lastPage = "";
let lastSession = "";
const seen = new Set<string>();

export function internalChoice() {
  try { return localStorage.getItem(INTERNAL_CONSENT_KEY); } catch { return "no"; }
}

export function internalConfigured() { return measurementHost(); }

export function internalMeasuring() {
  return internalConfigured() && internalChoice() === "yes";
}

function context(path: string): SessionContext | null {
  if (!internalMeasuring()) return null;
  try {
    let visitorId = localStorage.getItem(visitorKey);
    if (!visitorId || !UUID_PATTERN.test(visitorId)) {
      visitorId = crypto.randomUUID();
      localStorage.setItem(visitorKey, visitorId);
    }
    let previous: { session?: unknown; lastSeenAt?: number } | null = null;
    try { previous = JSON.parse(localStorage.getItem(sessionKey) || "null"); } catch { /* Start a new session if storage is damaged. */ }
    const existing = parseSession(previous?.session);
    const now = Date.now();
    let session: SessionContext;
    if (existing && existing.visitorId === visitorId && typeof previous?.lastSeenAt === "number" && now >= previous.lastSeenAt && now - previous.lastSeenAt < SESSION_IDLE_MS) {
      session = existing;
    } else {
      const url = new URL(location.href);
      session = { id: crypto.randomUUID(), visitorId, landingPath: path, ...trafficSource(url, document.referrer),
        campaign: campaignCode(url.searchParams.get("utm_campaign")), ad: campaignCode(url.searchParams.get("utm_content")),
        device: window.innerWidth < 768 ? "mobile" : window.innerWidth < 1024 ? "tablet" : "desktop" };
    }
    localStorage.setItem(sessionKey, JSON.stringify({ session, lastSeenAt: now }));
    if (lastSession !== session.id) { lastSession = session.id; lastPage = ""; seen.clear(); }
    return session;
  } catch { return null; }
}

function send(session: SessionContext, event: BrowserEvent) {
  try {
    void fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ session, event }),
      credentials: "omit", referrerPolicy: "no-referrer", keepalive: true }).catch(() => {});
    return true;
  } catch { return false; }
}

function trackPage(session: SessionContext, path: string) {
  if (lastPage === path) return;
  seen.clear();
  lastPage = path;
  send(session, { id: crypto.randomUUID(), name: "page_view", path });
}

export function startInternal() {
  if (!internalMeasuring() || !safePage(new URL(location.href))) return false;
  const session = context(location.pathname);
  if (!session) return false;
  activePath = location.pathname;
  trackPage(session, activePath);
  return true;
}

export function stopInternal(reset = false) {
  activePath = "";
  if (!reset) return;
  lastPage = "";
  lastSession = "";
  seen.clear();
  if (internalChoice() !== "yes") {
    try { localStorage.removeItem(visitorKey); localStorage.removeItem(sessionKey); } catch { /* Storage unavailable */ }
  }
}

export function trackInternal(name: BrowserEventName, once?: string, metric?: BrowserEvent["metric"], value?: number, detail?: string) {
  if (!internalMeasuring() || !activePath || location.pathname !== activePath || !safePage(new URL(location.href))) return false;
  const session = context(activePath);
  if (!session) return false;
  trackPage(session, activePath);
  if (once && seen.has(once)) return false;
  if (!send(session, { id: crypto.randomUUID(), name, path: activePath, metric, value, detail })) return false;
  if (once) seen.add(once);
  return true;
}

export function trackDetail(name: BrowserEventName, detail: string, once?: string) {
  return trackInternal(name, once, undefined, undefined, detail);
}

export function trackInternalNotFound() {
  if (!internalMeasuring()) return;
  const path = missingPath(location.pathname);
  if (!path) return;
  const session = context(path);
  if (!session || seen.has("404:" + path)) return;
  seen.add("404:" + path);
  send(session, { id: crypto.randomUUID(), name: "not_found", path });
}

export function internalHeaders(): Record<string, string> {
  if (!internalMeasuring() || !safePage(new URL(location.href))) return {};
  const session = context(location.pathname);
  return session ? { [CONTEXT_HEADER]: serializeContext(session) } : {};
}
