"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { X } from "lucide-react";

import type { HostingClientOption, HostingExecutiveOption, HostingPlanOption, HostingRecord } from "@/lib/hosting/types";
import { hostingDateLabel, offsetHostingDate, suggestedHostingEnd } from "./hosting-calendar";

export const hostingButton = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border bg-white px-3 text-sm font-semibold transition hover:border-primary/30 hover:bg-primary/5 disabled:opacity-55";
export const hostingPrimary = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-white transition hover:brightness-105 disabled:opacity-55";
const fieldClass = "dashboard-field mt-1";
const fieldLabel = "block min-w-0 text-sm font-semibold";

export function HostingDialog({ title, children, onClose, busy = false }: {
  title: string; children: ReactNode; onClose: () => void; busy?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => { dialog?.close(); };
  }, []);

  return (
    <dialog ref={ref} aria-labelledby={titleId}
      className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%_-_1.5rem)] max-w-2xl overflow-y-auto rounded-[22px] border border-border bg-white text-foreground shadow-xl backdrop:bg-black/40"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}>
      <header className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-border bg-white px-4 py-3 sm:px-5">
        <h2 id={titleId} className="min-w-0 break-words text-lg font-bold">{title}</h2>
        <button type="button" onClick={onClose} aria-label="Cerrar" disabled={busy}
          className="grid size-10 shrink-0 place-items-center rounded-xl text-muted hover:bg-soft-background hover:text-foreground disabled:opacity-55">
          <X size={18} aria-hidden="true" />
        </button>
      </header>
      {children}
    </dialog>
  );
}

async function saveHosting<T>(payload: object) {
  const response = await fetch("/api/hosting", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(typeof body?.error === "string" ? body.error : "No se pudieron guardar los cambios.");
  return body as T;
}

function useHostingWrite() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const writing = useRef(false);

  async function write<T>(payload: object, onSaved: (result: T) => void) {
    if (writing.current) return;
    writing.current = true;
    setBusy(true);
    setError("");
    try {
      onSaved(await saveHosting<T>(payload));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "No se pudieron guardar los cambios.");
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }

  return { busy, error, write };
}

function FormFooter({ busy, submitLabel, disabled, onClose }: {
  busy: boolean; submitLabel: string; disabled?: boolean; onClose: () => void;
}) {
  return <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
    <button type="button" onClick={onClose} className={hostingButton} disabled={busy}>Cancelar</button>
    <button type="submit" className={hostingPrimary} disabled={busy || disabled}>{busy ? "Guardando…" : submitLabel}</button>
  </div>;
}

