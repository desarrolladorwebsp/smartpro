"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useCart } from "@/components/cart/CartProvider";
import {
  checkPurchase, choice, choiceKey, clearReceipt, configured, safePage, startMeasurement, stopMeasurement, stopPixel, track,
} from "@/lib/measurement/pixel";
import { analyticsChoice, analyticsChoiceKey, analyticsConfigured, clearAnalyticsCookies, ecommerce, stopAnalytics } from "@/lib/measurement/ga4";
import { internalChoice, internalConfigured, stopInternal, trackInternal } from "@/lib/measurement/internal/client";
import { INTERNAL_CONSENT_KEY } from "@/lib/measurement/internal/contract";

function subscribe(refresh: () => void) {
  window.addEventListener("storage", refresh);
  window.addEventListener("sp:privacy", refresh);
  return () => {
    window.removeEventListener("storage", refresh);
    window.removeEventListener("sp:privacy", refresh);
  };
}

function snapshot() {
  return configured() ? choice() : "disabled";
}

function analyticsSnapshot() {
  return analyticsConfigured() ? analyticsChoice() : "disabled";
}

function internalSnapshot() {
  return internalConfigured() ? internalChoice() : "disabled";
}

function select(provider: "meta" | "analytics" | "internal", value: "yes" | "no") {
  try {
    const key = provider === "meta" ? choiceKey : provider === "analytics" ? analyticsChoiceKey : INTERNAL_CONSENT_KEY;
    localStorage.setItem(key, value);
    if (value === "no") {
      if (provider === "meta") {
        stopPixel(true);
        for (const name of ["_fbp", "_fbc"]) {
          document.cookie = name + "=; Path=/; Max-Age=0";
          document.cookie = name + "=; Path=/; Domain=smartpro.cl; Max-Age=0";
        }
      } else if (provider === "analytics") {
        stopAnalytics(true);
        clearAnalyticsCookies();
      } else {
        stopInternal(true);
      }
      if (snapshot() !== "yes" && analyticsSnapshot() !== "yes") {
        clearReceipt();
        localStorage.removeItem("smartpro:last-purchase");
      }
    }
    window.dispatchEvent(new Event("sp:privacy"));
  } catch { stopMeasurement(true); }
}

export function Preferences() {
  const meta = useSyncExternalStore(subscribe, snapshot, () => "disabled");
  const analytics = useSyncExternalStore(subscribe, analyticsSnapshot, () => "disabled");
  const internal = useSyncExternalStore(subscribe, internalSnapshot, () => "disabled");
  return (
    <div className="mt-4 space-y-3">
      {([ ["meta", "Meta", meta], ["analytics", "Google Analytics", analytics], ["internal", "Analítica de SmartPro", internal] ] as const)
        .filter(([, , value]) => value !== "disabled").map(([provider, label, value]) => (
          <div key={provider} className="flex flex-wrap items-center gap-3">
            <span role="status">Medición con {label} {value === "yes" ? "activada" : "desactivada"}</span>
            <button type="button" className="font-semibold text-primary underline"
              onClick={() => select(provider, value === "yes" ? "no" : "yes")}>
              {value === "yes" ? "Retirar consentimiento" : "Permitir medición"}
            </button>
          </div>
        ))}
    </div>
  );
}

function contact(event: MouseEvent) {
  const link = event.target instanceof Element ? event.target.closest("a") : null;
  if (!link) return;
  const channel = link.protocol === "mailto:" ? "email" :
    ["wa.me", "api.whatsapp.com", "web.whatsapp.com"].includes(link.hostname) ? "whatsapp" : null;
  if (!channel) return;
  const placement = location.pathname.startsWith("/checkout") ? "ayuda_pago" :
    location.pathname === "/tarifario" ? "tarifario" : link.closest("#contacto") ? "contacto" :
    link.closest("footer") ? "pie" : "flotante";
  track("Contact", { channel, placement });
}

