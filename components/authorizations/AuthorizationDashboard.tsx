"use client";

import { Download, FileCheck2, PenLine, Plus, Send } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { AUTHORIZATION_TEMPLATES, DEFAULT_AUTHORIZATION_COPY_EMAIL, authorizationStatusLabels, type AuthorizationDocument, type AuthorizationListItem } from "@/lib/authorizations/document";
import { AuthorizationDocumentView } from "./AuthorizationDocumentView";
import { ManualAuthorizationActions, downloadPrintableAuthorization } from "./ManualAuthorizationActions";

type ClientOption = { key: string; name: string; signerName: string; signerEmail: string };
type AgencyOption = { id: string; name: string };
const panelClass = "space-y-4 rounded-2xl border border-border bg-white p-4 shadow-sm sm:p-6";
const primaryClass = "inline-flex min-h-10 items-center justify-center gap-2 rounded-full bg-primary px-4 text-sm font-semibold text-white disabled:opacity-50";
const secondaryClass = "inline-flex min-h-10 items-center justify-center gap-2 rounded-full border border-border px-4 text-sm font-semibold hover:text-primary disabled:opacity-50";

type Props = {
  clients: ClientOption[];
  agencies: AgencyOption[];
  records: AuthorizationListItem[];
  copyOptions: { name: string; email: string }[];
  clientKey: string;
  isNew: boolean;
  selected: { id: string; document: AuthorizationDocument; copyRecipients: string[] } | null;
};

async function postAuthorization<T>(path: string, input: object): Promise<T> {
  const response = await fetch(path, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error ?? "No se pudo completar la operación.");
  return body as T;
}

