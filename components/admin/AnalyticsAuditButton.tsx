"use client";

import { useFormStatus } from "react-dom";
import { LoaderCircle } from "lucide-react";

export function AnalyticsAuditButton() {
  const { pending } = useFormStatus();
  return <button className="inline-flex min-h-10 items-center gap-2 rounded-full bg-primary px-4 text-sm font-semibold text-white disabled:opacity-60" type="submit" disabled={pending}>
    {pending && <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />} {pending ? "Revisando sitio…" : "Ejecutar diagnóstico"}
  </button>;
}
