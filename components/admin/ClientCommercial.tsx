"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CalendarDays, Check, Folder, CircleCheck, Clock, Coins, EllipsisVertical, Eye, FileText, Pencil, PieChart, Send } from "lucide-react";
import { useRouter } from "next/navigation";
import { QUOTE_STATUS_LABELS } from "@/lib/quotes/types";
import { SALE_COLLECTION_STATUS_LABELS } from "@/lib/sales/balances";
import { ClientTable, Pagination, type ClientColumn } from "./ClientTable";
import { field, FilterBar, FilterSelect, panel, PersonIdentity, StatusBadge } from "./TrackingUI";
import { SummaryCard } from "./SummaryCard";

import type { CommercialPage } from "@/lib/clients/commercial-page";
type Row = CommercialPage["records"][number];

const money = new Intl.NumberFormat("es-CL", { style: "currency", currency: "CLP", maximumFractionDigits: 0 });
const dateFormat = new Intl.DateTimeFormat("es-CL", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const day = (date: string) => dateFormat.format(new Date(date));
const statuses: Record<string, string> = { ...QUOTE_STATUS_LABELS, ...SALE_COLLECTION_STATUS_LABELS, CANCELLED: "Cancelada" };
const blue = "bg-blue-50 text-blue-600";
const green = "bg-emerald-50 text-emerald-700";
const orange = "bg-orange-50 text-orange-600";
const quoteCards = [
  { id: "", label: "Todas", icon: FileText, tone: blue },
  { id: "SENT", label: "Enviadas", icon: Send, tone: blue },
  { id: "ACCEPTED", label: "Aceptadas", icon: Check, tone: green },
  { id: "DRAFT", label: "Borradores", icon: Pencil, tone: orange },
];
const saleCards = [
  { id: "", label: "Total vendido", icon: Coins, tone: blue },
  { id: "PAID", label: "Pagadas", icon: CircleCheck, tone: blue },
  { id: "PARTIAL", label: "Parciales", icon: PieChart, tone: green },
  { id: "UNPAID", label: "Pendientes", icon: Clock, tone: orange },
];

export function ClientCommercial({ section, businessId, clientKey }: {
  section: "ventas" | "cotizaciones"; businessId: string; clientKey: string;
}) {
  const router = useRouter();
  const sales = section === "ventas";
  const title = sales ? "Ventas" : "Cotizaciones";
  const noun = sales ? "venta" : "cotización";
  const href = "/dashboard/" + section + "?clientId=" + encodeURIComponent(clientKey);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [from, setFrom] = useState("");
  const [until, setUntil] = useState("");
  const [page, setPage] = useState(1);
  const [message, setMessage] = useState("");
  const [result, setResult] = useState<{ url: string; data?: CommercialPage }>();
  const [attempt, retry] = useState(0);
  const url = "/api/clientes/" + encodeURIComponent(businessId) + "/comercial?" +
    new URLSearchParams({ section, status, from, until, page: String(page), query });
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(url, { signal: controller.signal, cache: "no-store" });
        if (!response.ok) throw new Error();
        const data: CommercialPage = await response.json();
        if (!controller.signal.aborted) setResult({ url, data });
      } catch {
        if (!controller.signal.aborted) setResult({ url });
      }
    }, query ? 200 : 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [url, query, attempt]);
  const pending = result?.url !== url;
  const data = result?.data;
  const total = data?.total ?? 0;
  const hasFilters = !!(query || status || from || until);
  const options = sales ? { ...SALE_COLLECTION_STATUS_LABELS, CANCELLED: "Cancelada" } : QUOTE_STATUS_LABELS;
  const detail = (row: Row) => "/dashboard/" + section + "/" + encodeURIComponent(row.id);
  const tool = "inline-grid size-8 cursor-pointer place-items-center rounded-lg text-primary hover:bg-violet-100";
  function select(value: string) { setStatus(value); setPage(1); }
  function clearDates() { setFrom(""); setUntil(""); setPage(1); }
  async function copy(number: string) {
    try { await navigator.clipboard.writeText(number); setMessage("Número copiado · " + number); }
    catch { setMessage("No se pudo copiar el número."); }
  }
  const columns: ClientColumn<Row>[] = [
    { title: sales ? "Venta" : "Cotización", cell: row => <Link className="font-semibold hover:text-primary" href={detail(row)}>{row.number}</Link> },
    { title: "Contacto", cell: row => row.contact ? <PersonIdentity name={row.contact}/> : "—" },
    { title: sales ? "Fecha" : "Emisión", cell: row => day(row.date) },
    { title: sales ? "Cobro" : "Estado", cell: row => <StatusBadge label={statuses[row.status]}/> },
    { title: "Total", align: "right", cell: row => <strong>{money.format(row.total)}</strong> },
    { title: "Acciones", wide: true, align: "center", cell: row => <div className="flex @4xl:justify-center">
      <Link className={tool} aria-label={"Ver " + row.number} href={detail(row)}><Eye size={17}/></Link>
      {row.projectId && <Link className={tool} aria-label={"Ver proyecto de " + row.number} title="Ver proyecto"
        href={"?pestana=seguimiento&proyecto=" + encodeURIComponent(row.projectId)}><Folder size={17}/></Link>}
      <details className="relative" name="commercial-actions" onBlur={e => {
        if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false;
      }}>
        <summary className={tool + " list-none"} aria-label={"Acciones de " + row.number}><EllipsisVertical size={17}/></summary>
        <div className={panel + " absolute left-0 @4xl:left-auto @4xl:right-0 bottom-full z-10 w-max p-1 text-left text-[13px]"}>
          <Link className="block rounded-lg p-2 hover:bg-violet-50" href={detail(row)} target="_blank" rel="noopener">Abrir en otra pestaña</Link>
          <button type="button" className="block w-full cursor-pointer rounded-lg p-2 text-left hover:bg-violet-50"
            onMouseDown={e => e.preventDefault()}
            onClick={e => { e.currentTarget.closest("details")?.removeAttribute("open"); void copy(row.number); }}>Copiar número</button>
        </div>
      </details>
    </div> },
  ];
  if (sales) columns.splice(5, 0, { title: "Saldo", align: "right", cell: row =>
    "balance" in row && row.status !== "CANCELLED" ? money.format(row.balance) : "—" });
  else columns.splice(3, 0, { title: "Vigencia", cell: row =>
    "validUntil" in row && row.validUntil ? day(row.validUntil) : "—" });

  return <div className="@container min-w-0 space-y-4">
    <div role="group" aria-label={"Resumen de " + section} className="grid grid-cols-2 gap-2 @2xl:grid-cols-4">
      {(sales ? saleCards : quoteCards).map(card => {
        const amount = data?.cards[card.id] ?? 0;
        const value = !data ? "—" : sales ? money.format(amount)
          : card.id ? amount : amount + (amount === 1 ? " cotización" : " cotizaciones");
        return <SummaryCard key={card.id} {...card} selected={status === card.id} onSelect={() => select(card.id)}
          value={<strong className="text-sm @[180px]/card:text-lg @[240px]/card:text-xl">{value}</strong>}/>;
      })}
    </div>
    <section aria-label={title} className={panel}>
      <FilterBar title={title} count={total} placeholder={"Buscar " + noun} query={query}
        onSearch={value => { setQuery(value); setPage(1); }}
        action={{ label: "Nueva " + noun, onClick: () => router.push(href + "&nueva=1") }}>
        <FilterSelect label={sales ? "Cobro" : "Estado"} className="order-3 flex-1 @5xl:order-none @5xl:max-w-40" value={status} onChange={select}>
          <option value="">{sales ? "Cobro" : "Estado"}</option>
          {Object.entries(options).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </FilterSelect>
        <details className="relative order-3 @5xl:order-none">
          <summary className={field + " flex cursor-pointer items-center gap-2"}><CalendarDays size={16}/>{from || until ? "Fechas filtradas" : "Todas las fechas"}</summary>
          <div className={panel + " absolute right-0 top-12 z-20 w-60 space-y-3 p-4 text-sm"}>
            <label className="block">Desde<input className={field + " block w-full"} type="date" max={until} value={from} onChange={e => { setFrom(e.target.value); setPage(1); }}/></label>
            <label className="block">Hasta<input className={field + " block w-full"} type="date" min={from} value={until} onChange={e => { setUntil(e.target.value); setPage(1); }}/></label>
            <div className="flex justify-between font-semibold text-primary">
              <button type="button" onClick={clearDates}>Limpiar</button>
              <button type="button" onClick={e => e.currentTarget.closest("details")?.removeAttribute("open")}>Listo</button>
            </div>
          </div>
        </details>
      </FilterBar>
      {message && <p role="status" className="px-4 pb-2 text-sm text-primary">{message}</p>}
      {pending ? <p role="status" className="p-6 text-center text-sm text-muted">Cargando {section}…</p> :
        !data ? <p role="alert" className="p-6 text-center text-sm">No se pudieron cargar las {section}.{" "}
          <button type="button" className="cursor-pointer font-semibold text-primary" onClick={() => { setResult(undefined); retry(n => n + 1); }}>Reintentar</button></p> : <>
      <ClientTable label={title} columns={columns} rows={data.records}
        empty={hasFilters ? <>Sin resultados. <button type="button" className="cursor-pointer font-semibold text-primary"
          onClick={() => { clearDates(); select(""); setQuery(""); }}>Limpiar filtros</button></> : "Sin " + section + " registradas."}/>
      <Pagination page={data.page} total={total} pageSize={data.pageSize} onPage={setPage} label={total === 1 ? noun : section}>
        <Link href={href} className="hover:underline">Ir a {section}</Link>
      </Pagination>
      </>}
    </section>
  </div>;
}
