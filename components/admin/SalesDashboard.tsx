"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { DashboardPageHeader } from "@/components/admin/DashboardPageHeader";
import { DashboardEmptyState } from "@/components/admin/DashboardEmptyState";
import { DashboardSuccessToast } from "@/components/admin/DashboardSuccessToast";
import { fetchSaleCollection, formatCollectionDate, SaleCollectionDialog } from "@/components/admin/SaleCollectionDialog";
import { SaleCreateModal } from "@/components/admin/SaleCreateModal";
import { SaleInvoiceModal } from "@/components/admin/SaleInvoiceModal";
import { SalePaymentModal } from "@/components/admin/SalePaymentModal";
import { commercialClientFilters, recordBelongsToClient, type CommercialClient } from "@/lib/clients/commercial-clients";
import { formatCurrency } from "@/lib/orders/service";
import type { SaleCollection, SaleCollectionSummary } from "@/lib/sales/collections";
import { summarizeFilteredSales } from "@/lib/sales/summary";
import {
  getSaleCollectionStatusLabel,
  getSalePaymentMethodLabel,
  getSaleStatusLabel,
  SALE_STATUSES,
  type QuoteForSaleConversion,
  type SaleCollectionStatus,
  type SaleRecord,
  type SaleStatus,
} from "@/lib/sales/types";

const statusStyles: Record<SaleStatus, string> = {
  REGISTERED: "bg-sky-100 text-sky-700",
  IN_PROGRESS: "bg-violet-100 text-violet-700",
  COMPLETED: "bg-emerald-100 text-emerald-700",
  CANCELLED: "bg-rose-100 text-rose-700",
};

const collectionStyles: Record<SaleCollectionStatus, string> = {
  UNPAID: "bg-rose-100 text-rose-700",
  PARTIAL: "bg-amber-100 text-amber-800",
  PAID: "bg-emerald-100 text-emerald-700",
};

function formatDate(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("es-CL", { day: "2-digit", month: "2-digit", year: "numeric" }).format(date);
}

type SalesDashboardProps = {
  initialSales: SaleRecord[];
  initialCollections: Record<string, SaleCollectionSummary>;
  accounts: CommercialClient[];
  initialCreateOpen?: boolean;
  initialClientId?: string;
  initialQuote: QuoteForSaleConversion | null;
  quoteError: string;
};

