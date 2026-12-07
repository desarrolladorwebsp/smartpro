"use client";

import { CheckCircle2, Download, ExternalLink } from "lucide-react";
import { useEffect, useState } from "react";
import type { PublicProjectDelivery } from "@/lib/project-deliveries/types";

const receiptDate = new Intl.DateTimeFormat("es-CL", {
  dateStyle: "long", timeStyle: "short", timeZone: "America/Santiago",
});

type ReceiptPage =
  | { status: "loading" }
  | { status: "unavailable"; error: string }
  | { status: "ready"; token: string; delivery: PublicProjectDelivery };

function deliveryRequest(action: "review" | "confirm" | "download", token: string, options: {
  signal?: AbortSignal;
  attachmentId?: string;
} = {}) {
  return fetch("/api/entregas/recepcion", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
    body: JSON.stringify({ action, token, attachmentId: options.attachmentId }),
    signal: options.signal,
  });
}

async function responseError(response: Response, fallback: string) {
  const payload = await response.json().catch(() => null);
  return typeof payload?.error === "string" ? payload.error : fallback;
}

export function ProjectDeliveryReceipt() {
  const [page, setPage] = useState<ReceiptPage>({ status: "loading" });
  const [action, setAction] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const token = new URLSearchParams(window.location.hash.slice(1)).get("token");

    async function load() {
      if (!token) throw new Error("Abre el enlace de la entrega desde el correo de la agencia.");
      const response = await deliveryRequest("review", token, { signal: controller.signal });
      if (!response.ok) throw new Error(await responseError(response, "No se pudo cargar la entrega."));
      const { delivery } = await response.json() as { delivery: PublicProjectDelivery };
      return { status: "ready", token, delivery } as const;
    }

    void load().then((result) => {
      if (!controller.signal.aborted) setPage(result);
    }).catch((cause) => {
      if (!controller.signal.aborted) setPage({
        status: "unavailable",
        error: cause instanceof Error ? cause.message : "No se pudo cargar la entrega.",
      });
    });
    return () => controller.abort();
  }, []);

  async function confirm(token: string) {
    setAction("confirm");
    setError("");
    try {
      const response = await deliveryRequest("confirm", token);
      if (!response.ok) throw new Error(await responseError(response, "No se pudo confirmar la recepción."));
      const { receivedAt } = await response.json() as { receivedAt: string };
      setPage((current) => current.status === "ready"
        ? { ...current, delivery: { ...current.delivery, receivedAt } }
        : current);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo confirmar la recepción.");
    } finally {
      setAction(null);
    }
  }

  async function download(token: string, file: PublicProjectDelivery["files"][number]) {
    setAction(file.id);
    setError("");
    try {
      const response = await deliveryRequest("download", token, { attachmentId: file.id });
      if (!response.ok) throw new Error(await responseError(response, "No se pudo descargar el documento."));
      const objectUrl = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = file.name;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1_000);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo descargar el documento.");
    } finally {
      setAction(null);
    }
  }

  return (
    <main id="inicio" className="mx-auto my-5 w-full max-w-2xl px-4 sm:my-12 sm:px-6">
      <article className="overflow-hidden rounded-3xl border border-border bg-white shadow-sm">
        <header className="bg-navy px-6 py-6 text-white sm:px-8">
          {page.status === "ready" && <p className="mb-2 text-sm text-white/80">{page.delivery.agencyName}</p>}
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Recepción de servicios</h1>
        </header>
        <div className="space-y-6 px-6 py-6 sm:px-8">
          {page.status === "loading" && <p role="status" className="text-sm text-muted">Cargando entrega…</p>}
          {page.status === "unavailable" && <p role="alert" className="text-foreground">{page.error}</p>}
          {page.status === "ready" && (
            <>
              <div className="space-y-1">
                <p className="text-sm text-muted">Venta {page.delivery.saleNumber}</p>
                <p>Hola, {page.delivery.recipientName}.</p>
              </div>

              <section aria-labelledby="servicios-entregados" className="space-y-3">
                <h2 id="servicios-entregados" className="text-lg font-semibold">Servicios entregados</h2>
                <ul className="divide-y divide-border rounded-2xl border border-border px-4">
                  {page.delivery.items.map((item) => (
                    <li key={item.id} className="break-words py-3 text-sm font-medium">
                      {item.name}{item.quantity > 1 && <span className="ml-2 text-muted">× {item.quantity}</span>}
                    </li>
                  ))}
                </ul>
                {page.delivery.notes && <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{page.delivery.notes}</p>}
              </section>

              {(page.delivery.resources.length > 0 || page.delivery.files.length > 0) && (
                <section aria-labelledby="recursos-entrega" className="space-y-2">
                  <h2 id="recursos-entrega" className="text-lg font-semibold">Enlaces y documentos</h2>
                  <ul className="space-y-1.5">
                    {page.delivery.resources.map((resource, index) => (
                      <li key={index}>
                        <a href={resource.url} target="_blank" rel="noreferrer"
                          className="inline-flex min-h-10 items-center gap-2 rounded-lg text-sm font-semibold text-primary hover:underline">
                          <ExternalLink size={15} className="shrink-0" aria-hidden="true" />
                          <span className="break-all">{resource.label}</span>
                        </a>
                      </li>
                    ))}
                    {page.delivery.files.map((file) => (
                      <li key={file.id}>
                        <button type="button" disabled={action !== null} onClick={() => void download(page.token, file)}
                          className="inline-flex min-h-10 items-center gap-2 rounded-lg text-left text-sm font-semibold text-primary hover:underline disabled:opacity-60">
                          <Download size={15} className="shrink-0" aria-hidden="true" />
                          <span className="break-all">{action === file.id ? "Descargando…" : file.name}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {page.delivery.afterSales && (
                <section aria-labelledby="postventa-entrega" className="space-y-2 rounded-2xl bg-slate-50 p-4">
                  <h2 id="postventa-entrega" className="text-lg font-semibold">Postventa</h2>
                  <p className="whitespace-pre-wrap break-words text-sm">{page.delivery.afterSales.scope}</p>
                  <dl className="grid gap-3 text-sm sm:grid-cols-2">
                    <div><dt className="font-semibold">Plazo</dt><dd className="break-words">{page.delivery.afterSales.term}</dd></div>
                    <div>
                      <dt className="font-semibold">Contacto</dt>
                      <dd className="break-words">
                        <a href={`mailto:${page.delivery.afterSales.contact}`} className="text-primary hover:underline">
                          {page.delivery.afterSales.contact}
                        </a>
                      </dd>
                    </div>
                  </dl>
                </section>
              )}

              <div className="space-y-3 border-t border-border pt-5">
                {page.delivery.receivedAt ? (
                  <p role="status" className="flex items-start gap-2 text-sm text-emerald-800">
                    <CheckCircle2 size={18} aria-hidden="true" className="shrink-0" />
                    <span><strong className="block">Recepción confirmada</strong>
                      <time dateTime={page.delivery.receivedAt}>{receiptDate.format(new Date(page.delivery.receivedAt))}</time>
                    </span>
                  </p>
                ) : (
                  <button type="button" disabled={action !== null} onClick={() => void confirm(page.token)}
                    className="min-h-11 w-full rounded-full bg-primary px-5 text-sm font-semibold text-white hover:bg-primary-hover disabled:opacity-60 sm:w-auto">
                    {action === "confirm" ? "Confirmando…" : "Confirmar recepción"}
                  </button>
                )}
                {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
              </div>
            </>
          )}
        </div>
      </article>
    </main>
  );
}
