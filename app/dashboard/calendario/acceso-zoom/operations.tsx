"use client";
import { useActionState } from "react";
import { run } from "./run";

export default function Operations() {
  const [result, action, pending] = useActionState(run, "");
  return <form action={action} className="space-y-4">
    <div className="flex flex-wrap gap-3">
      {["Revisar", "Probar y retirar cita de prueba", "Aplicar ingreso desde 5 minutos antes"].map(label =>
        <button className="rounded-lg bg-primary px-4 py-2 text-white disabled:opacity-50" name="mode" key={label}
          value={label} disabled={pending}>{label}</button>)}
    </div>
    <output className="block whitespace-pre-wrap rounded-xl bg-white p-5">{pending ? "Procesando…" : result}</output>
  </form>;
}