export function HostingEditor({ hosting, renew = false, today, plans, clients, executives, onClose, onSaved, onCreatePlan }: {
  hosting?: HostingRecord;
  renew?: boolean;
  today: string;
  plans: HostingPlanOption[];
  clients: HostingClientOption[];
  executives: HostingExecutiveOption[];
  onClose: () => void;
  onSaved: (record: HostingRecord) => void;
  onCreatePlan: () => void;
}) {
  const editingMetadata = Boolean(hosting && !renew);
  const available = plans.filter(({ id, active }) => active || (editingMetadata && id === hosting?.planId));
  const initialPlan = available.find(({ id }) => id === hosting?.planId) ?? available[0];
  const firstRenewalDate = renew && hosting ? offsetHostingDate(hosting.endsOn, 1) : "";
  const initialStart = firstRenewalDate || hosting?.startsOn || today;
  const [clientKey, setClientKey] = useState(hosting?.clientKey ?? "");
  const [responsibleId, setResponsibleId] = useState(hosting?.responsibleId ?? "");
  const [planId, setPlanId] = useState(initialPlan?.id ?? "");
  const [startsOn, setStartsOn] = useState(initialStart);
  const [endsOn, setEndsOn] = useState(editingMetadata ? hosting!.endsOn : suggestedHostingEnd(initialStart, initialPlan?.durationMonths ?? 0));
  const [endEdited, setEndEdited] = useState(false);
  const { busy, error, write } = useHostingWrite();
  const newId = useRef<string | null>(null);
  const title = renew ? "Registrar renovación" : hosting ? "Editar hosting" : "Nuevo hosting";

  function updateSuggestedDate(nextStart: string, nextPlanId: string) {
    if (editingMetadata || endEdited) return;
    setEndsOn(suggestedHostingEnd(nextStart, available.find(({ id }) => id === nextPlanId)?.durationMonths ?? 0));
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const id = hosting?.id ?? (newId.current ??= crypto.randomUUID());
    const base = {
      id, version: hosting?.version ?? null, planId,
      startsOn: editingMetadata ? startsOn : values.get("startsOn"),
      endsOn: editingMetadata ? endsOn : values.get("endsOn"),
    };
    const payload = renew ? { kind: "renew", ...base } : {
      kind: "hosting", ...base, clientKey, responsibleId: responsibleId || null,
      siteUrl: values.get("siteUrl"), panelUrl: values.get("panelUrl") || null,
    };
    void write<{ hosting: HostingRecord }>(payload, ({ hosting: saved }) => onSaved(saved));
  }

  const endMinimum = offsetHostingDate(startsOn, 1);
  const missingOwner = responsibleId && !executives.some(({ id }) => id === responsibleId);
  const missingClient = hosting && !clients.some(({ id }) => id === hosting.clientKey);

  if (!available.length) {
    return <HostingDialog title={title} onClose={onClose}>
      <div className="space-y-4 p-4 sm:p-5">
        <p className="text-sm text-muted">Crea o activa un plan de hosting para guardar este período.</p>
        <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
          <button type="button" className={hostingButton} onClick={onClose}>Cancelar</button>
          <button type="button" className={hostingPrimary} onClick={onCreatePlan}>Crear plan</button>
        </div>
      </div>
    </HostingDialog>;
  }

  return <HostingDialog title={title} busy={busy} onClose={onClose}>
    <form onSubmit={submit} className="space-y-4 p-4 sm:p-5">
      {renew && hosting && <div className="rounded-xl bg-soft-background px-3 py-2.5 text-sm">
        <p className="break-words font-semibold">{hosting.clientName} · {hosting.siteUrl}</p>
        <p className="mt-1 text-muted">El último período registrado termina el {hostingDateLabel(hosting.endsOn)}.</p>
      </div>}
      <fieldset disabled={busy} className="grid min-w-0 gap-4 sm:grid-cols-2">
        {!renew && <>
          <label className={fieldLabel}>Cliente
            <select className={fieldClass} required value={clientKey} onChange={(event) => {
              const next = event.target.value;
              const customerOwner = clients.find(({ id }) => id === next)?.responsibleId;
              setClientKey(next);
              setResponsibleId(executives.some(({ id }) => id === customerOwner) ? customerOwner ?? "" : "");
            }}>
              <option value="" disabled>Selecciona un cliente</option>
              {missingClient && <option value={hosting.clientKey}>{hosting.clientName}</option>}
              {clients.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
          <label className={fieldLabel}>Dominio o URL
            <input name="siteUrl" className={fieldClass} required maxLength={2048} defaultValue={hosting?.siteUrl}
              inputMode="url" placeholder="ejemplo.cl" />
          </label>
          <label className={fieldLabel}>Responsable
            <select className={fieldClass} value={responsibleId} onChange={(event) => setResponsibleId(event.target.value)}>
              <option value="">Sin asignar</option>
              {missingOwner && <option value={responsibleId}>{hosting?.responsibleName || "Responsable anterior"}</option>}
              {executives.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
          <label className={fieldLabel}>Enlace al panel <span className="font-normal text-muted">(opcional)</span>
            <input name="panelUrl" className={fieldClass} type="url" maxLength={2048} defaultValue={hosting?.panelUrl ?? ""}
              placeholder="https://panel.ejemplo.cl" />
          </label>
        </>}
        <label className={`${fieldLabel} sm:col-span-2`}>Plan de hosting
          <select className={fieldClass} value={planId} required onChange={(event) => {
            setPlanId(event.target.value);
            updateSuggestedDate(startsOn, event.target.value);
          }}>
            <option value="" disabled>Selecciona un plan</option>
            {available.map(({ id, name, active }) => <option key={id} value={id}>{name}{active ? "" : " (inactivo)"}</option>)}
          </select>
        </label>
        {editingMetadata ? <p className="text-sm text-muted sm:col-span-2">
          Período registrado del {hostingDateLabel(startsOn)} al {hostingDateLabel(endsOn)}.
        </p> : <>
          <label className={fieldLabel}>Fecha de inicio
            <input type="date" name="startsOn" className={fieldClass} required value={startsOn} min={firstRenewalDate || undefined}
              onInput={(event) => {
                const value = event.currentTarget.value;
                setStartsOn(value);
                updateSuggestedDate(value, planId);
              }} />
          </label>
          <label className={fieldLabel}>Fecha de término
            <input type="date" name="endsOn" className={fieldClass} required value={endsOn} min={endMinimum || undefined}
              onInput={(event) => {
                setEndEdited(true);
                setEndsOn(event.currentTarget.value);
              }} />
          </label>
        </>}
      </fieldset>
      {error && <p className="text-sm font-medium text-rose-700" role="alert">{error}</p>}
      <FormFooter busy={busy} onClose={onClose} disabled={!planId} submitLabel={renew ? "Guardar renovación" : "Guardar hosting"} />
    </form>
  </HostingDialog>;
}

export function HostingPlanEditor({ plan, onClose, onSaved }: {
  plan?: HostingPlanOption; onClose: () => void; onSaved: (plan: HostingPlanOption) => void;
}) {
  const { busy, error, write } = useHostingWrite();
  const newId = useRef<string | null>(null);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const price = values.get("price");
    void write<{ plan: HostingPlanOption }>({
      kind: "plan",
      id: plan?.id ?? (newId.current ??= crypto.randomUUID()),
      version: plan?.version ?? null,
      name: values.get("name"),
      durationMonths: Number(values.get("durationMonths")),
      price: price ? Number(price) : null,
      active: values.has("active"),
    }, ({ plan: saved }) => onSaved(saved));
  }

  return <HostingDialog title={plan ? "Editar plan de hosting" : "Nuevo plan de hosting"} busy={busy} onClose={onClose}>
    <form onSubmit={submit} className="space-y-4 p-4 sm:p-5">
      <fieldset disabled={busy} className="grid min-w-0 gap-4 sm:grid-cols-2">
        <label className={`${fieldLabel} sm:col-span-2`}>Nombre del plan
          <input name="name" className={fieldClass} required maxLength={100} defaultValue={plan?.name} />
        </label>
        <label className={fieldLabel}>Duración en meses
          <input name="durationMonths" type="number" className={fieldClass} required min={1} max={120} step={1}
            defaultValue={plan?.durationMonths ?? 12} />
        </label>
        <label className={fieldLabel}>Precio en CLP <span className="font-normal text-muted">(opcional)</span>
          <input name="price" type="number" className={fieldClass} min={0} max={2_147_483_647} step={1} defaultValue={plan?.price ?? ""} />
        </label>
        <label className="flex min-h-10 items-center gap-2 text-sm font-semibold sm:col-span-2">
          <input name="active" type="checkbox" defaultChecked={plan?.active ?? true} className="size-4 accent-primary" /> Plan activo
        </label>
      </fieldset>
      {error && <p className="text-sm font-medium text-rose-700" role="alert">{error}</p>}
      <FormFooter busy={busy} onClose={onClose} submitLabel="Guardar plan" />
    </form>
  </HostingDialog>;
}
