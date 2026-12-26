"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useCart } from "@/components/cart/CartProvider";
import {
  checkPurchase, choice, choiceKey, clearReceipt, configured, safePage, startPixel, stopPixel, track,
} from "@/lib/measurement/pixel";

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

function select(value: "yes" | "no") {
  if (value === "no") {
    stopPixel(true);
    clearReceipt();
    for (const name of ["_fbp", "_fbc"]) {
      document.cookie = name + "=; Path=/; Max-Age=0";
      document.cookie = name + "=; Path=/; Domain=smartpro.cl; Max-Age=0";
    }
  }
  try {
    localStorage.setItem(choiceKey, value);
    if (value === "no") localStorage.removeItem("smartpro:last-purchase");
    window.dispatchEvent(new Event("sp:privacy"));
  } catch { stopPixel(true); }
}

export function Preferences() {
  const selected = useSyncExternalStore(subscribe, snapshot, () => "disabled");
  if (selected === "disabled") return null;
  return (
    <div className="mt-4 flex flex-wrap items-center gap-3">
      <span role="status">Medición con Meta {selected === "yes" ? "activada" : "desactivada"}</span>
      <button type="button" className="font-semibold text-primary underline"
        onClick={() => select(selected === "yes" ? "no" : "yes")}>
        {selected === "yes" ? "Retirar consentimiento" : "Permitir medición"}
      </button>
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
      track("SectionView", { content_name: target.id }, undefined, "section:" + target.id);
      sections?.unobserve(target);
    }
  }, { rootMargin: "-15% 0px -15% 0px" });
  document.querySelectorAll("section[id]").forEach(section => sections?.observe(section));

  let retries = 0;
  let timer: number;
  async function poll() {
    if (await checkPurchase(signal) && !signal.aborted && retries++ < 4)
      timer = window.setTimeout(poll, 2000 * retries);
  }
  void poll();
  return () => {
    window.clearTimeout(timer);
    controller.abort();
    sections?.disconnect();
    stopPixel();
  };
}

export default function MetaMeasurement() {
  const path = usePathname();
  const selected = useSyncExternalStore(subscribe, snapshot, () => "disabled");
  const { items, isHydrated, total } = useCart();
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (selected !== "yes" || !startPixel()) {
      stopPixel(true);
      return;
    }
    return observePage();
  }, [path, selected]);

  useEffect(() => {
    if (selected === "yes" && path === "/checkout" && isHydrated && items.length) {
      track("InitiateCheckout", {
        value: Math.round(total), currency: "CLP", num_items: items.reduce((n, i) => n + i.quantity, 0),
      }, undefined, "checkout");
    }
  }, [selected, path, isHydrated, items, total]);

  if (selected !== null || dismissed || typeof window === "undefined" || !safePage(new URL(location.href))) return null;
  return (
    <aside aria-label="Preferencias de medición"
      className="fixed inset-x-3 bottom-3 z-[120] mx-auto flex max-w-3xl flex-wrap items-center gap-4 rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-900 shadow-xl">
      <p className="min-w-48 flex-1 leading-5">
        ¿Nos permites usar cookies de Meta para medir visitas, consultas y compras y mejorar nuestras campañas?{" "}
        <a href="/politica-privacidad#medicion" className="font-semibold underline">Privacidad y ajustes</a>
      </p>
      <div className="flex gap-2">
        <button className="min-h-11 rounded-full border px-4 font-semibold" type="button"
          onClick={() => { select("no"); setDismissed(true); }}>Rechazar</button>
        <button className="min-h-11 rounded-full bg-violet-700 px-4 font-semibold text-white" type="button"
          onClick={() => { select("yes"); setDismissed(true); }}>Aceptar</button>
      </div>
    </aside>
  );
}
