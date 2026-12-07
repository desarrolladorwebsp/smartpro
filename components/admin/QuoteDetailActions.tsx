"use client";

import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

import { ConfirmActionModal } from "@/components/admin/ConfirmActionModal";
import { QuoteCreateModal, type QuoteRecipientAccount } from "@/components/admin/QuoteCreateModal";
import { commercialClientId } from "@/lib/clients/commercial-clients";
import { formatCurrency } from "@/lib/orders/service";
import { canEditQuote, canSendQuote, canSetQuoteStatusManually, canTransitionQuoteStatus, isQuoteExpired } from "@/lib/quotes/status";
import {
  QUOTE_STATUSES,
  getQuoteStatusLabel,
  type QuoteRecord,
  type QuoteStatus,
} from "@/lib/quotes/types";

type QuoteDetailActionsProps = {
  quote: QuoteRecord;
  accounts: QuoteRecipientAccount[];
  paymentRecipientReady: boolean;
  initialEditOpen: boolean;
  fromClientBoard: boolean;
  initialSendOpen: boolean;
};

async function requestQuoteSend(id: string) {
  const response = await fetch(`/api/quotes/${encodeURIComponent(id)}/send`, { method: "POST" }).catch(() => null);
  const data = (await response?.json().catch(() => ({}))) as { quote?: QuoteRecord; error?: string } | undefined;
  if (!response?.ok || !data?.quote) throw new Error(data?.error ?? "No se pudo enviar la cotización.");
  return data.quote;
}

