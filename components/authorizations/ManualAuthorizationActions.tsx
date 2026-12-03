"use client";

import { Download, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useRef, useState, type FormEvent } from "react";

import { CLIENT_ATTACHMENT_MAX_BYTES } from "@/lib/clients/attachments";

function authorizationEndpoint(id: string) {
  return `/api/autorizaciones/${encodeURIComponent(id)}`;
}

function printableUrl(id: string) {
  return `${authorizationEndpoint(id)}/pdf?mode=manual`;
}

export async function downloadPrintableAuthorization(id: string) {
  const response = await fetch(printableUrl(id));
  if (!response.ok || !response.headers.get("content-type")?.includes("application/pdf")) {
    throw new Error("No se pudo descargar el PDF para firmar. Intenta descargarlo nuevamente.");
  }
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = response.headers.get("content-disposition")?.match(/filename="([^"]+)"/i)?.[1]
    ?? "autorizacion-para-firma.pdf";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const downloadClass = "inline-flex min-h-10 items-center justify-center gap-2 rounded-full border border-border bg-white px-4 text-sm font-semibold text-primary hover:bg-primary/5";

export function ManualAuthorizationActions({ id, awaitingEmailSignature = false }: {
  id: string;
  awaitingEmailSignature?: boolean;
}) {
  const router = useRouter();
  const fileInputId = useId();
  const uploading = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (uploading.current || saved) return;
    const form = new FormData(event.currentTarget);
    const file = form.get("file");
    setError("");
    if (!(file instanceof File) || !file.size) {
      setError("Selecciona el PDF firmado.");
      return;
    }
    if (file.type !== "application/pdf" && (file.type || !file.name.toLowerCase().endsWith(".pdf"))) {
      setError("El documento debe estar en formato PDF.");
      return;
    }
    if (file.size > CLIENT_ATTACHMENT_MAX_BYTES) {
      setError("El PDF no puede superar los 4 MB.");
      return;
    }

    uploading.current = true;
    setBusy(true);
    try {
      const response = await fetch(`${authorizationEndpoint(id)}/manual`, { method: "POST", body: form });
      const result = await response.json().catch(() => null) as { ok?: boolean; error?: string } | null;
      if (!response.ok || !result?.ok) throw new Error(result?.error ?? "No se pudo guardar el PDF firmado.");
      setSaved(true);
      router.refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "No se pudo guardar el PDF firmado.");
    } finally {
      uploading.current = false;
      setBusy(false);
    }
  }

  if (saved) {
    return <div className="flex flex-wrap items-center gap-3">
      <p role="status" className="text-sm font-semibold text-emerald-700">PDF firmado guardado en la ficha del cliente.</p>
      <a href={`${authorizationEndpoint(id)}/pdf`} download className={downloadClass}>
        <Download size={16} aria-hidden="true" /> Descargar PDF firmado
      </a>
    </div>;
  }

  return <div className="space-y-3 rounded-xl border border-border bg-slate-50 p-3 sm:p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="space-y-1">
        <p className="text-sm font-semibold">Firma en papel</p>
        <p className="text-sm text-muted">Imprime el PDF y pide al cliente que lo firme. Luego adjunta una copia escaneada.</p>
      </div>
      <a href={printableUrl(id)} download className={downloadClass}>
        <Download size={16} aria-hidden="true" /> Descargar PDF para firmar
      </a>
    </div>
    <form onSubmit={upload} className="space-y-2" aria-busy={busy}>
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1 basis-56">
          <label htmlFor={fileInputId} className="mb-1 block text-sm font-semibold">PDF firmado</label>
          <input id={fileInputId} name="file" type="file" accept=".pdf,application/pdf" required disabled={busy}
            aria-describedby={`${fileInputId}-hint`} onChange={() => setError("")}
            className="dashboard-field bg-white file:mr-2 file:rounded-lg file:border-0 file:bg-primary/10 file:px-2 file:py-1 file:text-sm file:font-semibold file:text-primary disabled:opacity-50" />
        </div>
        <button type="submit" disabled={busy}
          className="inline-flex min-h-10 items-center justify-center gap-2 rounded-full bg-primary px-4 text-sm font-semibold text-white disabled:opacity-50">
          <Upload size={16} aria-hidden="true" /> {busy ? "Subiendo…" : "Subir PDF firmado"}
        </button>
      </div>
      <p id={`${fileInputId}-hint`} className="text-xs text-muted">
        Tamaño máximo de 4 MB.{awaitingEmailSignature && " Al guardar el PDF firmado, se cerrará la solicitud por correo."}
      </p>
      {error && <p role="alert" className="text-sm font-medium text-rose-700">{error}</p>}
    </form>
  </div>;
}
