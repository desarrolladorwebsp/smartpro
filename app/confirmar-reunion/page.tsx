"use client";

import { useState } from "react";

export default function ConfirmMeetingPage() {
  const [state, setState] = useState<"ready" | "sending" | "done" | "expired" | "error">("ready");
  async function confirm() {
    setState("sending");
    try {
      const response = await fetch("/api/zoom/confirmar", {
        method: "POST", headers: { "Content-Type": "text/plain" }, body: window.location.hash.slice(1),
      });
      setState(response.ok ? "done" : response.status === 409 ? "expired" : "error");
    } catch {
      setState("error");
    }
  }
  return (
    <main className="grid min-h-dvh place-items-center bg-violet-50 p-5">
      <section className="w-full max-w-md rounded-3xl bg-white p-8 text-center text-slate-900 shadow-lg">
        <p className="font-semibold text-violet-700">SmartPro · Reunión en línea</p>
        <h1 aria-live="polite" className="my-5 text-2xl font-bold">
          {state === "done" ? "Gracias, tu asistencia está confirmada." :
            state === "expired" ? "Este enlace ya se utilizó o dejó de estar vigente." : "¿Confirmas tu asistencia?"}
        </h1>
        {state === "done" ? <p>Usa el enlace de reunión de tu correo para ingresar a la reunión.</p> :
          state === "expired" ? <p>Si tienes dudas, contacta a tu ejecutivo.</p> :
          <>
            {state === "error" && <p role="alert">No pudimos verificar tu respuesta. Inténtalo otra vez.</p>}
            <button disabled={state === "sending"} onClick={confirm} className="mt-3 rounded-full bg-violet-700 px-6 py-3 font-semibold text-white">
              {state === "sending" ? "Confirmando…" : "Confirmar asistencia"}
            </button>
          </>}
      </section>
    </main>
  );
}
