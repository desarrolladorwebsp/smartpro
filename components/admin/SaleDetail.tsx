"use client";

import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useState, type KeyboardEvent, type ReactNode } from "react";

import { DashboardPageHeader } from "@/components/admin/DashboardPageHeader";
import { DashboardSuccessToast } from "@/components/admin/DashboardSuccessToast";
import { formatCollectionDate, SaleCollectionDialog, SaleCollectionDues } from "@/components/admin/SaleCollectionDialog";
import { SaleCollectionEmailReminders } from "@/components/admin/SaleCollectionEmailReminders";
import { SaleInvoiceModal } from "@/components/admin/SaleInvoiceModal";
import { SalePaymentModal } from "@/components/admin/SalePaymentModal";
import { SalePaymentRequests } from "@/components/admin/SalePaymentRequests";
import { SaleProjectDeliveries } from "@/components/admin/SaleProjectDeliveries";
import { SMARTPRO_AGENCY_ID } from "@/lib/agencies/types";
import { formatCurrency } from "@/lib/orders/service";
import type { SaleCollection } from "@/lib/sales/collections";
import { type SaleInternalCommentRecord } from "@/lib/sales/comments";
import { parseSaleDetailView, type SaleDetailView } from "@/lib/sales/detail-view";
import {
  getSaleCollectionStatusLabel,
  getSalePaymentMethodLabel,
  getSaleStatusLabel,
  type SalePaymentRecord,
  type SaleRecord,
} from "@/lib/sales/types";

const chileSaleDate = new Intl.DateTimeFormat("es-CL", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "America/Santiago",
});

function formatDate(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const { day, month, year, hour, minute } = Object.fromEntries(chileSaleDate.formatToParts(date).map(({ type, value }) => [type, value]));
  return `${day}-${month}-${year} · ${hour}:${minute}`;
}

const panelClass = "min-w-0 rounded-2xl border border-border bg-white";
const panelPadding = "p-4 sm:p-5";
const labelClass = "text-xs font-medium text-muted";
const primaryAction = "inline-flex min-h-10 items-center justify-center rounded-full bg-primary px-4 py-1.5 text-sm font-semibold text-white hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-60";
const secondaryAction = "inline-flex min-h-10 items-center justify-center rounded-full border border-border px-4 py-1.5 text-sm font-semibold text-primary hover:border-primary/35 hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-60";
const detailTabs: { id: SaleDetailView; label: string }[] = [
  { id: "resumen", label: "Resumen" },
  { id: "cobros", label: "Cobros" },
  { id: "entregas", label: "Entregas" },
  { id: "comentarios", label: "Comentarios" },
];

function SaleDetailDisclosure({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className={"group " + panelClass}>
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 rounded-2xl px-4 py-2.5 text-sm font-semibold marker:hidden focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden sm:px-5">
        {title}
        <ChevronDown size={16} aria-hidden="true" className="shrink-0 text-muted group-open:rotate-180" />
      </summary>
      <div className="border-t border-border px-4 py-4 sm:px-5">{children}</div>
    </details>
  );
}

