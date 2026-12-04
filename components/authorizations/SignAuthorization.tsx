"use client";

import { FileCheck2, Info } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import type { AuthorizationDocument } from "@/lib/authorizations/document";
import { AuthorizationDocumentView } from "./AuthorizationDocumentView";

type Invitation = { completed: boolean; email: string; document: AuthorizationDocument };
const buttonClass = "inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-5 text-sm font-semibold text-white disabled:opacity-50";

async function signingRequest(action: string, input: { token: string; code?: string; accepted?: boolean }, signal?: AbortSignal) {
  const response = await fetch("/api/autorizaciones/firma", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, ...input }), signal,
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error ?? "No se pudo completar la solicitud.");
  return body;
}

export function SignAuthorization() {
  const [invitation, setInvitation] = useState<Invitation | null>(null);
  const [token, setToken] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [code, setCode] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const codeFromLink = window.location.hash.slice(1);
    if (!codeFromLink) {
      void Promise.resolve().then(() => {
        if (!controller.signal.aborted) setError("Abre el enlace de firma que recibiste por correo.");
      });
    } else {
      void signingRequest("review", { token: codeFromLink }, controller.signal).then((data: Invitation) => {
        if (controller.signal.aborted) return;
        setToken(codeFromLink);
        setInvitation(data);
      }).catch((failure: Error) => {
        if (!controller.signal.aborted) setError(failure.message);
      });
    }
    return () => controller.abort();
  }, []);

  async function requestCode() {
    if (busy || !accepted) return;
    setBusy(true);
    setError("");
    try {
      await signingRequest("code", { token });
      setCode("");
      setCodeSent(true);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "No se pudo enviar el código.");
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !accepted || !invitation) return;
    setBusy(true);
    setError("");
    try {
      await signingRequest("sign", { token, code, accepted });
      setInvitation({ ...invitation, completed: true });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "No se pudo registrar la firma.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto min-h-dvh max-w-2xl px-4 py-8 sm:py-12">
      <h1 className="mb-5 text-sm font-semibold text-muted">Firma de autorización</h1>
      <div className="space-y-6 rounded-3xl border border-border bg-white p-5 shadow-sm sm:p-8">
        {!invitation && !error && <p role="status">Cargando el documento…</p>}
        {invitation?.completed && (
          <div className="space-y-2" role="status">
            <FileCheck2 className="text-primary" aria-hidden="true" />
            <h2 className="text-2xl font-bold">Firma registrada</h2>
            <p className="text-sm text-muted">Recibirás una copia cuando ambas partes hayan firmado.</p>
          </div>
        )}
        {invitation && !invitation.completed && (
          <>
            <AuthorizationDocumentView document={invitation.document} />
            <form onSubmit={submit} className="space-y-4 border-t border-border pt-5">
              <label className="flex items-start gap-3 text-sm leading-6">
                <input className="mt-1 size-4 shrink-0 accent-primary" type="checkbox" checked={accepted} onChange={(event) => setAccepted(event.target.checked)} />
                <span>Leí el documento y acepto firmar esta autorización.</span>
              </label>
              {!codeSent && <button type="button" disabled={busy || !accepted} className={buttonClass} onClick={() => void requestCode()}>
                {busy ? "Enviando…" : "Enviar código a mi correo"}
              </button>}
              {codeSent && (
                <div className="space-y-3">
                  <div role="status" className="flex items-start gap-3 rounded-xl border border-primary/20 bg-primary/5 px-4 py-3 text-sm">
                    <Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                    <div className="space-y-1">
                      <p className="font-medium">El código puede tardar unos minutos en llegar.</p>
                      <p className="text-muted">Lo enviamos a {invitation.email} y vence en 10 minutos.</p>
                    </div>
                  </div>
                  <label className="flex flex-col gap-1 text-sm font-medium">
                    Código de 6 dígitos
                    <input autoComplete="one-time-code" inputMode="numeric" maxLength={6} pattern="[0-9]{6}" required
                      value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
                      className="dashboard-field max-w-48 tracking-widest" />
                  </label>
                  <div className="flex flex-wrap items-center gap-3">
                    <button type="submit" disabled={busy || !accepted || code.length !== 6} className={buttonClass}>Firmar autorización</button>
                    <button type="button" disabled={busy || !accepted} className="min-h-11 px-2 text-sm font-semibold text-primary" onClick={() => void requestCode()}>Reenviar código</button>
                  </div>
                </div>
              )}
            </form>
          </>
        )}
        {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
      </div>
    </main>
  );
}
