"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Script from "next/script";
import { track } from "@/lib/measurement/pixel";

const booking = "https://calendly.com/agencia-smartpro/online";
declare global {
  interface Window {
    Calendly?: { initInlineWidget(options: { url: string; parentElement: HTMLElement }): void };
  }
}

export default function BookingLink({ children, className }: { children: ReactNode; className: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const mount = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    let confirmed = false;
    function onMessage(event: MessageEvent) {
      const frame = mount.current?.querySelector("iframe");
      if (!confirmed && frame && event.source === frame.contentWindow && event.origin === "https://calendly.com"
        && event.data?.event === "calendly.event_scheduled") {
        confirmed = true;
        track("Schedule", { channel: "calendly" });
      }
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [open]);

  return (
    <>
      <a href={booking} target="_blank" rel="noopener noreferrer" className={className}
        onClick={event => {
          if (!track("ScheduleClick", { channel: "calendly" }) || !dialog.current?.showModal ||
            event.ctrlKey || event.metaKey || event.shiftKey) return;
          dialog.current.showModal();
          event.preventDefault();
          setOpen(true);
        }}>{children}</a>
      <dialog ref={dialog} aria-label="Agendar reunión con SmartPro" onClose={() => setOpen(false)}
        className="m-auto w-[min(96vw,1040px)] rounded-2xl bg-white p-0 text-slate-900 backdrop:bg-black/50">
        <div className="flex items-center justify-between gap-4 px-5 py-3">
          <a href={booking} target="_blank" rel="noopener noreferrer" className="text-sm underline">Abrir en Calendly</a>
          <button type="button" className="min-h-11 font-semibold" onClick={() => dialog.current?.close()}>Cerrar</button>
        </div>
        {open && <>
          <div ref={mount} className="h-[75dvh] w-full" />
          <Script src="https://assets.calendly.com/assets/external/widget.js" onReady={() => {
            if (mount.current && !mount.current.querySelector("iframe"))
              window.Calendly?.initInlineWidget({ url: booking, parentElement: mount.current });
          }} />
        </>}
      </dialog>
    </>
  );
}