export function SaleDetail({ initialSale, initialView, collection, openPaymentOnLoad, openCollectionOnLoad, fromCalendar, canManageCollectionReminders }: {
  initialSale: SaleRecord;
  initialView: SaleDetailView;
  collection: SaleCollection | null;
  openPaymentOnLoad: boolean;
  openCollectionOnLoad: boolean;
  fromCalendar: boolean;
  canManageCollectionReminders: boolean;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const tabsId = useId();
  const [sale, setSale] = useState(initialSale);
  const [comments, setComments] = useState<SaleInternalCommentRecord[]>([]);
  const [comment, setComment] = useState("");
  const [commentsLoading, setCommentsLoading] = useState(true);
  const [commentSaving, setCommentSaving] = useState(false);
  const [commentError, setCommentError] = useState("");
  const [paymentOpen, setPaymentOpen] = useState(openPaymentOnLoad);
  const [paymentRequestOpen, setPaymentRequestOpen] = useState(false);
  const [collectionOpen, setCollectionOpen] = useState(openCollectionOnLoad);
  const [editingPayment, setEditingPayment] = useState<SalePaymentRecord | null>(null);
  const [invoiceOpen, setInvoiceOpen] = useState(false);
  const [invoiceEmailSending, setInvoiceEmailSending] = useState(false);
  const [archiveBusy, setArchiveBusy] = useState(false);
  const [archiveError, setArchiveError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const nextCollectionDue = collection?.installments.find((due) => due.remaining > 0);
  const canRegisterPayment = !sale.archivedAt && sale.status !== "CANCELLED" && sale.balanceDue > 0;
  const canSchedule = Boolean(collection) && canRegisterPayment;
  const showPaymentRequests = Boolean(collection) && sale.agencyId === SMARTPRO_AGENCY_ID;
  const showDeliveries = Boolean(sale.quoteId) && !sale.archivedAt && sale.status !== "CANCELLED";
  const tabs = detailTabs.filter(({ id }) => id !== "entregas" || showDeliveries);
  const requestedView = (openPaymentOnLoad && searchParams.get("abono") === "1") ||
    (openCollectionOnLoad && searchParams.get("cobro") === "1")
    ? "cobros"
    : parseSaleDetailView(searchParams.get("vista")) ?? initialView;
  const activeView = tabs.some(({ id }) => id === requestedView) ? requestedView : "resumen";

  useEffect(() => {
    function openLegacyAnchor() {
      const url = new URL(window.location.href);
      if (parseSaleDetailView(url.searchParams.get("vista"))) return;
      const view = url.hash === "#entregas" ? "entregas" : url.hash === "#solicitudes-abono" ? "cobros" : null;
      if (!view) return;
      url.searchParams.set("vista", view);
      window.history.replaceState(null, "", url);
    }
    openLegacyAnchor();
    window.addEventListener("hashchange", openLegacyAnchor);
    return () => window.removeEventListener("hashchange", openLegacyAnchor);
  }, []);

  function selectTab(view: SaleDetailView) {
    if (view === activeView) return;
    const url = new URL(window.location.href);
    url.searchParams.set("vista", view);
    url.searchParams.delete("abono");
    url.searchParams.delete("cobro");
    url.hash = "";
    window.history.pushState(null, "", url);
  }

  function navigateTabs(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const offsets: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, Home: -index, End: tabs.length - 1 - index };
    const offset = offsets[event.key];
    if (offset === undefined) return;
    event.preventDefault();
    const next = tabs[(index + offset + tabs.length) % tabs.length].id;
    selectTab(next);
    document.getElementById(tabsId + "-tab-" + next)?.focus();
  }

  function finishDirectAction() {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("abono") && !url.searchParams.has("cobro")) return;
    url.searchParams.set("vista", "cobros");
    url.searchParams.delete("abono");
    url.searchParams.delete("cobro");
    window.history.replaceState(null, "", url);
  }

  function panelProps(view: SaleDetailView) {
    return {
      role: "tabpanel",
      id: tabsId + "-panel-" + view,
      "aria-labelledby": tabsId + "-tab-" + view,
      hidden: activeView !== view,
      tabIndex: 0,
    };
  }

  useEffect(() => {
    const controller = new AbortController();
    void fetch(`/api/sales/${encodeURIComponent(sale.id)}/comments`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const data = await response.json() as { comments?: SaleInternalCommentRecord[]; error?: string };
        if (!response.ok) throw new Error(data.error ?? "No se pudieron cargar los comentarios.");
        if (!controller.signal.aborted) setComments(data.comments ?? []);
      })
      .catch((error) => {
        if (!controller.signal.aborted) setCommentError(error instanceof Error ? error.message : "No se pudieron cargar los comentarios.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setCommentsLoading(false);
      });
    return () => controller.abort();
  }, [sale.id]);

  async function saveComment(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!comment.trim()) return;
    setCommentSaving(true);
    setCommentError("");
    try {
      const response = await fetch(`/api/sales/${encodeURIComponent(sale.id)}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: comment }),
      });
      const data = await response.json() as { comment?: SaleInternalCommentRecord; error?: string };
      if (!response.ok || !data.comment) throw new Error(data.error ?? "No se pudo guardar el comentario.");
      setComments((current) => [data.comment!, ...current]);
      setComment("");
      setSuccessMessage("Comentario interno guardado.");
    } catch (error) {
      setCommentError(error instanceof Error ? error.message : "No se pudo guardar el comentario.");
    } finally {
      setCommentSaving(false);
    }
  }

  async function resendInvoiceEmail() {
    setInvoiceEmailSending(true);
    try {
      const response = await fetch(`/api/sales/${encodeURIComponent(sale.id)}/invoice`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "resend_email" }),
      });
      const data = await response.json() as { sale?: SaleRecord; error?: string };
      if (!response.ok || !data.sale) throw new Error(data.error ?? "No se pudo enviar la factura por correo.");
      setSale(data.sale);
      setSuccessMessage(data.sale.liorenInvoice.emailError ? "La factura sigue emitida, pero el correo no pudo enviarse." : "Factura enviada al cliente y a contacto@smartpro.cl.");
    } catch (error) {
      setSuccessMessage(error instanceof Error ? error.message : "No se pudo enviar la factura por correo.");
    } finally {
      setInvoiceEmailSending(false);
    }
  }

  async function toggleArchive() {
    const restoring = Boolean(sale.archivedAt);
    const message = restoring
      ? `¿Restaurar ${sale.number} a la lista de ventas?`
      : `¿Ocultar ${sale.number} de la lista y de los totales? La factura electrónica ${sale.liorenInvoice.folio ?? "emitida"} se conservará y seguirá vigente.`;
    if (!window.confirm(message)) return;

    setArchiveBusy(true);
    setArchiveError("");
    try {
      const response = await fetch(`/api/sales/${encodeURIComponent(sale.id)}`, { method: restoring ? "PATCH" : "DELETE" });
      const data = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(data.error ?? (restoring ? "No se pudo restaurar la venta." : "No se pudo ocultar la venta."));
      if (!restoring) {
        router.replace("/dashboard/ventas");
        router.refresh();
        return;
      }
      setSale((current) => ({ ...current, archivedAt: null, archivedByEmail: null, archiveReason: null }));
      setSuccessMessage("Venta restaurada a la lista.");
      router.refresh();
    } catch (error) {
      setArchiveError(error instanceof Error ? error.message : "No se pudo actualizar la venta.");
    } finally {
      setArchiveBusy(false);
    }
  }

  const receipts = sale.payments.filter((payment) => payment.receiptPath);
  if (!receipts.length && sale.receiptPath) {
    receipts.push({
      id: `${sale.id}-receipt`, saleId: sale.id, amount: sale.paidAmount,
      method: sale.paymentMethod ?? "other", paidAt: sale.soldAt,
      receiptPath: sale.receiptPath, receiptFileName: sale.receiptFileName,
      orderId: sale.orderId, source: "MANUAL", createdByEmail: sale.createdByEmail, observation: "",
    });
  }

  const statusLabel = sale.archivedAt ? "Oculta" : getSaleStatusLabel(sale.status);
  const invoiceIssued = sale.liorenInvoice.status === "ISSUED";
  const invoiceAvailable = invoiceIssued || (!sale.archivedAt && sale.status !== "CANCELLED") || Boolean(sale.liorenInvoice.error);

  return (
    <div className="min-w-0 space-y-4">
      <DashboardPageHeader
        icon="ventas"
        eyebrow="Venta"
        title={sale.number}
        action={fromCalendar
          ? { label: "Volver al calendario", href: "/dashboard/calendario", prefetch: false, icon: "back", variant: "secondary" }
          : { label: "Volver", href: "/dashboard/ventas", icon: "back", variant: "secondary" }}
      />
      <div className={panelClass}>
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3 sm:px-5 sm:py-4">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
            <h2 className="break-words text-lg font-bold tracking-tight text-foreground sm:text-xl">{sale.clientCompany || sale.clientName || "Venta"}</h2>
            <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">{statusLabel}</span>
          </div>
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-xs text-muted sm:text-sm">Saldo</span>
            <span className="font-bold tabular-nums text-foreground sm:text-lg">{formatCurrency(sale.balanceDue)}</span>
          </div>
        </div>
        <div role="tablist" aria-label="Detalle de venta" className="flex min-w-0 overflow-x-auto border-t border-border px-0.5 min-[330px]:px-1.5 sm:px-4">
          {tabs.map(({ id, label }, index) => (
            <button key={id} type="button" role="tab" id={tabsId + "-tab-" + id} aria-controls={tabsId + "-panel-" + id}
              aria-selected={activeView === id} tabIndex={activeView === id ? 0 : -1}
              onClick={() => selectTab(id)} onKeyDown={(event) => navigateTabs(event, index)}
              className={"min-h-11 flex-1 shrink-0 whitespace-nowrap border-b-[3px] px-0.5 text-center text-xs font-semibold focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-primary min-[330px]:px-1.5 min-[380px]:px-2.5 min-[380px]:text-sm sm:flex-none sm:px-4 " +
                (activeView === id ? "border-primary text-primary" : "border-transparent text-muted hover:text-primary")}>
              {label}
            </button>
          ))}
        </div>
        <section {...panelProps("resumen")} className={"border-t border-border " + panelPadding}>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-4 sm:gap-x-5">
            <div className="min-w-0"><dt className={labelClass}>Contacto</dt><dd className="mt-1 break-words text-sm font-semibold">{sale.clientName || "—"}</dd></div>
            <div className="min-w-0"><dt className={labelClass}>Fecha de venta</dt><dd className="mt-1 text-sm font-semibold">{formatDate(sale.soldAt)}</dd></div>
            <div className="min-w-0"><dt className={labelClass}>Ejecutivo</dt><dd className="mt-1 break-words text-sm font-semibold">{sale.executiveName || "Sin asignar"}</dd></div>
            <div className="min-w-0">
              <dt className={labelClass}>{sale.quoteId && sale.quoteNumber ? "Cotización" : sale.orderId ? "Orden" : "Tipo de venta"}</dt>
              <dd className="mt-1 break-words text-sm font-semibold">
                {sale.quoteId && sale.quoteNumber ? <Link className="text-primary hover:underline" href={"/dashboard/cotizaciones/" + sale.quoteId}>{sale.quoteNumber}</Link>
                  : sale.orderId ? <Link className="text-primary hover:underline" href={"/dashboard/compras/" + sale.orderId}>{sale.orderId}</Link> : "Venta directa"}
              </dd>
            </div>
          </dl>
          {sale.archivedAt && <p className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Oculta el {formatDate(sale.archivedAt)} · {sale.archiveReason || "Venta de prueba"}. La factura se conserva.</p>}
          <div className="mt-4 border-t border-border pt-4">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-4 sm:gap-x-5">
              <div className="min-w-0"><dt className={labelClass}>Medio de pago</dt><dd className="mt-1">{getSalePaymentMethodLabel(sale.paymentMethod)}</dd></div>
              <div className="min-w-0"><dt className={labelClass}>Registrada por</dt><dd className="mt-1 break-words">{sale.createdByEmail}</dd></div>
              <div className="min-w-0"><dt className={labelClass}>Origen</dt><dd className="mt-1">{sale.source === "MANUAL" ? "Registro manual" : sale.source === "QUOTE_ACCEPTED" ? "Cotización aceptada" : sale.source === "ORDER_PAID" ? "Orden pagada" : "API externa"}</dd></div>
              {sale.externalReference && <div className="min-w-0"><dt className={labelClass}>Referencia externa</dt><dd className="mt-1 break-words">{sale.externalReference}</dd></div>}
            </dl>
            {sale.observation && <div className="mt-4"><p className={labelClass}>Observación de la venta</p><p className="mt-1 whitespace-pre-wrap break-words text-sm">{sale.observation}</p></div>}
            {sale.archivedAt ? (
              <button type="button" onClick={() => void toggleArchive()} disabled={archiveBusy} className={secondaryAction + " mt-4"}>
                {archiveBusy ? "Restaurando…" : "Restaurar a ventas"}
              </button>
            ) : /\bprueba\b/i.test(sale.observation) && sale.paidAmount === 0 ? (
              <button type="button" onClick={() => void toggleArchive()} disabled={archiveBusy} className={secondaryAction + " mt-4"}>
                {archiveBusy ? "Ocultando…" : "Ocultar venta de prueba"}
              </button>
            ) : null}
            {archiveError && <p role="alert" className="mt-3 text-sm text-rose-700">{archiveError}</p>}
          </div>
        </section>
      </div>

      <section {...panelProps("cobros")} className="min-w-0 space-y-3">
        <div className={panelClass + " " + panelPadding}>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <dl className="grid w-full grid-cols-3 divide-x divide-border md:w-auto">
              {([["Total", sale.total], ["Pagado", sale.paidAmount], ["Saldo", sale.balanceDue]] as const).map(([label, amount]) => (
                <div key={label} className="min-w-0 px-2.5 first:pl-0 last:pr-0 sm:px-4">
                  <dt className={labelClass}>{label}</dt>
                  <dd className="mt-1 break-words text-sm font-bold leading-snug tabular-nums min-[380px]:text-base sm:text-xl">{formatCurrency(amount)}</dd>
                </div>
              ))}
            </dl>
            {canRegisterPayment && <div className="flex w-full flex-wrap gap-2 md:w-auto">
              <button type="button" onClick={() => setPaymentOpen(true)} className={primaryAction + " grow sm:grow-0"}>Registrar abono</button>
              {showPaymentRequests && canSchedule && <button type="button" onClick={() => setPaymentRequestOpen(true)} className={secondaryAction + " grow sm:grow-0"}>Solicitar abono</button>}
            </div>}
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-border pt-3 text-sm">
            {nextCollectionDue ? <>
              <span className={"font-medium " + (nextCollectionDue.status === "OVERDUE" ? "text-rose-700" : "text-muted")}>
                {nextCollectionDue.status === "OVERDUE" ? "Cuota vencida" : nextCollectionDue.status === "DUE" ? "Vence hoy" : "Próxima cuota"}
              </span>
              <span className="font-semibold tabular-nums">{formatCurrency(nextCollectionDue.remaining)}</span>
              <time className="text-muted" dateTime={nextCollectionDue.dueOn}>{formatCollectionDate(nextCollectionDue.dueOn)}</time>
            </> : <span className="text-muted">{canSchedule && !collection?.installments.length ? "Sin fecha de cobro" : getSaleCollectionStatusLabel(sale.collectionStatus)}</span>}
          </div>
        </div>

        {collection && (canSchedule || collection.installments.length > 0) && (
          <SaleDetailDisclosure title="Cuotas y recordatorios">
            {canSchedule && <button type="button" onClick={() => setCollectionOpen(true)} className={secondaryAction + " mb-3"}>
              {collection.mode ? "Editar fechas" : "Programar cobro"}
            </button>}
            {collection.installments.length > 0 && <SaleCollectionDues dues={collection.installments} />}
            {showPaymentRequests && canManageCollectionReminders && !sale.archivedAt && sale.status !== "CANCELLED" && (
              <SaleCollectionEmailReminders key={JSON.stringify(collection.installments)} saleId={sale.id} />
            )}
          </SaleDetailDisclosure>
        )}

        {showPaymentRequests && <SalePaymentRequests saleId={sale.id} balance={sale.balanceDue} suggestedAmount={nextCollectionDue?.remaining ?? sale.balanceDue}
          open={paymentRequestOpen} onClose={() => setPaymentRequestOpen(false)} />}

        <SaleDetailDisclosure title="Pagos y comprobantes">
          {sale.payments.length ? (
            <ul className="divide-y divide-border">
              {sale.payments.map((payment) => (
                <li key={payment.id} className="flex flex-wrap items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="min-w-0 flex-1 basis-48 space-y-1">
                    <p className="text-sm font-semibold tabular-nums">{formatCurrency(payment.amount)}</p>
                    <p className="text-xs text-muted">{formatDate(payment.paidAt)} · {getSalePaymentMethodLabel(payment.method)}</p>
                    {payment.observation && <p className="whitespace-pre-wrap break-words text-sm">{payment.observation}</p>}
                    <p className="break-words text-xs text-muted">Registrado por {payment.createdByEmail || "pago asociado a la venta"}</p>
                  </div>
                  <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
                    {payment.receiptPath ? <a href={payment.receiptPath} target="_blank" rel="noreferrer" title={payment.receiptFileName || undefined} className={secondaryAction + " max-w-full text-xs"}>Ver comprobante</a> : <span className="text-xs text-muted">Sin comprobante</span>}
                    {!sale.archivedAt && sale.status !== "CANCELLED" && <button type="button" onClick={() => setEditingPayment(payment)} className={secondaryAction + " text-xs"}>Editar</button>}
                  </div>
                </li>
              ))}
            </ul>
          ) : receipts.length ? <a className={secondaryAction} href={receipts[0].receiptPath} target="_blank" rel="noreferrer">Ver comprobante{receipts[0].receiptFileName ? " · " + receipts[0].receiptFileName : ""}</a>
            : <p className="text-sm text-muted">Sin pagos ni comprobantes.</p>}
        </SaleDetailDisclosure>

        {invoiceAvailable && <SaleDetailDisclosure title="Factura">
          {invoiceIssued ? <>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-800">Emitida{sale.liorenInvoice.folio && " · folio " + sale.liorenInvoice.folio}</span>
              <span className="text-xs text-muted">Tipo {sale.liorenInvoice.type} · {formatDate(sale.liorenInvoice.issuedAt)}</span>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {sale.liorenInvoice.pdfAvailable && <a href={"/api/sales/" + encodeURIComponent(sale.id) + "/invoice?format=pdf"} target="_blank" rel="noreferrer" className={secondaryAction}>Ver factura PDF</a>}
              {!sale.archivedAt && <button type="button" onClick={() => void resendInvoiceEmail()} disabled={invoiceEmailSending || !sale.liorenInvoice.pdfAvailable} className={secondaryAction}>
                {invoiceEmailSending ? "Enviando…" : sale.liorenInvoice.emailError ? "Reintentar envío" : "Reenviar factura por correo"}
              </button>}
            </div>
            <p role={sale.liorenInvoice.emailError ? "alert" : undefined} className={"mt-3 break-words text-sm " + (sale.liorenInvoice.emailError ? "text-amber-900" : "text-muted")}>
              {sale.liorenInvoice.emailError ? "Correo pendiente: " + sale.liorenInvoice.emailError : sale.liorenInvoice.emailSentAt
                ? "Enviada al cliente con copia a contacto@smartpro.cl el " + formatDate(sale.liorenInvoice.emailSentAt) + "."
                : "Correo pendiente de envío."}
            </p>
          </> : !sale.archivedAt && sale.status !== "CANCELLED" ? (
            <button type="button" onClick={() => setInvoiceOpen(true)} className={primaryAction}>{sale.liorenInvoice.status === "ERROR" ? "Revisar factura" : "Emitir factura"}</button>
          ) : null}
          {sale.liorenInvoice.error && <p role="alert" className="mt-3 break-words text-sm text-rose-700">{sale.liorenInvoice.error}</p>}
        </SaleDetailDisclosure>}
      </section>

      {showDeliveries && <section {...panelProps("entregas")}>
        <SaleProjectDeliveries key={sale.id} saleId={sale.id} />
      </section>}

      <section {...panelProps("comentarios")} className={panelClass + " " + panelPadding}>
        <h2 className="text-base font-bold">Comentarios internos</h2>
        <form onSubmit={saveComment} className="mt-3 space-y-3">
          <label className="sr-only" htmlFor="sale-internal-comment">Agregar un comentario interno</label>
          <textarea id="sale-internal-comment" value={comment} onChange={(event) => setComment(event.target.value)} maxLength={2000} rows={3} className="dashboard-field min-h-24 resize-y" placeholder="Escribe un comentario…" />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-muted">Solo visible para el equipo{comment && " · " + comment.length + "/2000"}</span>
            <button type="submit" disabled={!comment.trim() || commentSaving} className={primaryAction}>
              {commentSaving ? "Guardando…" : "Agregar comentario"}
            </button>
          </div>
        </form>
        {commentError && <p role="alert" className="mt-3 text-sm text-rose-700">{commentError}</p>}
        <div className="mt-4 divide-y divide-border">
          {commentsLoading ? <p className="text-sm text-muted">Cargando comentarios…</p> : comments.length ? comments.map((entry) => (
            <article key={entry.id} className="py-3 first:pt-0 last:pb-0">
              <div className="flex flex-wrap justify-between gap-x-3 gap-y-1"><p className="min-w-0 break-words text-sm font-semibold">{entry.authorEmail}</p><time className="text-xs text-muted" dateTime={entry.createdAt}>{formatDate(entry.createdAt)}</time></div>
              <p className="mt-1.5 whitespace-pre-wrap break-words text-sm">{entry.body}</p>
            </article>
          )) : <p className="text-sm text-muted">Sin comentarios.</p>}
        </div>
      </section>

      {collectionOpen && <SaleCollectionDialog saleId={sale.id} initialCollection={openCollectionOnLoad ? collection ?? undefined : undefined} onClose={() => {
        setCollectionOpen(false);
        finishDirectAction();
      }} onSaved={(updated) => {
        setCollectionOpen(false);
        finishDirectAction();
        if (updated.total !== sale.total) {
          window.location.reload();
          return;
        }
        setSuccessMessage("Fechas de cobro guardadas.");
        router.refresh();
      }} />}
      <SalePaymentModal sale={paymentOpen || editingPayment ? sale : null} payment={editingPayment} initialAmount={nextCollectionDue?.remaining} onClose={() => {
        setPaymentOpen(false);
        setEditingPayment(null);
        finishDirectAction();
      }} onSaved={(updated) => {
        const wasEditing = Boolean(editingPayment);
        setSale(updated); setPaymentOpen(false); setEditingPayment(null);
        finishDirectAction();
        setSuccessMessage(wasEditing ? "Pago y comprobante actualizados." : `Abono registrado en ${updated.number}.`);
        router.refresh();
      }} />
      <SaleInvoiceModal sale={invoiceOpen ? sale : null} onClose={() => setInvoiceOpen(false)} onIssued={(updated) => {
        setSale(updated); setInvoiceOpen(false); setSuccessMessage(`Factura emitida para ${updated.number}.`);
      }} onFailed={(updated) => { setSale(updated); setInvoiceOpen(true); }} />
      {successMessage ? <DashboardSuccessToast message={successMessage} onDismiss={() => setSuccessMessage("")} /> : null}
    </div>
  );
}
