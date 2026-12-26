"use client";

import { ChevronDown, Paperclip, Upload } from "lucide-react";
import { useEffect, useId, useState, type ReactNode } from "react";
import { ResultCount } from "./TrackingUI";

const action = "inline-flex min-h-10 cursor-pointer items-center gap-1 rounded-lg px-2 text-sm font-semibold text-primary hover:bg-violet-50";

export function GeneralSection({ title, count, upload, children }: {
  title: "Archivos";
  count?: number;
  upload?: () => void;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  useEffect(() => {
    if (title !== "Archivos") return;
    function reveal() {
      if (window.location.hash === "#archivos") setOpen(true);
    }
    reveal();
    window.addEventListener("hashchange", reveal);
    return () => window.removeEventListener("hashchange", reveal);
  }, [title]);
  return <section id={title === "Archivos" ? "archivos" : undefined} className="px-4">
    <div className="grid grid-cols-[1fr_auto_auto] items-center gap-x-2 py-2">
      <h2 className="contents">
        <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}
          className="col-span-2 row-start-1 flex min-h-11 cursor-pointer items-center gap-2 text-left text-base font-bold hover:text-primary sm:col-span-1">
          <Paperclip size={19} className="text-primary" />{title}
          {count !== undefined && <ResultCount count={count} />}
        </button>
      </h2>
      {upload && <button type="button" className={action + " col-span-3 justify-self-start sm:col-span-1"} onClick={() => { setOpen(true); upload(); }}>
        <Upload size={16} />Subir archivo
      </button>}
      <button type="button" aria-label={open ? "Contraer " + title : "Expandir " + title} aria-expanded={open} aria-controls={id}
        className="col-start-3 row-start-1 grid size-9 cursor-pointer place-items-center rounded-lg hover:bg-violet-50" onClick={() => setOpen(!open)}>
        <ChevronDown size={18} className={open ? "rotate-180" : ""} />
      </button>
    </div>
    <div hidden={!open} id={id} className="border-t border-border py-3 text-sm">
      {children}
    </div>
  </section>;
}
