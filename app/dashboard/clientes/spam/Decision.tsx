"use client";
import { useFormStatus } from "react-dom";

export function Decision({ spam }: { spam: boolean }) {
  const { pending } = useFormStatus();
  return <div className="flex flex-wrap justify-end gap-2 text-sm font-semibold">
    {!spam && <button name="decision" value="spam" disabled={pending}
      className="min-h-11 rounded-xl border border-border px-4 disabled:opacity-50">Marcar como spam</button>}
    <button name="decision" value="release" disabled={pending}
      onClick={e => { if (!window.confirm("¿Enviar esta consulta al CRM para su atención?")) e.preventDefault(); }}
      className="min-h-11 rounded-xl bg-primary px-4 text-white disabled:opacity-50">
      {pending ? "Guardando…" : "Recuperar en CRM"}
    </button>
  </div>;
}
