"use client";

import { Check, ChevronLeft, FilePlus, Link2, PackagePlus, Send, Trash2 } from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { ConfirmActionModal } from "@/components/admin/ConfirmActionModal";
import {
  DashboardFormField,
  DashboardFormFooter,
  DashboardFormModal,
  DashboardFormSection,
  dashboardFieldClassName,
  dashboardTextareaClassName,
} from "@/components/admin/dashboard-form";
import {
  PROJECT_DELIVERY_MAX_FILES,
  PROJECT_DELIVERY_MAX_UPLOAD_BYTES,
  PROJECT_DELIVERY_SUPPORT_EMAIL,
  type ProjectDeliveryAfterSalesInput,
  type ProjectDeliveryDashboard,
  type ProjectDeliveryItem,
  type ProjectDeliveryRecord,
  type ProjectDeliveryResource,
} from "@/lib/project-deliveries/types";

const actions = {
  primary: "inline-flex min-h-10 items-center justify-center gap-2 rounded-full bg-primary px-4 text-sm font-semibold text-white hover:bg-primary-hover disabled:opacity-60",
  secondary: "inline-flex min-h-10 items-center justify-center gap-2 rounded-full border border-border px-4 text-sm font-semibold text-primary hover:bg-primary/5 disabled:opacity-60",
};

const statusDetails = {
  PENDING: { label: "Por entregar", color: "bg-slate-100 text-slate-700" },
  AWAITING_RECEIPT: { label: "Entregado · por confirmar", color: "bg-amber-100 text-amber-900" },
  RECEIVED: { label: "Recepción confirmada", color: "bg-emerald-100 text-emerald-800" },
};

const dateFormat = new Intl.DateTimeFormat("es-CL", {
  dateStyle: "medium", timeStyle: "short", timeZone: "America/Santiago",
});

const maxResources = 10;
const supportedFiles = ".pdf,.jpg,.jpeg,.png,.webp";

type Draft = {
  itemIds: string[];
  recipientName: string;
  recipientEmail: string;
  notes: string;
  resources: ProjectDeliveryResource[];
  afterSales: ProjectDeliveryAfterSalesInput | null;
};
type ResourceDraft = ProjectDeliveryResource & { clientId: string };
type SubmitResult = { deliveryId?: string; status?: "sent" | "skipped" | "failed"; message?: string; error?: string };

function isPending(item: ProjectDeliveryItem) {
  return item.status === "PENDING" && !item.deliveryId;
}

function displayItem(item: Pick<ProjectDeliveryItem, "name" | "quantity">) {
  return item.quantity > 1 ? `${item.name} × ${item.quantity}` : item.name;
}

function formattedDate(value: string) {
  return dateFormat.format(new Date(value));
}

function DeliveryReview({ draft, items, files }: { draft: Draft; items: ProjectDeliveryItem[]; files: File[] }) {
  return (
    <div className="space-y-4 text-sm">
      <div>
        <h3 className="font-semibold">Destinatario</h3>
        <p className="break-words text-muted">{draft.recipientName} · {draft.recipientEmail}</p>
      </div>
      <div>
        <h3 className="font-semibold">Servicios incluidos</h3>
        <ul className="mt-1 list-disc space-y-1 pl-5 text-muted">
          {items.map((item) => <li key={item.id}>{displayItem(item)}</li>)}
        </ul>
      </div>
      {draft.notes && <p className="whitespace-pre-wrap break-words rounded-xl bg-slate-50 p-3">{draft.notes}</p>}
      {(draft.resources.length > 0 || files.length > 0) && (
        <div>
          <h3 className="font-semibold">Material de la entrega</h3>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-muted">
            {draft.resources.map((resource, index) => (
              <li key={index} className="break-words">{resource.label} <span className="break-all">· {resource.url}</span></li>
            ))}
            {files.map((file, index) => <li key={index} className="break-words">{file.name}</li>)}
          </ul>
        </div>
      )}
      {draft.afterSales && (
        <div>
          <h3 className="font-semibold">Postventa</h3>
          <p className="whitespace-pre-wrap break-words text-muted">{draft.afterSales.scope}</p>
          <p className="break-words text-muted">{draft.afterSales.term} ·{" "}
            <a href={`mailto:${PROJECT_DELIVERY_SUPPORT_EMAIL}`} className="text-primary hover:underline">
              {PROJECT_DELIVERY_SUPPORT_EMAIL}
            </a>
          </p>
        </div>
      )}
      <p className="border-t border-border pt-3 text-xs text-muted">Se enviará un recordatorio semanal hasta que el cliente confirme la recepción.</p>
    </div>
  );
}

