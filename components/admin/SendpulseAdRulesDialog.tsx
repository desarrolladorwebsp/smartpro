"use client";

import { Plus, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { ClientServiceIcons } from "@/components/admin/ClientServiceInterests";
import { DashboardFormActions, DashboardFormField, DashboardFormFooter, dashboardFieldClassName } from "@/components/admin/dashboard-form";
import { CLIENT_SERVICE_INTERESTS, CLIENT_SERVICE_INTEREST_KEYS, type ClientServiceInterest } from "@/lib/clients/service-interests";
import type { ClientAssignedExecutive } from "@/lib/clients/types";
import type { SendpulseAdRule } from "@/lib/sendpulse/ad-rules";

const endpoint = "/api/clients/sendpulse-ad-rules";
const emptyRule: SendpulseAdRule = {
  adId: "", title: "", executiveEmail: null, serviceInterests: [], active: true,
};

export function SendpulseAdRulesDialog({ executives, onClose }: {
  executives: ClientAssignedExecutive[];
  onClose: () => void;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [rules, setRules] = useState<SendpulseAdRule[] | null>(null);
  const [draft, setDraft] = useState<SendpulseAdRule | null>(null);
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    async function loadRules() {
      try {
        const response = await fetch(endpoint, { signal: controller.signal });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error);
        setRules(body.rules);
      } catch (error) {
        if (!controller.signal.aborted) setError(error instanceof Error ? error.message : "No se pudieron cargar las reglas.");
      }
    }
    void loadRules();
    return () => controller.abort();
  }, [reload]);

  function edit(rule: SendpulseAdRule, isNew = false) {
    setCreating(isNew);
    setDraft({ ...rule, active: rule.active || !rule.executiveEmail });
    setError("");
    setSaved("");
  }

  function cancelEdit() {
    setDraft(null);
    setError("");
  }

  function toggleService(service: ClientServiceInterest) {
    setDraft((current) => current && ({
      ...current,
      serviceInterests: current.serviceInterests.includes(service)
        ? current.serviceInterests.filter((value) => value !== service)
        : [...current.serviceInterests, service],
    }));
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || saving) return;
    setSaving(true);
    setError("");
    try {
      const response = await fetch(endpoint, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...draft, create: creating }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error);
      const rule: SendpulseAdRule = body.rule;
      setRules((current) => [...(current ?? []).filter(({ adId }) => adId !== rule.adId), rule]);
      setSaved("Regla guardada.");
      setDraft(null);
    } catch (error) {
      setError(error instanceof Error ? error.message : "No se pudo guardar la regla.");
    } finally {
      setSaving(false);
    }
  }

  const hasUnavailableExecutive = draft?.executiveEmail && !executives.some(({ email }) => email.toLowerCase() === draft.executiveEmail);
  const sortedRules = [...(rules ?? [])].sort((a, b) =>
    Number(Boolean(a.executiveEmail)) - Number(Boolean(b.executiveEmail)) || a.title.localeCompare(b.title, "es") || a.adId.localeCompare(b.adId),
  );

  return <dialog ref={dialog} aria-labelledby={id} onCancel={(event) => {
    event.preventDefault();
    if (!saving) onClose();
  }} className="fixed inset-0 m-auto max-h-[min(92dvh,48rem)] w-[calc(100%-1.5rem)] max-w-2xl overflow-hidden rounded-[22px] border border-border bg-white text-foreground shadow-xl backdrop:bg-black/40">
    <div className="flex max-h-[min(92dvh,48rem)] flex-col">
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-4 py-3">
        <h2 id={id} className="text-xl font-bold">Anuncios de SendPulse</h2>
        <button type="button" autoFocus aria-label="Cerrar" disabled={saving} onClick={onClose}
          className="grid size-9 place-items-center rounded-xl border border-border text-muted hover:bg-soft-background">
          <X size={16} aria-hidden="true" />
        </button>
      </header>

      {draft ? <form onSubmit={save} className="flex min-h-0 flex-col">
        <fieldset disabled={saving} className="min-h-0 space-y-3 overflow-y-auto p-4">
          <legend className="sr-only">{creating ? "Registrar anuncio" : "Configurar anuncio"}</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <DashboardFormField label="ID del anuncio" htmlFor={id + "-ad"}>
              <input id={id + "-ad"} className={dashboardFieldClassName} inputMode="numeric" pattern="[0-9]{8,32}" required
                readOnly={!creating} value={draft.adId} onChange={(event) => setDraft({ ...draft, adId: event.target.value })} />
            </DashboardFormField>
            <DashboardFormField label="Nombre del anuncio" htmlFor={id + "-name"}>
              <input id={id + "-name"} className={dashboardFieldClassName} maxLength={160}
                value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} />
            </DashboardFormField>
          </div>
          <DashboardFormField label="Ejecutiva responsable" htmlFor={id + "-executive"}>
            <select id={id + "-executive"} className={dashboardFieldClassName} required
              value={draft.executiveEmail ?? ""} onChange={(event) => setDraft({ ...draft, executiveEmail: event.target.value })}>
              <option value="">Selecciona una cuenta</option>
              {hasUnavailableExecutive && <option value={draft.executiveEmail!}>{draft.executiveEmail} (no disponible)</option>}
              {executives.map(({ id, email, firstName, lastName }) =>
                <option key={id} value={email.toLowerCase()}>{[firstName, lastName].filter(Boolean).join(" ")} · {email}</option>)}
            </select>
          </DashboardFormField>
          <fieldset className="grid gap-2 sm:grid-cols-2">
            <legend className="mb-2 text-sm font-semibold">Servicios e íconos de la ficha</legend>
            {CLIENT_SERVICE_INTEREST_KEYS.map((service) => <label key={service} className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 accent-primary" checked={draft.serviceInterests.includes(service)} onChange={() => toggleService(service)} />
              <ClientServiceIcons services={[service]} descriptionId={id + "-" + service} />
              {CLIENT_SERVICE_INTERESTS[service]}
            </label>)}
          </fieldset>
          <label className="flex items-center gap-2 border-t border-border pt-3 text-sm font-semibold">
            <input type="checkbox" className="size-4 accent-primary" checked={draft.active}
              onChange={(event) => setDraft({ ...draft, active: event.target.checked })} />
            Regla activa
          </label>
        </fieldset>
        <DashboardFormFooter error={error}>
          <DashboardFormActions isSaving={saving} onCancel={cancelEdit} submitLabel="Guardar regla" />
        </DashboardFormFooter>
      </form> : <div className="min-h-0 space-y-3 overflow-y-auto p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="max-w-sm text-sm text-muted">Los anuncios pendientes y pausados usan el reparto alternado.</p>
          {rules && <button type="button" onClick={() => edit(emptyRule, true)}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-border px-3 text-sm font-semibold text-primary hover:bg-primary/10">
            <Plus size={15} aria-hidden="true" /> Registrar anuncio
          </button>}
        </div>
        {error && <p role="alert" className="text-sm text-red-700">{error} <button type="button" className="font-semibold underline"
          onClick={() => { setError(""); setReload((count) => count + 1); }}>Reintentar</button></p>}
        {saved && <p role="status" className="text-sm text-emerald-700">{saved}</p>}
        {!rules && !error && <p role="status" className="text-sm text-muted">Cargando anuncios…</p>}
        {rules?.length === 0 && <p className="text-sm text-muted">Todavía no hay anuncios registrados.</p>}
        <ul className="space-y-2">
          {sortedRules.map((rule) => <li key={rule.adId} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border p-3">
            <div className="min-w-0 flex-1">
              <p className="break-words text-sm font-semibold">{rule.title || "Anuncio sin nombre"}</p>
              <p className="break-words text-xs text-muted">{rule.adId}{rule.executiveEmail && " · " + rule.executiveEmail}</p>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <span className={rule.active ? "text-xs font-semibold text-emerald-700" : "text-xs font-semibold text-muted"}>
                  {rule.active ? "Activa" : rule.executiveEmail ? "Pausada" : "Pendiente"}
                </span>
                <span aria-describedby={id + "-" + rule.adId} className="inline-flex">
                  <ClientServiceIcons services={rule.serviceInterests} descriptionId={id + "-" + rule.adId} />
                </span>
              </div>
            </div>
            <button type="button" onClick={() => edit(rule)} aria-label={"Configurar " + (rule.title || rule.adId)}
              className="min-h-9 rounded-xl border border-border px-3 text-sm font-semibold hover:bg-soft-background">
              Configurar
            </button>
          </li>)}
        </ul>
      </div>}
    </div>
  </dialog>;
}
