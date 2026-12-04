"use client";

import { useEffect, useId, useState } from "react";

import { ConfirmActionModal } from "@/components/admin/ConfirmActionModal";
import { formatCollectionDate } from "@/components/admin/SaleCollectionDialog";
import { formatCurrency } from "@/lib/orders/service";
import type { CollectionReminderView } from "@/lib/sales/collection-reminder-view";

type ReminderResponse = { reminder?: CollectionReminderView; message?: string; error?: string };
type Action = "enable" | "disable" | "send";

const attemptFormat = new Intl.DateTimeFormat("es-CL", {
  dateStyle: "medium", timeStyle: "short", timeZone: "America/Santiago",
});
const buttonClass = "min-h-10 rounded-full border border-border px-4 text-sm font-semibold text-primary hover:border-primary/30 disabled:opacity-60";

export function SaleCollectionEmailReminders({ saleId }: { saleId: string }) {
  const headingId = useId();
  const inputId = useId();
  const endpoint = `/api/sales/${encodeURIComponent(saleId)}/collection-reminders`;
  const [reminder, setReminder] = useState<CollectionReminderView | null>(null);
  const [busy, setBusy] = useState<Action | null>(null);
  const [confirmSend, setConfirmSend] = useState(false);
  const [manualAddress, setManualAddress] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [requestVersion, setRequestVersion] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void fetch(endpoint, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const data = await response.json() as ReminderResponse;
        if (!response.ok || !data.reminder) throw new Error(data.error ?? "No se pudieron cargar los recordatorios.");
        if (!controller.signal.aborted) setReminder(data.reminder);
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "No se pudieron cargar los recordatorios.");
      });
    return () => controller.abort();
  }, [endpoint, requestVersion]);

  async function update(action: Action, recipient?: string) {
    setBusy(action);
    setError("");
    setMessage("");
    try {
      const response = await fetch(endpoint, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, recipient, ...(action === "send" ? { dueOn: reminder?.tomorrow } : {}) }),
      });
      const data = await response.json() as ReminderResponse;
      if (!response.ok || !data.reminder) throw new Error(data.error ?? "No se pudo actualizar el recordatorio.");
      setReminder(data.reminder);
      setManualAddress("");
      setMessage(data.message ?? "");
      setConfirmSend(false);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "No se pudo actualizar el recordatorio.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section aria-labelledby={headingId} className="mt-5 space-y-3 border-t border-border pt-4">
      <div>
        <h3 id={headingId} className="font-semibold">Recordatorios por correo</h3>
        <p className="mt-1 text-sm text-muted">Se envían un día antes de cada cuota pendiente cuando están activados.</p>
      </div>
      {!reminder && !error && <p role="status" className="text-sm text-muted">Cargando recordatorios…</p>}
      {reminder && (
        <>
          {reminder.active && <p className="text-sm">Activados para <strong className="break-all">{reminder.configuredRecipient}</strong>.</p>}
          {!reminder.active && reminder.configuredRecipient && (
            <p className="text-sm text-muted">Los envíos están pausados hasta confirmar el correo de cobranza.</p>
          )}
          {!reminder.active && !reminder.configuredRecipient && <p className="text-sm text-muted">Recordatorios desactivados.</p>}
          {reminder.hasPendingDues && !reminder.active && (
            <form className="space-y-2" onSubmit={(event) => {
              event.preventDefault();
              void update("enable", reminder.recipient ?? manualAddress);
            }}>
              {reminder.recipient ? (
                <p className="text-sm">Correo registrado en la venta <strong className="break-all">{reminder.recipient}</strong></p>
              ) : (
                <div className="max-w-sm space-y-1">
                  <label htmlFor={inputId} className="block text-sm font-semibold">Correo de cobranza del cliente</label>
                  <input id={inputId} type="email" autoComplete="off" maxLength={191} required value={manualAddress}
                    onChange={(event) => setManualAddress(event.target.value)} disabled={busy !== null}
                    aria-describedby={`${inputId}-help`} className="min-h-10 w-full rounded-xl border border-border bg-white px-3 text-sm" />
                  <p id={`${inputId}-help`} className="text-xs text-muted">La venta no tiene un correo registrado. Ingresa el correo de cobranza que confirmaste con el cliente.</p>
                </div>
              )}
              <button className={buttonClass} type="submit" disabled={busy !== null}>
                {busy === "enable" ? "Activando…" : "Confirmar correo y activar"}
              </button>
            </form>
          )}
          {reminder.active && reminder.tomorrowPendingAmounts.length > 0 && (
            <div className="space-y-2">
              <p className="text-sm text-muted">
                {formatCollectionDate(reminder.tomorrow)} · {reminder.tomorrowPendingAmounts.map(formatCurrency).join(" · ")}
              </p>
              <button className={buttonClass} type="button" disabled={busy !== null} onClick={() => {
                setError("");
                setConfirmSend(true);
              }}>
                {busy === "send" ? "Enviando…" : "Enviar recordatorio de la cuota de mañana"}
              </button>
            </div>
          )}
          {reminder.configuredRecipient && (
            <button className={buttonClass} type="button" disabled={busy !== null} onClick={() => void update("disable")}>
              {busy === "disable" ? "Desactivando…" : "Desactivar recordatorios"}
            </button>
          )}
          {reminder.deliveries.length > 0 && (
            <details className="rounded-xl border border-border px-3 py-2 text-sm">
              <summary className="cursor-pointer font-semibold">Historial de recordatorios</summary>
              <ul className="mt-2 divide-y divide-border">
                {reminder.deliveries.map(({ id, sequence, dueOn, amount, recipient, attemptedAt, sentAt, failed }) => {
                  const eventAt = sentAt ?? attemptedAt;
                  return (
                    <li key={id} className="space-y-1 py-2">
                      <p className="font-medium">Cuota {sequence} · {formatCollectionDate(dueOn)} · {formatCurrency(amount)}</p>
                      <p className="break-all text-muted">{recipient}</p>
                      <p className="text-muted">
                        {sentAt ? "Aceptado por el proveedor" : failed ? "Envío sin confirmar" : "En proceso"}
                        {eventAt && <> · <time dateTime={eventAt}>{attemptFormat.format(new Date(eventAt))}</time></>}
                      </p>
                    </li>
                  );
                })}
              </ul>
            </details>
          )}
        </>
      )}
      {message && <p role="status" className="text-sm text-muted">{message}</p>}
      {error && !confirmSend && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {!reminder && error && (
        <button className={buttonClass} type="button" onClick={() => {
          setError("");
          setRequestVersion((version) => version + 1);
        }}>Reintentar</button>
      )}
      {reminder?.configuredRecipient && (
        <ConfirmActionModal
          open={confirmSend}
          title="Enviar recordatorio de pago"
          description={`Se enviará a ${reminder.configuredRecipient} por el vencimiento del ${formatCollectionDate(reminder.tomorrow)} (${reminder.tomorrowPendingAmounts.map(formatCurrency).join(" · ")}).`}
          confirmLabel="Enviar correo"
          busyLabel="Enviando…"
          isBusy={busy === "send"}
          error={error}
          onConfirm={() => void update("send", reminder.configuredRecipient ?? undefined)}
          onCancel={() => {
            setError("");
            setConfirmSend(false);
          }}
        />
      )}
    </section>
  );
}