export function AuthorizationDashboard({ clients, agencies, records, copyOptions, clientKey, isNew, selected }: Props) {
  const router = useRouter();
  const initialClient = clients.find(({ key }) => key === clientKey);
  const [formClientKey, setFormClientKey] = useState(initialClient?.key ?? "");
  const [signerName, setSignerName] = useState(initialClient?.signerName ?? "");
  const [signerEmail, setSignerEmail] = useState(initialClient?.signerEmail ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [manualPreparedId, setManualPreparedId] = useState<string | null>(null);
  const active = records.find(({ id }) => id === selected?.id);
  const manualPrepared = active?.manual || active?.id === manualPreparedId;
  const status = active?.status === "draft" && manualPrepared ? "manual" : active?.status;
  const awaitingFirstEmail = status === "draft" || status === "manual";
  const awaitingEmailSignature = status === "client" || status === "agency";
  const isOpen = awaitingFirstEmail || awaitingEmailSignature;
  const manualOnly = status === "manual" ||
    ((status === "signed" || status === "canceled") && active?.manual);
  const dashboardUrl = clientKey ? `/dashboard/autorizaciones?cliente=${encodeURIComponent(clientKey)}` : "/dashboard/autorizaciones";
  const addParam = (param: string) => `${dashboardUrl}${clientKey ? "&" : "?"}${param}`;

  function chooseClient(key: string) {
    const client = clients.find((option) => option.key === key);
    setFormClientKey(key);
    setSignerName(client?.signerName ?? "");
    setSignerEmail(client?.signerEmail ?? "");
  }

  async function createDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const form = new FormData(event.currentTarget);
      const fields = { ...Object.fromEntries(form), copyRecipients: form.getAll("copyRecipients") };
      const { id } = await postAuthorization<{ id: string }>("/api/autorizaciones", fields);
      router.push(addParam(`documento=${encodeURIComponent(id)}`));
      router.refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "No se pudo crear el borrador.");
    } finally {
      setBusy(false);
    }
  }

  async function runAction(id: string, action: "send" | "manual" | "cancel" | "receipts" | "request-copy", success: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const result = await postAuthorization<{ copyPending?: boolean }>(`/api/autorizaciones/${encodeURIComponent(id)}`, { action });
      if (action === "manual") {
        setManualPreparedId(id);
        await downloadPrintableAuthorization(id);
      }
      setMessage(result.copyPending ? "Enlace enviado. La copia para el equipo quedó pendiente." : success);
      setConfirmCancel(false);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "No se pudo completar la operación.");
    } finally {
      setBusy(false);
      router.refresh();
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold tracking-tight">Autorizaciones</h1>
        {!isNew && <Link href={addParam("nuevo=1")} className={primaryClass}><Plus size={16} aria-hidden="true" /> Nueva autorización</Link>}
      </header>
      {isNew && (
        <section className={panelClass}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">Nueva autorización</h2>
            <Link href={dashboardUrl} className="text-sm font-semibold text-primary">Volver</Link>
          </div>
          <form onSubmit={createDraft} className="grid gap-4 sm:grid-cols-2">
            <label className="grid gap-1 text-sm font-medium">
              Cliente
              <select className="dashboard-field" name="clientKey" required value={formClientKey} onChange={(event) => chooseClient(event.target.value)}>
                <option value="">Selecciona un cliente</option>
                {clients.map(({ key, name }) => <option key={key} value={key}>{name}</option>)}
              </select>
            </label>
            <label className="grid gap-1 text-sm font-medium">
              Agencia
              <select className="dashboard-field" name="agencyId" required defaultValue="">
                <option value="">Selecciona una agencia</option>
                {agencies.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
              </select>
            </label>
            <label className="grid gap-1 text-sm font-medium">
              Plantilla
              <select className="dashboard-field" name="template" required>
                {AUTHORIZATION_TEMPLATES.map(({ id, version, title }) => {
                  const key = `${id}:${version}`;
                  return <option key={key} value={key}>{title} · v{version} vigente</option>;
                })}
              </select>
            </label>
            <label className="grid gap-1 text-sm font-medium">
              Proyecto
              <input className="dashboard-field" name="project" required maxLength={160} />
            </label>
            <label className="grid gap-1 text-sm font-medium">
              Nombre del firmante del cliente
              <input className="dashboard-field" name="signerName" required maxLength={120} value={signerName} onChange={(event) => setSignerName(event.target.value)} />
            </label>
            <label className="grid gap-1 text-sm font-medium">
              <span>Correo del firmante <span className="font-normal text-muted">(solo para firma por correo)</span></span>
              <input className="dashboard-field" type="email" name="signerEmail" maxLength={191} value={signerEmail} onChange={(event) => setSignerEmail(event.target.value)} />
            </label>
            <fieldset className="min-w-0 sm:col-span-2">
              <legend className="text-sm font-semibold">Enviar copia a ejecutivos <span className="font-normal text-muted">(opcional)</span></legend>
              <div className="mt-1 grid max-h-40 gap-1 overflow-y-auto rounded-xl border border-border p-2 sm:grid-cols-2">
                {copyOptions.map(({ name, email }) => (
                  <label key={email} className="flex min-w-0 items-start gap-2 rounded-lg px-2 py-1.5 text-sm">
                    <input type="checkbox" name="copyRecipients" value={email} defaultChecked={email === DEFAULT_AUTHORIZATION_COPY_EMAIL}
                      className="mt-1 shrink-0 accent-primary" />
                    <span className="min-w-0 break-all">
                      {name && <span className="block font-medium">{name}</span>}
                      <span className={name ? "text-muted" : undefined}>{email}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="flex justify-end sm:col-span-2">
              <button type="submit" className={primaryClass} disabled={busy}>{busy ? "Guardando…" : "Revisar autorización"}</button>
            </div>
          </form>
        </section>
      )}
      {active && selected && status && (
        <section className={panelClass}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm font-semibold text-primary">{authorizationStatusLabels[status]}</p>
            <Link href={dashboardUrl} className="text-sm font-semibold text-primary">Cerrar detalle</Link>
          </div>
          <AuthorizationDocumentView document={selected.document} manual={manualOnly} />
          {active.hasClientEmail && (isOpen || !manualOnly) && selected.copyRecipients.length > 0 && (
            <p className="break-words text-sm text-muted">Destinatarios de la copia por correo · {selected.copyRecipients.join(", ")}.</p>
          )}
          {active.deliveryPending && <p role="status" className="text-sm text-amber-800">Hay un correo pendiente de envío.</p>}
          {isOpen && manualPrepared && <ManualAuthorizationActions key={active.id} id={active.id} awaitingEmailSignature={awaitingEmailSignature} />}
          {(isOpen || status === "signed" || active.copyPending) && (
            <div className="space-y-2 border-t border-border pt-4">
              <div className="flex flex-wrap items-center gap-2">
                {active.copyPending && <button type="button" disabled={busy} className={secondaryClass}
                  onClick={() => void runAction(active.id, "request-copy", "Copia para el equipo enviada.")}>Reintentar copia al equipo</button>}
                {status === "signed" && <>
                  <a href={`/api/autorizaciones/${active.id}/pdf`} download={active.manual || undefined} className={primaryClass}><Download size={16} aria-hidden="true" /> Descargar PDF firmado</a>
                  {active.deliveryPending && <button type="button" disabled={busy} className={secondaryClass}
                    onClick={() => void runAction(active.id, "receipts", "Copias enviadas.")}>Enviar copias pendientes</button>}
                </>}
                {isOpen && <button type="button" disabled={busy || (awaitingFirstEmail && !active.hasClientEmail)} className={primaryClass}
                  onClick={() => void runAction(active.id, "send", "Enlace enviado.")}>
                  <Send size={16} aria-hidden="true" />
                  {awaitingFirstEmail ? "Enviar al cliente" : status === "client" ? "Reenviar al cliente" : "Enviar a Andrea"}
                </button>}
                {isOpen && <button type="button" disabled={busy} className={secondaryClass}
                  onClick={() => void runAction(active.id, "manual", "PDF listo para la firma del cliente.")}>
                  <PenLine size={16} aria-hidden="true" /> Firmar manualmente
                </button>}
                {isOpen && !confirmCancel && <button type="button" disabled={busy} className={secondaryClass} onClick={() => setConfirmCancel(true)}>Anular</button>}
                {isOpen && confirmCancel && <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Confirmar anulación">
                  <p className="text-sm text-muted">Se cerrará la solicitud de firma.</p>
                  <button type="button" disabled={busy} className={secondaryClass} onClick={() => setConfirmCancel(false)}>Volver</button>
                  <button type="button" disabled={busy} className={secondaryClass} onClick={() => void runAction(active.id, "cancel", "Autorización anulada.")}>Confirmar anulación</button>
                </div>}
              </div>
              {awaitingFirstEmail && !active.hasClientEmail && <p className="text-sm text-muted">La firma por correo requiere el correo del firmante.</p>}
            </div>
          )}
        </section>
      )}
      {error && <p role="alert" className="text-sm font-medium text-rose-700">{error}</p>}
      {message && <p role="status" className="text-sm font-medium text-emerald-700">{message}</p>}
      <section className={panelClass}>
        <h2 className="text-lg font-semibold">Documentos</h2>
        {records.length === 0 && <p className="text-sm text-muted">Todavía no hay autorizaciones.</p>}
        <ul className="divide-y divide-border">
          {records.map((record) => (
            <li key={record.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <Link href={addParam(`documento=${record.id}`)} className="flex items-center gap-3 text-sm hover:text-primary">
                <FileCheck2 size={18} className="shrink-0 text-primary" aria-hidden="true" />
                <div><p className="font-semibold">{record.project}</p><p className="text-muted">{record.clientName} · {record.agency}</p></div>
              </Link>
              <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold">{authorizationStatusLabels[record.status]}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