export function SalesDashboard({ initialSales, initialCollections, accounts, initialClientId, initialCreateOpen, initialQuote, quoteError }: SalesDashboardProps) {
  const router = useRouter();
  const [sales, setSales] = useState(initialSales);
  const [collections, setCollections] = useState(initialCollections);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<SaleStatus | "ALL">("ALL");
  const [collectionFilter, setCollectionFilter] = useState<"ALL" | "DUE" | "UNSCHEDULED">("ALL");
  const [clientFilter, setClientFilter] = useState(initialClientId || "ALL");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [isCreateOpen, setIsCreateOpen] = useState(Boolean(initialQuote || initialCreateOpen));
  const [invoiceSale, setInvoiceSale] = useState<SaleRecord | null>(null);
  const [paymentSale, setPaymentSale] = useState<SaleRecord | null>(null);
  const [collectionSale, setCollectionSale] = useState<{ saleId: string; initialCollection?: SaleCollection } | null>(null);
  const [successMessage, setSuccessMessage] = useState("");
  const refreshVersion = useRef(0);
  const dismissSuccess = useCallback(() => setSuccessMessage(""), []);
  const closeCreate = useCallback(() => setIsCreateOpen(false), []);
  const closePayment = useCallback(() => setPaymentSale(null), []);

  const refreshSales = useCallback(async () => {
    const version = ++refreshVersion.current;
    try {
      const salesResponse = await fetch("/api/sales", { cache: "no-store" });

      if (salesResponse.ok) {
        const data = (await salesResponse.json()) as { sales?: SaleRecord[]; collections?: Record<string, SaleCollectionSummary> };
        if (version !== refreshVersion.current) return;
        if (Array.isArray(data.sales)) {
          setSales(data.sales);
        }
        if (data.collections) setCollections(data.collections);
      }

    } catch {
      // Keep the last successful snapshot visible.
    }
  }, []);

  useEffect(() => {
    const onFocus = () => {
      void refreshSales();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [refreshSales]);

  const filteredSales = useMemo(() => {
    const query = search.trim().toLowerCase();
    const fromDate = from ? new Date(`${from}T00:00:00`) : null;
    const toDate = to ? new Date(`${to}T23:59:59`) : null;

    return sales.filter((sale) => {
      const matchesSearch =
        !query ||
        [sale.number, sale.clientCompany, sale.clientName, sale.quoteNumber, sale.orderId, sale.executiveName, sale.observation]
          .join(" ")
          .toLowerCase()
          .includes(query);
      const matchesStatus = statusFilter === "ALL" || sale.status === statusFilter;
      const hasBalance = sale.status !== "CANCELLED" && sale.balanceDue > 0;
      const collection = collections[sale.id];
      const matchesCollection = collectionFilter === "ALL" || (hasBalance && (collectionFilter === "DUE" || (collection && !collection.nextDue)));
      const matchesClient = clientFilter === "ALL" || (clientFilter.includes(":") ? recordBelongsToClient(sale, clientFilter) : sale.clientId === clientFilter);
      const soldAt = new Date(sale.soldAt);
      const matchesFrom = !fromDate || soldAt >= fromDate;
      const matchesTo = !toDate || soldAt <= toDate;
      return matchesSearch && matchesStatus && matchesCollection && matchesClient && matchesFrom && matchesTo;
    });
  }, [sales, collections, search, statusFilter, collectionFilter, clientFilter, from, to]);

  const listTotals = useMemo(() => summarizeFilteredSales(filteredSales), [filteredSales]);

  return (
    <div className="space-y-6">
      <DashboardPageHeader
        icon="ventas"
        eyebrow="Gestión comercial"
        title="Ventas"
        action={{ label: initialQuote ? "Completar venta" : "Nueva venta", onClick: () => setIsCreateOpen(true), icon: "plus" }}
        trailing={
          <p className="text-sm font-semibold text-muted">
            {sales.length} {sales.length === 1 ? "venta" : "ventas"}
          </p>
        }
      />
      {quoteError && <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900" role="alert">{quoteError}</p>}

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-[20px] border border-border bg-white p-4">
          <p className="text-xs text-muted">Vendido</p>
          <p className="mt-1 text-xl font-bold tracking-[-0.04em]">{formatCurrency(listTotals.sold)}</p>
        </div>
        <div className="rounded-[20px] border border-border bg-white p-4">
          <p className="text-xs text-muted">Cobrado</p>
          <p className="mt-1 text-xl font-bold tracking-[-0.04em]">{formatCurrency(listTotals.collected)}</p>
        </div>
        <div className="rounded-[20px] border border-border bg-white p-4">
          <p className="text-xs text-muted">Por cobrar</p>
          <p className="mt-1 text-xl font-bold tracking-[-0.04em]">{formatCurrency(listTotals.receivable)}</p>
        </div>
      </div>

      <div className="rounded-[24px] border border-border bg-white p-4 shadow-[0_18px_46px_rgba(16,16,36,0.04)] sm:p-5">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-6">
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="dashboard-field md:col-span-2 xl:col-span-1"
            placeholder="Buscar número, cliente o cotización"
          />
          <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as SaleStatus | "ALL")} className="dashboard-field">
            <option value="ALL">Todos los estados</option>
            {SALE_STATUSES.map((status) => (
              <option key={status} value={status}>
                {getSaleStatusLabel(status)}
              </option>
            ))}
          </select>
          <select value={collectionFilter} onChange={(event) => setCollectionFilter(event.target.value as typeof collectionFilter)} aria-label="Filtrar cobros" className="dashboard-field">
            <option value="ALL">Todos los cobros</option>
            <option value="DUE">Con saldo</option>
            <option value="UNSCHEDULED">Sin fecha de cobro</option>
          </select>
          <select value={clientFilter} onChange={(event) => setClientFilter(event.target.value)} className="dashboard-field">
            <option value="ALL">Todos los clientes</option>
            {commercialClientFilters(accounts, sales, clientFilter).map(([id, name]) => (
              <option key={id} value={id}>{name}</option>
            ))}
          </select>
          <input type="date" value={from} onChange={(event) => setFrom(event.target.value)} className="dashboard-field" aria-label="Desde" />
          <input type="date" value={to} onChange={(event) => setTo(event.target.value)} className="dashboard-field" aria-label="Hasta" />
        </div>
      </div>

      {sales.length === 0 ? (
        <DashboardEmptyState
          title="No hay ventas registradas"
          description="Los pagos aprobados se registran aquí automáticamente. También puedes convertir una cotización con Nueva venta."
          action={{ label: "Nueva venta", onClick: () => setIsCreateOpen(true) }}
        />
      ) : filteredSales.length === 0 ? (
        <DashboardEmptyState title="Sin resultados" description="No hay ventas con los filtros seleccionados." />
      ) : (
        <div className="overflow-hidden rounded-[24px] border border-border bg-white shadow-[0_18px_46px_rgba(16,16,36,0.04)]">
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm text-foreground">
              <thead className="bg-slate-50 text-[11px] uppercase tracking-[0.18em] text-muted">
                <tr>
                  <th className="px-4 py-3 font-medium">Número</th>
                  <th className="px-4 py-3 font-medium">Cliente</th>
                  <th className="px-4 py-3 font-medium">Cotización / Orden</th>
                  <th className="px-4 py-3 font-medium">Pago</th>
                  <th className="px-4 py-3 font-medium">Fecha</th>
                  <th className="px-4 py-3 font-medium">Total</th>
                  <th className="px-4 py-3 font-medium">Pagado</th>
                  <th className="px-4 py-3 font-medium">Saldo</th>
                  <th className="px-4 py-3 font-medium">Cobro</th>
                  <th className="px-4 py-3 font-medium">Estado</th>
                  <th className="px-4 py-3 font-medium">Comprobante</th>
                  <th className="px-4 py-3 font-medium">Factura</th>
                  <th className="px-4 py-3 font-medium"></th>
                </tr>
              </thead>
              <tbody>
                {filteredSales.map((sale) => (
                  <tr
                    key={sale.id}
                    onClick={() => router.push(`/dashboard/ventas/${encodeURIComponent(sale.id)}`)}
                    className="cursor-pointer border-t border-border transition-colors hover:bg-slate-50"
                  >
                    <td className="px-4 py-3 font-semibold"><Link href={`/dashboard/ventas/${encodeURIComponent(sale.id)}`} className="text-primary hover:underline" onClick={(event) => event.stopPropagation()}>{sale.number}</Link><div className="mt-1 text-xs font-medium text-muted">{sale.agency.brandName}</div></td>
                    <td className="px-4 py-3">
                      <div className="font-medium">{sale.clientCompany || sale.clientName}</div>
                      {sale.clientCompany && <div className="text-xs text-muted">{sale.clientName}</div>}
                    </td>
                    <td className="px-4 py-3">
                      {sale.quoteId && sale.quoteNumber ? (
                        <Link href={`/dashboard/cotizaciones/${sale.quoteId}`} onClick={(event) => event.stopPropagation()} className="font-medium text-primary hover:underline">
                          {sale.quoteNumber}
                        </Link>
                      ) : sale.orderId ? (
                        <Link href={`/dashboard/compras/${sale.orderId}`} onClick={(event) => event.stopPropagation()} className="font-medium text-primary hover:underline">
                          {sale.orderId}
                        </Link>
                      ) : sale.source === "MANUAL" ? (
                        <span className="text-muted">Venta directa</span>
                      ) : sale.source === "EXTERNAL_API" ? (
                        <span className="text-muted">API externa</span>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3">{getSalePaymentMethodLabel(sale.paymentMethod)}</td>
                    <td className="px-4 py-3">{formatDate(sale.soldAt)}</td>
                    <td className="px-4 py-3 font-semibold">{formatCurrency(sale.total)}</td>
                    <td className="px-4 py-3">{formatCurrency(sale.paidAmount)}</td>
                    <td className="px-4 py-3 font-semibold">{formatCurrency(sale.balanceDue)}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-semibold ${collectionStyles[sale.collectionStatus]}`}>
                        {getSaleCollectionStatusLabel(sale.collectionStatus)}
                      </span>
                      {sale.balanceDue > 0 && collections[sale.id] && <SaleCollectionAction summary={collections[sale.id]} onClick={() => setCollectionSale({ saleId: sale.id })} />}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-semibold ${statusStyles[sale.status]}`}>
                        {getSaleStatusLabel(sale.status)}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      {sale.receiptPath ? (
                        <a
                          href={sale.receiptPath}
                          target="_blank"
                          rel="noreferrer"
                          onClick={(event) => event.stopPropagation()}
                          className="inline-flex min-h-10 items-center justify-center rounded-full border border-border px-3 text-xs font-semibold"
                        >
                          Ver archivo
                        </a>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {sale.liorenInvoice.status === "ISSUED" ? (
                        <div className="flex flex-col items-start gap-1.5">
                          <span className="inline-flex rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
                            Emitida{sale.liorenInvoice.folio ? ` · ${sale.liorenInvoice.folio}` : ""}
                          </span>
                          {sale.liorenInvoice.pdfAvailable ? <a href={`/api/sales/${encodeURIComponent(sale.id)}/invoice?format=pdf`} target="_blank" rel="noreferrer" onClick={(event) => event.stopPropagation()} className="text-xs font-semibold text-primary underline">Ver factura</a> : null}
                          {sale.liorenInvoice.emailError ? <span title={sale.liorenInvoice.emailError} className="text-[11px] text-amber-800">Correo pendiente</span> : null}
                        </div>
                      ) : sale.liorenInvoice.status === "ISSUING" ? (
                        <span className="text-xs text-muted">Procesando…</span>
                      ) : sale.status !== "CANCELLED" ? (
                        <button
                          type="button"
                          onClick={(event) => { event.stopPropagation(); setInvoiceSale(sale); }}
                          className="inline-flex min-h-10 items-center justify-center rounded-full border border-border px-3 text-xs font-semibold hover:border-primary/30 hover:text-primary"
                        >
                          {sale.liorenInvoice.status === "ERROR" ? "Revisar / reintentar" : "Emitir factura"}
                        </button>
                      ) : <span className="text-muted">—</span>}
                    </td>
                    <td className="px-4 py-3">
                      {sale.status !== "CANCELLED" && sale.balanceDue > 0 ? (
                        <button
                          type="button"
                          onClick={(event) => { event.stopPropagation(); setPaymentSale(sale); }}
                          className="inline-flex min-h-10 items-center justify-center rounded-full border border-border px-3 text-xs font-semibold hover:border-primary/30 hover:text-primary"
                        >
                          Abono
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <SaleCreateModal
        open={isCreateOpen}
        onClose={closeCreate}
        accounts={accounts}
        initialAccountId={accounts.some((entry) => entry.id === clientFilter) ? clientFilter : undefined}
        initialQuote={initialQuote}
        onQuoteAlreadyConverted={() => router.refresh()}
        onCreated={(sale) => {
          if (initialQuote) {
            const saleUrl = `/dashboard/ventas/${encodeURIComponent(sale.id)}`;
            router.replace(sale.balanceDue > 0 ? `${saleUrl}?vista=cobros&cobro=1` : saleUrl);
            return;
          }
          setSales((current) => [sale, ...current.filter((entry) => entry.id !== sale.id)]);
          setSearch("");
          setStatusFilter("ALL");
          setCollectionFilter("ALL");
          setClientFilter("ALL");
          setFrom("");
          setTo("");
          setSuccessMessage(`Venta ${sale.number} registrada correctamente.`);
          if (sale.balanceDue > 0) {
            void fetchSaleCollection(sale.id).then((collection) => {
              if (collection.canSchedule && !collection.mode) setCollectionSale((current) => current ?? { saleId: sale.id, initialCollection: collection });
            }).catch(() => {});
          }
          void refreshSales();
        }}
      />
      {collectionSale && <SaleCollectionDialog key={collectionSale.saleId} {...collectionSale} onClose={() => setCollectionSale(null)} onSaved={(collection) => {
        setCollectionSale(null);
        setCollections((current) => ({ ...current, [collection.saleId]: { nextDue: collection.installments.find((due) => due.remaining > 0) ?? null } }));
        setSuccessMessage("Fechas de cobro guardadas.");
        void refreshSales();
      }} />}
      <SalePaymentModal
        sale={paymentSale}
        onClose={closePayment}
        onSaved={(sale) => {
          setSales((current) => current.map((entry) => (entry.id === sale.id ? sale : entry)));
          setSuccessMessage(`Abono registrado en ${sale.number}.`);
          void refreshSales();
        }}
      />
      <SaleInvoiceModal
        sale={invoiceSale}
        onClose={() => setInvoiceSale(null)}
        onIssued={(sale) => {
          setSales((current) => current.map((entry) => entry.id === sale.id ? sale : entry));
          setSuccessMessage(`Factura ${sale.liorenInvoice.folio ? `folio ${sale.liorenInvoice.folio}` : ""} emitida en Lioren para ${sale.number}.`);
          void refreshSales();
        }}
        onFailed={(sale) => {
          setSales((current) => current.map((entry) => entry.id === sale.id ? sale : entry));
          setInvoiceSale(sale);
        }}
      />
      {successMessage ? <DashboardSuccessToast message={successMessage} onDismiss={dismissSuccess} /> : null}
    </div>
  );
}

function SaleCollectionAction({ summary: { nextDue }, onClick }: { summary: SaleCollectionSummary; onClick: () => void }) {
  return (
    <button type="button" onClick={(event) => { event.stopPropagation(); onClick(); }}
      className={`mt-1.5 block text-left text-xs font-semibold hover:underline ${nextDue?.status === "OVERDUE" ? "text-rose-700" : "text-primary"}`}>
      {nextDue ? <><span>{nextDue.status === "OVERDUE" ? "Venció " : "Vence "}</span><time dateTime={nextDue.dueOn}>{formatCollectionDate(nextDue.dueOn)}</time></> : "Programar cobro"}
    </button>
  );
}
