"use client";

import { CalendarClock, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent } from "react";

import { calendarToday, parseCalendarDate } from "@/lib/calendar-slots";
import { formatCurrency } from "@/lib/orders/service";
import { parseSaleClpInput } from "@/lib/sales/amounts";
import { allocateCollectionDues, buildCollectionPreview, buildManualCollectionSchedule, OPENING_PAYMENT_SEQUENCE, type CollectionDue, type CollectionMode, type SaleCollection } from "@/lib/sales/collections";

const dateFormatter = new Intl.DateTimeFormat("es-CL", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export function formatCollectionDate(date: string) {
  return dateFormatter.format(new Date(`${date}T00:00:00Z`));
}

const dueStatus: Record<CollectionDue["status"], { label: string; style: string }> = {
  PAID: { label: "Pagado", style: "bg-emerald-50 text-emerald-800" },
  UPCOMING: { label: "Pendiente", style: "bg-slate-100 text-slate-700" },
  DUE: { label: "Vence hoy", style: "bg-amber-50 text-amber-900" },
  OVERDUE: { label: "Vencido", style: "bg-rose-50 text-rose-800" },
};

export function SaleCollectionDues({ dues }: { dues: CollectionDue[] }) {
  return (
    <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-white">
      {dues.map((due) => (
        <li key={due.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-3 py-2.5 text-sm">
          <div className="min-w-0">
            <p className="font-semibold"><time dateTime={due.dueOn}>{formatCollectionDate(due.dueOn)}</time></p>
            {due.sequence === OPENING_PAYMENT_SEQUENCE
              ? <p className="text-xs text-muted">Saldo de abonos anteriores</p>
              : dues.length > 1 && <p className="text-xs text-muted">Cuota {due.sequence}</p>}
          </div>
          <div className="text-right">
            <p className="font-semibold tabular-nums">{formatCurrency(due.status === "PAID" ? due.amount : due.remaining)}</p>
            <p className={`inline-block rounded-full px-2 py-0.5 text-xs ${dueStatus[due.status].style}`}>{dueStatus[due.status].label}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

type CollectionReply = { collection?: SaleCollection; error?: string };

function collectionEndpoint(saleId: string) {
  return `/api/sales/${encodeURIComponent(saleId)}/collection`;
}

export async function fetchSaleCollection(saleId: string, signal?: AbortSignal) {
  const response = await fetch(collectionEndpoint(saleId), { cache: "no-store", signal });
  const data = await response.json() as CollectionReply;
  if (!response.ok || !data.collection) throw new Error(data.error ?? "No se pudo cargar el cobro.");
  return data.collection;
}

function initialMode(collection?: SaleCollection) {
  return collection?.mode ?? (collection?.hasInstallments ? "INSTALLMENTS" : "SINGLE");
}

type ManualInstallment = { key: number; dueOn: string; amount: string };

function initialManualInstallments(collection?: SaleCollection): ManualInstallment[] {
  const pending = collection?.installments.filter((due) => due.remaining > 0) ?? [];
  return pending.length
    ? pending.map((due, key) => ({ key, dueOn: due.dueOn, amount: String(due.remaining) }))
    : [{ key: 0, dueOn: "", amount: "" }];
}

function collectionPreview(
  collection: SaleCollection | null, firstDueOn: string, mode: CollectionMode,
  installments: ManualInstallment[], manualBalance: number,
) {
  if (!collection?.canSchedule) return { dues: [], error: "" };
  try {
    if (mode === "MANUAL") {
      if (installments.some(({ dueOn, amount }) => !dueOn || !amount.trim())) return { dues: [], error: "" };
      const schedule = buildManualCollectionSchedule(installments, manualBalance, collection.paidAmount);
      return { dues: allocateCollectionDues(schedule, collection.paidAmount).filter((due) => due.sequence !== OPENING_PAYMENT_SEQUENCE), error: "" };
    }
    if (!parseCalendarDate(firstDueOn)) return { dues: [], error: "" };
    const amounts = mode === "INSTALLMENTS" ? collection.installmentAmounts : [collection.paidAmount + collection.balanceDue];
    return { dues: buildCollectionPreview(firstDueOn, amounts, collection.paidAmount, calendarToday()), error: "" };
  } catch (reason) {
    return { dues: [], error: reason instanceof Error ? reason.message : "Revisa las fechas de cobro." };
  }
}

export function SaleCollectionDialog({ saleId, initialCollection, onClose, onSaved }: {
  saleId: string;
  initialCollection?: SaleCollection;
  onClose: () => void;
  onSaved: (collection: SaleCollection) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const submitting = useRef(false);
  const title = useId();
  const [collection, setCollection] = useState<SaleCollection | null>(initialCollection ?? null);
  const [firstDueOn, setFirstDueOn] = useState(initialCollection?.firstDueOn ?? initialCollection?.suggestedDate ?? "");
  const [mode, setMode] = useState<CollectionMode>(() => initialMode(initialCollection));
  const [installments, setInstallments] = useState(() => initialManualInstallments(initialCollection));
  const nextKey = useRef(120);
  const [correctTotal, setCorrectTotal] = useState(false);
  const [newTotal, setNewTotal] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  useEffect(() => {
    if (initialCollection) return;
    const controller = new AbortController();
    async function load() {
      try {
        const activeCollection = await fetchSaleCollection(saleId, controller.signal);
        if (controller.signal.aborted) return;
        setCollection(activeCollection);
        setFirstDueOn(activeCollection.firstDueOn ?? activeCollection.suggestedDate ?? "");
        setMode(initialMode(activeCollection));
        setInstallments(initialManualInstallments(activeCollection));
      } catch (reason) {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "No se pudo cargar el cobro.");
      }
    }
    void load();
    return () => controller.abort();
  }, [initialCollection, saleId]);

  const correctedBalance = parseSaleClpInput(newTotal) - (collection?.paidAmount ?? 0);
  const manualBalance = correctTotal ? correctedBalance : collection?.balanceDue ?? 0;
  const preview = collectionPreview(collection, firstDueOn, mode, installments, manualBalance);

  function updateInstallment(key: number, changes: Partial<Pick<ManualInstallment, "amount" | "dueOn">>) {
    setInstallments((current) => current.map((row) => row.key === key ? { ...row, ...changes } : row));
  }

  function close() {
    if (!submitting.current) onClose();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!preview.dues.length || submitting.current) return;
    submitting.current = true;
    setSaving(true);
    setError("");
    try {
      const response = await fetch(collectionEndpoint(saleId), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(mode === "MANUAL" ? {
          mode, installments,
          ...(correctTotal && { correction: { total: newTotal, previousTotal: collection?.total, reason } }),
        } : { firstDueOn, mode }),
      });
      const data = await response.json() as CollectionReply;
      if (!response.ok || !data.collection) throw new Error(data.error ?? "No se pudo programar el cobro.");
      onSaved(data.collection);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No se pudo programar el cobro.");
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  return (
    <dialog ref={ref} aria-labelledby={title} onCancel={(event) => { event.preventDefault(); close(); }}
      className="fixed inset-0 m-auto w-[calc(100%_-_1.5rem)] max-w-lg overflow-hidden rounded-[22px] border border-border bg-white text-foreground shadow-xl backdrop:bg-black/40">
      <form onSubmit={submit} className="flex max-h-[88dvh] flex-col">
        <header className="flex shrink-0 items-start justify-between gap-4 border-b border-border px-4 py-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><CalendarClock size={20} aria-hidden="true" /></span>
            <div className="min-w-0">
              <h2 id={title} className="text-lg font-bold">{collection?.mode ? "Editar fechas de cobro" : "Programar cobro"}</h2>
              {collection && <p className="truncate text-sm text-muted">{collection.clientName} · {collection.saleNumber}</p>}
            </div>
          </div>
          <button type="button" onClick={close} disabled={saving} aria-label="Cerrar" className="grid size-9 shrink-0 place-items-center rounded-lg text-muted hover:bg-slate-100 disabled:opacity-50"><X size={18} /></button>
        </header>

        <div className="min-h-0 space-y-4 overflow-y-auto px-4 py-4 sm:px-5">
          {!collection && !error && <p role="status" className="text-sm text-muted">Cargando datos de la venta…</p>}
          {collection && (collection.canSchedule ? (
            <>
              <div className="rounded-xl bg-slate-50 px-3 py-2.5">
                <p className="text-xs text-muted">Saldo de la venta</p>
                <p className="text-lg font-bold tabular-nums">{formatCurrency(collection.balanceDue)}</p>
              </div>
              <label className="block text-sm font-semibold">
                Forma de cobro
                <select value={mode} onChange={(event) => {
                  const nextMode = event.currentTarget.value as CollectionMode;
                  setMode(nextMode);
                  if (nextMode !== "MANUAL") setCorrectTotal(false);
                }} disabled={saving} className="dashboard-field mt-1.5">
                  {collection.hasInstallments && <option value="INSTALLMENTS">Usar las cuotas de la cotización</option>}
                  <option value="SINGLE">Cobrar todo el saldo en una fecha</option>
                  <option value="MANUAL">Definir fechas y montos por cuota</option>
                </select>
              </label>
              {mode === "MANUAL" ? <div className="space-y-3">
                {collection.canCorrectTotal && <label className="flex items-center gap-2 text-sm font-semibold">
                  <input type="checkbox" checked={correctTotal} disabled={saving} onChange={(event) => setCorrectTotal(event.currentTarget.checked)} />
                  Corregir el total de la venta
                </label>}
                {correctTotal && <div className="space-y-2 rounded-xl border border-border p-3">
                  <label className="block text-sm font-semibold">Nuevo total con IVA
                    <input className="dashboard-field mt-1" value={newTotal} onChange={(event) => setNewTotal(event.currentTarget.value)} inputMode="numeric" required maxLength={20} disabled={saving} />
                  </label>
                  <label className="block text-sm font-semibold">Motivo de la corrección
                    <textarea className="dashboard-field mt-1" value={reason} onChange={(event) => setReason(event.currentTarget.value)} required maxLength={500} disabled={saving} />
                  </label>
                  {manualBalance > 0 && <p className="text-sm text-muted">Nuevo saldo {formatCurrency(manualBalance)}</p>}
                </div>}
                {installments.map(({ key, dueOn, amount }, index) => <div key={key} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-2">
                  <label className="min-w-0 text-xs font-semibold">Fecha de cuota {index + 1}
                    <input className="dashboard-field mt-1" type="date" required value={dueOn} disabled={saving} onChange={(event) => updateInstallment(key, { dueOn: event.currentTarget.value })} />
                  </label>
                  <label className="min-w-0 text-xs font-semibold">Monto de cuota {index + 1}
                    <input className="dashboard-field mt-1" inputMode="numeric" required value={amount} disabled={saving} onChange={(event) => updateInstallment(key, { amount: event.currentTarget.value })} />
                  </label>
                  <button type="button" aria-label={`Quitar cuota ${index + 1}`} className="grid min-h-10 w-9 place-items-center rounded-lg text-muted hover:bg-slate-100 disabled:opacity-40"
                    disabled={saving || installments.length === 1} onClick={() => setInstallments((current) => current.filter((row) => row.key !== key))}><X size={16} /></button>
                </div>)}
                <button type="button" className="min-h-10 text-sm font-semibold text-primary" disabled={saving || installments.length >= 120}
                  onClick={() => {
                    const key = nextKey.current++;
                    setInstallments((current) => [...current, { key, dueOn: "", amount: "" }]);
                  }}>Agregar cuota</button>
              </div> : <label className="block text-sm font-semibold">
                {mode === "INSTALLMENTS" ? "Fecha del primer vencimiento acordado" : "¿Cuándo paga el cliente?"}
                <input type="date" value={firstDueOn} onChange={(event) => setFirstDueOn(event.currentTarget.value)} disabled={saving} className="dashboard-field mt-1.5" required />
              </label>}
              {mode === "INSTALLMENTS" && <p className="text-xs text-muted">Las siguientes cuotas serán mensuales. Los abonos ya registrados se descuentan desde la primera cuota.</p>}
              {preview.dues.length > 0 && <div className="space-y-2"><h3 className="text-sm font-semibold">Vista previa</h3><SaleCollectionDues dues={preview.dues} /></div>}
            </>
          ) : <p className="text-sm text-muted">Esta venta ya no tiene saldo pendiente.</p>)}
          {(error || preview.error) && <p role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-800">{error || preview.error}</p>}
        </div>

        <footer className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-border px-4 py-3 sm:px-5">
          <button type="button" onClick={close} disabled={saving} className="min-h-10 rounded-full border border-border px-4 text-sm font-semibold disabled:opacity-50">{collection?.mode ? "Cancelar" : "Ahora no"}</button>
          {collection?.canSchedule && <button type="submit" disabled={saving || !preview.dues.length} className="min-h-10 rounded-full bg-primary px-4 text-sm font-semibold text-white disabled:opacity-50">{saving ? "Guardando…" : "Guardar fechas"}</button>}
        </footer>
      </form>
    </dialog>
  );
}