function observePage() {
  const controller = new AbortController();
  const { signal } = controller;
  document.addEventListener("click", contact, { capture: true, signal });
  window.addEventListener("scroll", () => {
    const distance = document.documentElement.scrollHeight - innerHeight;
    if (distance <= 0) return;
    for (const percent of [25, 50, 75, 90]) {
      if (scrollY * 100 >= distance * percent) track("ScrollDepth", { percent }, undefined, "scroll:" + percent);
    }
  }, { passive: true, signal });
  const sections = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue;
      if (target.hasAttribute("data-measure-contact")) trackInternal("form_view", "form:view");
      else track("SectionView", { content_name: target.id }, undefined, "section:" + target.id);
      sections?.unobserve(target);
    }
  }, { rootMargin: "-15% 0px -15% 0px" });
  const selector = "section[id], form[data-measure-contact]";
  document.querySelectorAll(selector).forEach(section => sections?.observe(section));
  // Secciones que se montan después de la hidratación o al desplazarse.
  const additions = sections && new MutationObserver(records => {
    for (const record of records) for (const node of record.addedNodes) {
      if (!(node instanceof Element)) continue;
      if (node.matches(selector)) sections.observe(node);
      node.querySelectorAll(selector).forEach(section => sections.observe(section));
    }
  });
  additions?.observe(document.body, { childList: true, subtree: true });
  let visibleSince = document.hidden ? null : performance.now();
  let lastActivity = performance.now();
  function markActivity() {
    const now = performance.now();
    if (now - lastActivity > 60_000) {
      flushTime();
      visibleSince = document.hidden ? null : now;
    }
    lastActivity = now;
  }
  for (const type of ["pointerdown", "keydown", "scroll"]) window.addEventListener(type, markActivity, { signal, passive: true });
  function flushTime() {
    const now = performance.now();
    if (visibleSince !== null) {
      const seconds = Math.min(60, Math.floor((Math.min(now, lastActivity + 60_000) - visibleSince) / 1000));
      if (seconds > 0) trackInternal("visible_time", undefined, undefined, seconds);
    }
    visibleSince = document.hidden ? null : now;
  }
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) markActivity();
    flushTime();
  }, { signal });
  window.addEventListener("pagehide", flushTime, { signal });
  const timeTimer = window.setInterval(flushTime, 30_000);
  const engagementTimer = window.setTimeout(() => {
    if (document.visibilityState === "visible") trackInternal("engaged", "engaged");
  }, 10000);

  let retries = 0;
  let timer: number;
  async function poll() {
    if (await checkPurchase(signal) && !signal.aborted && retries++ < 4)
      timer = window.setTimeout(poll, 2000 * retries);
  }
  void poll();
  return () => {
    window.clearTimeout(timer);
    window.clearTimeout(engagementTimer);
    window.clearInterval(timeTimer);
    flushTime();
    controller.abort();
    sections?.disconnect();
    additions?.disconnect();
    stopMeasurement();
  };
}

export default function MetaMeasurement() {
  const path = usePathname();
  const selected = useSyncExternalStore(subscribe, snapshot, () => "disabled");
  const analytics = useSyncExternalStore(subscribe, analyticsSnapshot, () => "disabled");
  const internal = useSyncExternalStore(subscribe, internalSnapshot, () => "disabled");
  const { items, isHydrated, total, subtotal } = useCart();
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (!startMeasurement()) {
      stopMeasurement(true);
      return;
    }
    return observePage();
  }, [path, selected, analytics, internal]);

  useEffect(() => {
    if ((selected === "yes" || analytics === "yes" || internal === "yes") && path === "/checkout" && isHydrated && items.length) {
      track("InitiateCheckout", {
        value: Math.round(total), currency: "CLP", num_items: items.reduce((n, i) => n + i.quantity, 0),
      }, undefined, "checkout", { currency: "CLP", value: subtotal, items: ecommerce(items) });
    }
  }, [selected, analytics, internal, path, isHydrated, items, total, subtotal]);

  const askMeta = selected === null || selected === "no";
  const askAnalytics = analytics === null || analytics === "no";
  const askInternal = internal === null || internal === "no";
  if ((!askMeta && !askAnalytics && !askInternal) || dismissed || typeof window === "undefined" || !safePage(new URL(location.href))) return null;
  const providers = [askMeta && "Meta", askAnalytics && "Google Analytics", askInternal && "analítica de SmartPro"].filter(Boolean) as string[];
  const label = new Intl.ListFormat("es", { style: "long", type: "conjunction" }).format(providers);
  function selectPending(value: "yes" | "no") {
    if (askMeta) select("meta", value);
    if (askAnalytics) select("analytics", value);
    if (askInternal) select("internal", value);
    setDismissed(true);
  }
  return (
    <aside aria-label="Preferencias de medición"
      className="fixed inset-x-3 bottom-3 z-[120] mx-auto flex max-w-3xl flex-wrap items-center gap-4 rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-900 shadow-xl">
      <p className="min-w-48 flex-1 leading-5">
        ¿Nos permites usar cookies de {label} para medir visitas, consultas y compras y mejorar nuestras campañas?{" "}
        <a href="/politica-privacidad#medicion" className="font-semibold underline">Privacidad y ajustes</a>
      </p>
      <div className="flex gap-2">
        <button className="min-h-11 rounded-full border px-4 font-semibold" type="button"
          onClick={() => selectPending("no")}>Rechazar</button>
        <button className="min-h-11 rounded-full bg-violet-700 px-4 font-semibold text-white" type="button"
          onClick={() => selectPending("yes")}>Aceptar</button>
      </div>
    </aside>
  );
}
