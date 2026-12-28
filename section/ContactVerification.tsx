"use client";

import Script from "next/script";
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";

const sitekey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim();
type Widget = {
  render: (element: HTMLElement, options: Record<string, unknown>) => string;
  reset: (id: string) => void;
  remove: (id: string) => void;
};
declare global { interface Window { turnstile?: Widget } }
export type ContactCheck = { token: () => Promise<string>; reset: () => void };

export function ContactVerification({ ref, active }: { ref: Ref<ContactCheck>; active: boolean }) {
  const container = useRef<HTMLDivElement>(null);
  const widget = useRef<string | null>(null);
  const value = useRef<string | null>(null);
  const waiting = useRef<((token: string) => void) | null>(null);
  const interactive = useRef(false);
  const [ready, setReady] = useState(false);

  function finish(token: string) {
    value.current = token;
    interactive.current = false;
    waiting.current?.(token);
    waiting.current = null;
  }

  useEffect(() => {
    if (!ready || !sitekey || !container.current || !window.turnstile) return;
    const api = window.turnstile;
    value.current = null;
    try {
      widget.current = api.render(container.current, {
        sitekey, action: "contact", theme: "dark", size: "flexible", language: "es",
        appearance: "interaction-only", "response-field": false,
        callback: finish,
        "before-interactive-callback": () => { interactive.current = true; },
        "expired-callback": () => { value.current = null; },
        "timeout-callback": () => finish(""),
        "error-callback": () => { finish(""); return true; },
      });
    } catch { finish(""); }
    return () => {
      if (widget.current !== null) api.remove(widget.current);
      widget.current = null;
      finish("");
    };
  }, [ready]);

  useImperativeHandle(ref, () => ({
    async token() {
      if (!sitekey) return "";
      if (value.current !== null) return value.current;
      // Si el proveedor no carga, la consulta sigue disponible para revisión manual.
      return new Promise<string>((resolve) => {
        const fallback = window.setTimeout(() => {
          if (!interactive.current) finish("");
        }, 9000);
        const timeout = window.setTimeout(() => finish(""), 120000);
        waiting.current = (token) => {
          window.clearTimeout(fallback);
          window.clearTimeout(timeout);
          resolve(token);
        };
      });
    },
    reset() {
      if (widget.current === null) return;
      value.current = null;
      try { window.turnstile?.reset(widget.current); } catch { finish(""); }
    },
  }), []);

  if (!active || !sitekey) return null;
  return <>
    <Script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
      onReady={() => setReady(true)} onError={() => finish("")} />
    <div ref={container} className="max-w-full overflow-hidden empty:hidden" />
  </>;
}