export function QuoteDetailActions({ quote, accounts, paymentRecipientReady, initialEditOpen, fromClientBoard, initialSendOpen }: QuoteDetailActionsProps) {
  const router = useRouter();
  const [localUpdate, setLocalUpdate] = useState<{ source: QuoteRecord; value: QuoteRecord } | null>(null);
  const current = localUpdate?.source === quote ? localUpdate.value : quote;
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(initialEditOpen && canEditQuote(quote.status));
  const [isSendConfirmOpen, setIsSendConfirmOpen] = useState(initialSendOpen && Boolean(quote.clientId && quote.clientEmail.trim()) && canSendQuote(quote.status));
  const reactivationDialog = useRef<HTMLDialogElement>(null);
  const reactivating = useRef(false);
  const reactivationId = useId();
  const [reactivationOpen, setReactivationOpen] = useState(false);
  const [reactivationMode, setReactivationMode] = useState<"pending" | "send">("pending");
  const [isReactivating, setIsReactivating] = useState(false);
  const hasEmailRecipient = Boolean(current.clientId && current.clientEmail.trim());
  const canSend = hasEmailRecipient && canSendQuote(current.status);
  const sendConfirmOpen = isSendConfirmOpen && canSend;
  const isRejected = current.status === "REJECTED";
  const sendOnReactivation = hasEmailRecipient && !isQuoteExpired(current.validUntil);
  const accountKey = commercialClientId(current.clientId, current.businessId);
  const account = accounts.find(({ id }) => id === accountKey);
  const contactHref = current.clientId && accounts.some(({ contacts }) => contacts.some(({ id }) => id === current.clientId))
    ? `/dashboard/clientes/${encodeURIComponent(current.clientId)}` : null;
  const clientHref = account?.href || contactHref;

  function setCurrent(value: QuoteRecord) {
    setLocalUpdate({ source: quote, value });
  }

  async function sendQuote() {
    if (isSending || !canSend) return;
    setIsSending(true);
    setError("");
    setMessage("");

    try {
      const sent = await requestQuoteSend(current.id);
      setCurrent(sent);
      setIsSendConfirmOpen(false);
      if (fromClientBoard) {
        router.replace("/dashboard/clientes?cotizacion=enviada");
        return;
      }
      setMessage(`Cotización enviada a ${sent.clientEmail}.`);
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No se pudo enviar la cotización.");
    } finally {
      setIsSending(false);
    }
  }

  function openReactivation() {
    setError("");
    setMessage("");
    setReactivationMode("pending");
    setReactivationOpen(true);
    reactivationDialog.current?.showModal();
  }

  async function reactivateQuote() {
    const send = reactivationMode === "send";
    if (reactivating.current || !isRejected || (send && !sendOnReactivation)) return;
    reactivating.current = true;
    setIsReactivating(true);
    setError("");

    try {
      const response = await fetch(`/api/quotes/${encodeURIComponent(current.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reactivate" }),
      });
      const data = (await response.json().catch(() => ({}))) as { quote?: QuoteRecord; error?: string };
      if (!response.ok || !data.quote) {
        setError(data.error ?? "No se pudo reactivar la cotización.");
        return;
      }

      let nextQuote = data.quote;
      let sendError = "";
      if (send) {
        try {
          nextQuote = await requestQuoteSend(nextQuote.id);
        } catch (reason) {
          sendError = reason instanceof Error ? reason.message : "No se pudo enviar el correo.";
        }
      }

      reactivationDialog.current?.close();
      setCurrent(nextQuote);
      if (sendError) {
        setError(`La cotización se reactivó y quedó pendiente de envío. ${sendError}`);
      } else if (send) {
        setMessage(`Cotización reactivada y enviada a ${nextQuote.clientEmail}.`);
      } else {
        setMessage("Cotización reactivada. Quedó en estado Creada, pendiente de envío.");
      }
      router.refresh();
    } catch {
      setError("No se pudo reactivar la cotización.");
    } finally {
      reactivating.current = false;
      setIsReactivating(false);
    }
  }

  async function changeStatus(status: QuoteStatus) {
    if (isUpdating || status === current.status) return;
    if (status === "ACCEPTED" && !current.clientId) {
      setError("Asigna un contacto antes de aceptar la cotización.");
      return;
    }
    if (!canSetQuoteStatusManually(status)) {
      setError("La cotización solo se marca como enviada al confirmar el envío por correo.");
      return;
    }

    setIsUpdating(true);
    setError("");
    setMessage("");

    try {
      const response = await fetch(`/api/quotes/${current.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const data = (await response.json().catch(() => ({}))) as { quote?: QuoteRecord; error?: string };

      if (!response.ok || !data.quote) {
        setError(data.error ?? "No se pudo actualizar el estado.");
        return;
      }

      setCurrent(data.quote);
      setMessage(`Estado actualizado a ${getQuoteStatusLabel(data.quote.status)}.`);
      router.refresh();
    } catch {
      setError("No se pudo actualizar el estado.");
    } finally {
      setIsUpdating(false);
    }
  }

  const sendDisabled = isSending || !canSend;
  const sendLabel = isSending
    ? "Enviando..."
    : !canSendQuote(current.status)
      ? "No se puede enviar"
      : hasEmailRecipient
        ? current.status === "SENT"
          ? "Reenviar cotización"
          : "Enviar cotización"
        : current.clientId ? "Contacto sin correo" : "Sin contacto asignado";

  return (
    <aside className="space-y-4 rounded-[26px] border border-border bg-white p-5 shadow-[0_18px_46px_rgba(16,16,36,0.04)]">
      <div>
        <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-primary">Acciones</p>
        <h2 className="mt-2 text-xl font-bold tracking-[-0.05em] text-foreground">Gestión</h2>
      </div>

      {message ? <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700" role="status">{message}</p> : null}
      {error && !sendConfirmOpen && !reactivationOpen ? <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p> : null}

      <div className="rounded-[20px] border border-border bg-slate-50/80 p-4">
        <p className="text-xs text-muted">Total</p>
        <p className="mt-1 text-2xl font-bold tracking-[-0.05em] text-foreground">{formatCurrency(current.total)}</p>
        <p className="mt-1 text-sm text-muted">{getQuoteStatusLabel(current.status)}</p>
      </div>

      {canEditQuote(current.status) ? (
        <button
          type="button"
          onClick={() => setIsEditOpen(true)}
          className="inline-flex min-h-11 w-full items-center justify-center rounded-full border border-border px-4 text-sm font-semibold text-foreground transition hover:border-primary/30 hover:text-primary"
        >
          Modificar cotización
        </button>
      ) : null}

      <a
        href={`/api/quotes/${encodeURIComponent(current.id)}/pdf`}
        download
        className="inline-flex min-h-11 w-full items-center justify-center rounded-full border border-border px-4 text-sm font-semibold text-foreground transition hover:border-primary/30 hover:text-primary"
      >
        Descargar PDF
      </a>

      {isRejected ? <button
        type="button"
        onClick={openReactivation}
        className="inline-flex min-h-11 w-full items-center justify-center rounded-full bg-gradient-to-r from-primary to-magenta px-4 text-sm font-semibold text-white"
      >
        Reactivar cotización
      </button> : <button
        type="button"
        onClick={() => { setError(""); setIsSendConfirmOpen(true); }}
        disabled={sendDisabled}
        className="inline-flex min-h-11 w-full items-center justify-center rounded-full bg-gradient-to-r from-primary to-magenta px-4 text-sm font-semibold text-white disabled:opacity-60"
      >
        {sendLabel}
      </button>}
      {canSendQuote(current.status) && <p className="text-xs leading-5 text-muted">
        {hasEmailRecipient ? "Confirma el envío para mandar el PDF por correo." : "Asigna un contacto con correo para enviar la cotización."}
      </p>}
      {!paymentRecipientReady && canEditQuote(current.status) && <p className="text-xs leading-5 text-muted">
        Para habilitar el pago en línea, asigna un contacto con nombre, correo y teléfono.
      </p>}

      {!isRejected && <label className="block">
        <span className="mb-1.5 block text-sm font-semibold text-foreground">Cambiar estado</span>
        <select
          value={current.status}
          disabled={isUpdating}
          onChange={(event) => void changeStatus(event.target.value as QuoteStatus)}
          className="dashboard-field"
        >
          {QUOTE_STATUSES.map((status) => (
            <option
              key={status}
              value={status}
              disabled={
                !canTransitionQuoteStatus(current.status, status) ||
                (status !== current.status && (!canSetQuoteStatusManually(status) || (status === "ACCEPTED" && !current.clientId)))
              }
            >
              {getQuoteStatusLabel(status)}
            </option>
          ))}
        </select>
      </label>}

      {clientHref && <Link href={clientHref} className="inline-flex min-h-11 w-full items-center justify-center rounded-full border border-border px-4 text-sm font-semibold">
        Ver cliente
      </Link>}

      <QuoteCreateModal
        open={isEditOpen && canEditQuote(current.status)}
        quote={current}
        accounts={accounts}
        onClose={() => {
          setIsEditOpen(false);
          const url = new URL(window.location.href);
          if (url.searchParams.has("editar")) {
            url.searchParams.delete("editar");
            window.history.replaceState(null, "", url);
          }
        }}
        onCreated={(nextQuote) => {
          setCurrent(nextQuote);
          setMessage(`Cotización ${nextQuote.number} actualizada. Aún no se envió al cliente.`);
          setError("");
          router.refresh();
        }}
      />

      <ConfirmActionModal
        open={sendConfirmOpen}
        title={current.status === "SENT" ? "Reenviar cotización" : "Enviar cotización"}
        description={`Se enviará ${current.number} a ${current.clientEmail || "el cliente"} con el PDF adjunto. Revisa que el contenido esté listo antes de confirmar.`}
        confirmLabel={current.status === "SENT" ? "Confirmar reenvío" : "Confirmar envío"}
        busyLabel="Enviando..."
        isBusy={isSending}
        error={error}
        onCancel={() => {
          if (isSending) return;
          setIsSendConfirmOpen(false);
          const url = new URL(window.location.href);
          if (url.searchParams.has("enviar")) {
            url.searchParams.delete("enviar");
            window.history.replaceState(null, "", url);
          }
        }}
        onConfirm={() => void sendQuote()}
      />

      <dialog
        ref={reactivationDialog}
        aria-labelledby={`${reactivationId}-title`}
        aria-describedby={`${reactivationId}-description`}
        onClose={() => setReactivationOpen(false)}
        onCancel={(event) => { if (reactivating.current) event.preventDefault(); }}
        className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-1.5rem)] max-w-md overflow-y-auto rounded-[26px] border border-border bg-white p-5 text-foreground shadow-2xl backdrop:bg-navy/45 sm:p-6"
      >
        <h2 id={`${reactivationId}-title`} className="text-xl font-bold tracking-tight">Reactivar cotización</h2>
        <p id={`${reactivationId}-description`} className="mt-2 text-sm leading-6 text-muted">
          El enlace anterior quedará invalidado. El próximo envío incluirá un enlace nuevo.
        </p>
        <form className="mt-4 space-y-4" onSubmit={(event) => { event.preventDefault(); void reactivateQuote(); }}>
          <fieldset disabled={isReactivating} className="grid gap-2">
            <legend className="mb-2 text-sm font-semibold">Estado al reactivar</legend>
            <label className="flex gap-3 rounded-xl border border-border p-3 text-sm">
              <input type="radio" name="reactivationMode" checked={reactivationMode === "pending"} onChange={() => setReactivationMode("pending")}
                aria-labelledby={`${reactivationId}-pending`} aria-describedby={`${reactivationId}-pending-description`} className="mt-1 self-start accent-primary" />
              <span className="min-w-0">
                <span id={`${reactivationId}-pending`} className="block font-semibold">Pendiente de envío</span>
                <span id={`${reactivationId}-pending-description`} className="block text-muted">Queda en estado Creada. Puedes revisar y enviar más adelante.</span>
              </span>
            </label>
            <label className="flex gap-3 rounded-xl border border-border p-3 text-sm">
              <input type="radio" name="reactivationMode" checked={reactivationMode === "send"} onChange={() => setReactivationMode("send")} disabled={!sendOnReactivation}
                aria-labelledby={`${reactivationId}-send`} aria-describedby={`${reactivationId}-send-description`} className="mt-1 self-start accent-primary" />
              <span className="min-w-0">
                <span id={`${reactivationId}-send`} className="block font-semibold">Enviada</span>
                <span id={`${reactivationId}-send-description`} className="block break-words text-muted">
                  {sendOnReactivation ? `Envía la cotización a ${current.clientEmail}.`
                    : !hasEmailRecipient ? "Asigna un contacto con correo después de reactivar."
                      : "Actualiza el vencimiento después de reactivar."}
                </span>
              </span>
            </label>
          </fieldset>
          {reactivationOpen && error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" onClick={() => reactivationDialog.current?.close()} disabled={isReactivating}
              className="min-h-11 rounded-full border border-border px-4 text-sm font-semibold disabled:opacity-50">
              Cancelar
            </button>
            <button type="submit" disabled={isReactivating || (reactivationMode === "send" && !sendOnReactivation)}
              className="min-h-11 rounded-full bg-primary px-4 text-sm font-semibold text-white disabled:opacity-60">
              {isReactivating ? "Reactivando…" : reactivationMode === "send" ? "Reactivar y enviar" : "Reactivar cotización"}
            </button>
          </div>
        </form>
      </dialog>
    </aside>
  );
}