function DeliveryEditor({ dashboard, endpoint, onClose, onSaved }: {
  dashboard: ProjectDeliveryDashboard;
  endpoint: string;
  onClose: () => void;
  onSaved: (result: SubmitResult) => void;
}) {
  const fieldsId = useId();
  const formTop = useRef<HTMLSpanElement>(null);
  const [recipientName, setRecipientName] = useState(dashboard.recipient.name);
  const [recipientEmail, setRecipientEmail] = useState(dashboard.recipient.email);
  const [notes, setNotes] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [resources, setResources] = useState<ResourceDraft[]>([]);
  const [afterSales, setAfterSales] = useState<ProjectDeliveryAfterSalesInput | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [fileError, setFileError] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);

  const pendingItems = dashboard.items.filter(isPending);
  const allSelected = pendingItems.length > 0 && selectedIds.length === pendingItems.length;

  useEffect(() => {
    formTop.current?.focus();
  }, [draft]);

  function updateResource(clientId: string, patch: Partial<ProjectDeliveryResource>) {
    setResources((current) => current.map((resource) => resource.clientId === clientId ? { ...resource, ...patch } : resource));
  }

  function selectFiles(input: HTMLInputElement) {
    const selected = Array.from(input.files ?? []);
    input.value = "";
    if (!selected.length) return;
    if (selected.some((file) => !/\.(pdf|jpe?g|png|webp)$/i.test(file.name))) {
      setFileError("Adjunta archivos en PDF, JPG, PNG o WebP.");
      return;
    }
    const nextFiles = [...files, ...selected];
    if (nextFiles.length > PROJECT_DELIVERY_MAX_FILES || nextFiles.reduce((bytes, file) => bytes + file.size, 0) > PROJECT_DELIVERY_MAX_UPLOAD_BYTES) {
      setFileError("Puedes adjuntar hasta 3 archivos. El total debe ser de 4 MB o menos.");
      return;
    }
    setFiles(nextFiles);
    setFileError("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    setError("");
    if (!draft) {
      if (!selectedIds.length) {
        setError("Selecciona al menos un servicio para entregar.");
        return;
      }
      if (!recipientName.trim() || !recipientEmail.trim()) {
        setError("Completa el nombre y el correo del destinatario.");
        return;
      }
      if (resources.some((resource) => !resource.label.trim() || !resource.url.trim().startsWith("https://"))) {
        setError("Agrega un nombre y una dirección HTTPS a cada enlace.");
        return;
      }
      if (afterSales && (!afterSales.scope.trim() || !afterSales.term.trim())) {
        setError("Completa el alcance y el plazo de la postventa.");
        return;
      }
      setDraft({
        itemIds: selectedIds,
        recipientName: recipientName.trim(),
        recipientEmail: recipientEmail.trim(),
        notes: notes.trim(),
        resources: resources.map(({ kind, label, url }) => ({ kind, label: label.trim(), url: url.trim() })),
        afterSales: afterSales ? { scope: afterSales.scope.trim(), term: afterSales.term.trim() } : null,
      });
      return;
    }

    setSending(true);
    try {
      const formData = new FormData();
      formData.set("data", JSON.stringify(draft));
      files.forEach((file) => formData.append("files", file));
      const response = await fetch(endpoint, { method: "POST", body: formData });
      const result: SubmitResult = await response.json().catch(() => ({}));
      if (!response.ok && !result.deliveryId) {
        throw new Error(result.error ?? "No se pudo enviar la entrega.");
      }
      onSaved(result);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo enviar la entrega.");
    } finally {
      setSending(false);
    }
  }

  return (
    <DashboardFormModal eyebrow="Entregas" title={draft ? "Revisar entrega" : "Nueva entrega"} wide onClose={() => {
      if (!sending) onClose();
    }}>
      <form className="flex min-h-0 flex-col" onSubmit={(event) => void submit(event)} onKeyDown={(event) => {
        if (event.key === "Escape" && !sending) onClose();
      }}>
        <div className="min-h-0 space-y-5 overflow-y-auto p-4 sm:p-5">
          <span ref={formTop} className="sr-only" tabIndex={-1}>{draft ? "Revisión de la entrega" : "Preparar entrega"}</span>
          {draft ? (
            <DeliveryReview draft={draft} items={pendingItems.filter((item) => draft.itemIds.includes(item.id))} files={files} />
          ) : (
            <>
              <DashboardFormSection icon={PackagePlus} title="Servicios para entregar">
                <button type="button" className="text-sm font-medium text-primary hover:underline" onClick={() => {
                  setSelectedIds(allSelected ? [] : pendingItems.map(({ id }) => id));
                }}>{allSelected ? "Quitar selección" : "Seleccionar todos los pendientes"}</button>
                <fieldset className="space-y-1">
                  <legend className="sr-only">Seleccionar servicios para entregar</legend>
                  {pendingItems.map((item) => (
                    <label key={item.id} className="flex min-h-10 items-center gap-2 rounded-lg border border-border px-3 text-sm">
                      <input type="checkbox" className="size-4 shrink-0 accent-primary" checked={selectedIds.includes(item.id)}
                        onChange={(event) => {
                          const checked = event.currentTarget.checked;
                          setSelectedIds((current) => checked ? [...current, item.id] : current.filter((id) => id !== item.id));
                        }} />
                      <span className="min-w-0 break-words">{displayItem(item)}</span>
                    </label>
                  ))}
                </fieldset>
              </DashboardFormSection>
              <div className="grid gap-3 sm:grid-cols-2">
                <DashboardFormField label="Nombre del destinatario" htmlFor={`${fieldsId}-name`}>
                  <input id={`${fieldsId}-name`} className={dashboardFieldClassName} required maxLength={191} value={recipientName}
                    onChange={(event) => setRecipientName(event.target.value)} />
                </DashboardFormField>
                <DashboardFormField label="Correo del destinatario" htmlFor={`${fieldsId}-email`}>
                  <input id={`${fieldsId}-email`} className={`${dashboardFieldClassName} read-only:bg-slate-50`} type="email" required maxLength={191}
                    readOnly={Boolean(dashboard.recipient.email)} value={recipientEmail} onChange={(event) => setRecipientEmail(event.target.value)} />
                </DashboardFormField>
              </div>
              <DashboardFormField label="Nota para el cliente (opcional)" htmlFor={`${fieldsId}-notes`}>
                <textarea id={`${fieldsId}-notes`} className={dashboardTextareaClassName} rows={3} maxLength={3000} value={notes}
                  onChange={(event) => setNotes(event.target.value)} />
              </DashboardFormField>
              <DashboardFormSection icon={Link2} title="Enlaces y accesos">
                {resources.map((resource) => (
                  <div key={resource.clientId} className="grid gap-2 rounded-xl border border-border p-3 sm:grid-cols-[10rem_1fr_auto]">
                    <DashboardFormField label="Tipo" htmlFor={`${resource.clientId}-kind`}>
                      <select id={`${resource.clientId}-kind`} className={dashboardFieldClassName} value={resource.kind} onChange={(event) => {
                        updateResource(resource.clientId, { kind: event.target.value === "ACCESS" ? "ACCESS" : "LINK" });
                      }}>
                        <option value="LINK">Enlace</option>
                        <option value="ACCESS">Invitación de acceso</option>
                      </select>
                    </DashboardFormField>
                    <DashboardFormField label="Nombre" htmlFor={`${resource.clientId}-label`}>
                      <input id={`${resource.clientId}-label`} className={dashboardFieldClassName} maxLength={120} required value={resource.label}
                        onChange={(event) => updateResource(resource.clientId, { label: event.target.value })} />
                    </DashboardFormField>
                    <button type="button" aria-label={`Quitar ${resource.label || "enlace"}`} className="self-end rounded-lg p-2 text-muted hover:bg-slate-50"
                      onClick={() => setResources((current) => current.filter(({ clientId }) => clientId !== resource.clientId))}>
                      <Trash2 size={16} aria-hidden="true" />
                    </button>
                    <DashboardFormField label="Dirección HTTPS" htmlFor={`${resource.clientId}-url`} className="sm:col-span-3">
                      <input id={`${resource.clientId}-url`} className={dashboardFieldClassName} type="url" maxLength={2048}
                        placeholder="https://" required value={resource.url} onChange={(event) => updateResource(resource.clientId, { url: event.target.value })} />
                    </DashboardFormField>
                    {resource.kind === "ACCESS" && <p className="text-xs text-muted sm:col-span-3">Usa una invitación de acceso de la plataforma.</p>}
                  </div>
                ))}
                {resources.length < maxResources && <button type="button" className={actions.secondary} onClick={() => {
                  setResources((current) => [...current, { clientId: crypto.randomUUID(), kind: "LINK", label: "", url: "" }]);
                }}><Link2 size={15} aria-hidden="true" /> Agregar enlace o acceso</button>}
              </DashboardFormSection>
              <DashboardFormSection icon={FilePlus} title="Documentos">
                <DashboardFormField label="Adjuntar archivos" htmlFor={`${fieldsId}-files`} error={fileError}>
                  <input id={`${fieldsId}-files`} className={dashboardFieldClassName} type="file" accept={supportedFiles} multiple
                    onChange={(event) => selectFiles(event.currentTarget)} />
                </DashboardFormField>
                <p className="text-xs text-muted">PDF, JPG, PNG o WebP. Hasta 3 archivos, 4 MB en total.</p>
                {files.length > 0 && <ul className="space-y-1 text-sm text-muted">
                  {files.map((file, index) => (
                    <li key={index} className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3">
                      <span className="min-w-0 break-words">{file.name}</span>
                      <button type="button" className="inline-flex min-h-9 shrink-0 items-center rounded-md px-2 hover:text-primary"
                        aria-label={`Quitar ${file.name}`} onClick={() => {
                          setFiles((current) => current.filter((_, fileIndex) => fileIndex !== index));
                          setFileError("");
                        }}>
                        <Trash2 size={16} aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>}
              </DashboardFormSection>
              <label className="flex min-h-10 items-center gap-2 text-sm font-semibold">
                <input type="checkbox" className="size-4 accent-primary" checked={Boolean(afterSales)}
                  onChange={(event) => setAfterSales(event.currentTarget.checked ? { scope: "", term: "" } : null)} />
                Incluir postventa
              </label>
              {afterSales && <div className="grid gap-3">
                <DashboardFormField label="Alcance de la postventa" htmlFor={`${fieldsId}-scope`}>
                  <textarea id={`${fieldsId}-scope`} className={dashboardTextareaClassName} required maxLength={750} value={afterSales.scope}
                    onChange={(event) => setAfterSales({ ...afterSales, scope: event.target.value })} />
                </DashboardFormField>
                <DashboardFormField label="Plazo" htmlFor={`${fieldsId}-term`}>
                  <input id={`${fieldsId}-term`} className={dashboardFieldClassName} required maxLength={191} value={afterSales.term}
                    onChange={(event) => setAfterSales({ ...afterSales, term: event.target.value })} />
                </DashboardFormField>
              </div>}
            </>
          )}
        </div>
        <DashboardFormFooter error={error}>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className={actions.secondary} disabled={sending} onClick={() => {
              if (draft) {
                setError("");
                setDraft(null);
              } else onClose();
            }}>{draft ? <><ChevronLeft size={16} aria-hidden="true" /> Editar entrega</> : "Cancelar"}</button>
            <button type="submit" className={actions.primary} disabled={sending || (!draft && selectedIds.length === 0)}>
              {draft && <Send size={15} aria-hidden="true" />}
              {sending ? "Enviando…" : draft ? "Enviar entrega" : "Revisar entrega"}
            </button>
          </div>
        </DashboardFormFooter>
      </form>
    </DashboardFormModal>
  );
}

export function SaleProjectDeliveries({ saleId }: { saleId: string }) {
  const headingId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const [dashboard, setDashboard] = useState<ProjectDeliveryDashboard | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [version, setVersion] = useState(0);
  const [editorOpen, setEditorOpen] = useState(false);
  const [resend, setResend] = useState<ProjectDeliveryRecord | null>(null);
  const [resending, setResending] = useState(false);
  const endpoint = `/api/sales/${encodeURIComponent(saleId)}/deliveries`;

  useEffect(() => {
    const controller = new AbortController();
    void fetch(endpoint, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (response.status === 404) {
          if (!controller.signal.aborted) setUnavailable(true);
          return;
        }
        if (!response.ok) {
          const result = await response.json().catch(() => ({}));
          throw new Error(result.error ?? "No se pudieron cargar las entregas.");
        }
        const data: ProjectDeliveryDashboard = await response.json();
        if (!controller.signal.aborted) {
          setDashboard(data);
          setLoadError("");
          setUnavailable(false);
        }
      })
      .catch((cause) => {
        if (!controller.signal.aborted) setLoadError(cause instanceof Error ? cause.message : "No se pudieron cargar las entregas.");
      });
    return () => controller.abort();
  }, [endpoint, version]);

  function closeEditor() {
    setEditorOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }

  function deliverySaved(result: SubmitResult) {
    setMessage(result.error ? "" : result.message ?? "Entrega enviada. Queda pendiente la confirmación del cliente.");
    setError(result.error ?? "");
    closeEditor();
    setVersion((current) => current + 1);
  }

  async function resendDelivery(record: ProjectDeliveryRecord) {
    setResending(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "resend", deliveryId: record.id }),
      });
      const result: SubmitResult = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error ?? "No se pudo reenviar la entrega.");
      setMessage(result.message ?? "Aviso de entrega reenviado.");
      setResend(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo reenviar la entrega.");
    } finally {
      setVersion((current) => current + 1);
      setResending(false);
    }
  }

  if (unavailable) return null;
  const canCreate = dashboard?.canManage && dashboard.items.some(isPending);
  const receivedCount = dashboard?.items.filter(({ status }) => status === "RECEIVED").length ?? 0;

  return (
    <section id="entregas" className="scroll-mt-24 space-y-4 rounded-[24px] border border-border bg-white p-5 shadow-[0_18px_46px_rgba(16,16,36,0.04)] sm:p-6" aria-labelledby={headingId}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id={headingId} className="text-lg font-bold">Entregas</h2>
          {dashboard && <p className="text-sm text-muted">{receivedCount} de {dashboard.items.length} servicios recibidos</p>}
        </div>
        {canCreate && <button type="button" ref={trigger} className={actions.primary} onClick={() => {
          setError("");
          setMessage("");
          setEditorOpen(true);
        }}><PackagePlus size={17} aria-hidden="true" /> Notificar entrega</button>}
      </div>
      {!dashboard && !loadError && <p className="text-sm text-muted" role="status">Cargando entregas…</p>}
      {loadError && (
        <div className="space-y-2">
          <p className="text-sm text-rose-700" role="alert">{loadError}</p>
          <button type="button" className={actions.secondary} onClick={() => setVersion((current) => current + 1)}>Volver a cargar</button>
        </div>
      )}
      {dashboard && <>
        {dashboard.items.length > 0 && <ul className="divide-y divide-border rounded-xl border border-border">
          {dashboard.items.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm">
              <span className="min-w-0 break-words font-medium">{displayItem(item)}</span>
              <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${statusDetails[item.status].color}`}>
                {item.status === "RECEIVED" && <Check size={13} aria-hidden="true" />}
                {statusDetails[item.status].label}
              </span>
            </li>
          ))}
        </ul>}
        {dashboard.deliveries.length > 0 && (
          <div>
            <h3 className="text-sm font-semibold">Historial de entregas</h3>
            <ul className="mt-2 space-y-2">
              {dashboard.deliveries.map((record) => (
                <li key={record.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-slate-50/70 p-3 text-sm">
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="break-words font-semibold">{record.items.map(displayItem).join(", ")}</p>
                    <p className="break-all text-xs text-muted">{record.recipientEmail}</p>
                    {record.lastSentAt && <p className="text-xs text-muted">Último aviso <time dateTime={record.lastSentAt}>{formattedDate(record.lastSentAt)}</time></p>}
                    {record.receivedAt && <p className="text-xs font-medium text-emerald-800">Recepción confirmada <time dateTime={record.receivedAt}>{formattedDate(record.receivedAt)}</time></p>}
                    {record.lastError && !record.receivedAt && <p className="text-xs text-rose-700">{record.lastError}</p>}
                    {!record.sentAt && !record.lastError && <p className="text-xs text-muted">Envío pendiente</p>}
                  </div>
                  {dashboard.canManage && !record.receivedAt && (
                    <button type="button" className={actions.secondary} onClick={() => {
                      setError("");
                      setResend(record);
                    }}>{record.sentAt ? "Reenviar aviso" : "Reintentar envío"}</button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </>}
      {message && <p role="status" className="text-sm text-emerald-800">{message}</p>}
      {error && !resend && <p role="alert" className="text-sm text-rose-700">{error}</p>}
      {editorOpen && dashboard && <DeliveryEditor dashboard={dashboard} endpoint={endpoint} onClose={closeEditor} onSaved={deliverySaved} />}
      {resend && <ConfirmActionModal open title={resend.sentAt ? "Reenviar aviso de entrega" : "Reintentar envío de entrega"}
        description={`El aviso se enviará a ${resend.recipientEmail}.`}
        confirmLabel={resend.sentAt ? "Reenviar aviso" : "Reintentar envío"} busyLabel="Enviando…" isBusy={resending} error={error}
        onConfirm={() => void resendDelivery(resend)} onCancel={() => {
          setResend(null);
          setError("");
        }} />}
    </section>
  );
}
