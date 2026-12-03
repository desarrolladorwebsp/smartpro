"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarDays, ChevronLeft, ChevronRight, ExternalLink, List, Package, Pencil, RotateCw, Search, Server } from "lucide-react";

import { DashboardPageHeader } from "@/components/admin/DashboardPageHeader";
import type { HostingClientOption, HostingExecutiveOption, HostingPlanOption, HostingRecord } from "@/lib/hosting/types";
import { formatCurrency } from "@/lib/orders/service";
import { HostingDialog, HostingEditor, HostingPlanEditor, hostingButton, hostingPrimary } from "./HostingForms";
import { hostingDateLabel, hostingMonthDays, hostingMonthLabel, hostingWeekdays, moveHostingMonth, offsetHostingDate } from "./hosting-calendar";

const sections = [
  { name: "Calendario", icon: CalendarDays },
  { name: "Lista", icon: List },
  { name: "Planes", icon: Package },
] as const;

const cardClass = "rounded-[22px] border border-border bg-white shadow-sm";
const statusStyles = {
  Vencido: "bg-rose-50 text-rose-800",
  "Vence hoy": "bg-amber-100 text-amber-900",
  "Por vencer": "bg-amber-50 text-amber-900",
  Vigente: "bg-emerald-50 text-emerald-800",
  Programado: "bg-blue-50 text-blue-800",
} as const;

type View = typeof sections[number]["name"];
type ExpirationFilter = "all" | "overdue" | "soon";
type Dialog =
  | { kind: "hosting"; hosting?: HostingRecord }
  | { kind: "renew"; hosting: HostingRecord }
  | { kind: "plan"; plan?: HostingPlanOption }
  | { kind: "detail"; id: string };

function hostingStatus(hosting: HostingRecord, today: string, thirtyDays: string): keyof typeof statusStyles {
  if (hosting.endsOn < today) return "Vencido";
  if (hosting.endsOn === today) return "Vence hoy";
  if (hosting.startsOn > today && !hosting.history.some(({ startsOn, endsOn }) => startsOn <= today && today <= endsOn)) {
    return "Programado";
  }
  if (hosting.endsOn <= thirtyDays) return "Por vencer";
  return "Vigente";
}

function Status({ hosting, today, thirtyDays }: { hosting: HostingRecord; today: string; thirtyDays: string }) {
  const label = hostingStatus(hosting, today, thirtyDays);
  return <span className={`inline-flex w-fit items-center rounded-full px-2 py-1 text-xs font-semibold ${statusStyles[label]}`}>{label}</span>;
}

function siteName(url: string) {
  try {
    const { hostname, pathname } = new URL(url);
    return hostname + (pathname === "/" ? "" : pathname);
  } catch {
    return url;
  }
}

function HostingList({ records, today, thirtyDays, open, selectedDay }: {
  records: HostingRecord[];
  today: string;
  thirtyDays: string;
  open: (id: string) => void;
  selectedDay?: string;
}) {
  if (!records.length) {
    return <p className="px-4 py-5 text-sm text-muted sm:px-5">
      {selectedDay ? "No hay vencimientos este día." : "No hay hostings para mostrar."}
    </p>;
  }

  return <>
    <div className="hidden grid-cols-[minmax(9rem,1.5fr)_minmax(7rem,1fr)_minmax(7rem,1fr)_minmax(7rem,auto)_auto] gap-3 border-b border-border bg-soft-background/60 px-5 py-2.5 text-xs font-semibold text-muted md:grid">
      <span>Cliente y dominio</span><span>Plan</span><span>Responsable</span><span>Vencimiento</span><span>Estado</span>
    </div>
    <ul className="divide-y divide-border">
      {records.map((hosting) => <li key={hosting.id}>
        <button type="button" onClick={() => open(hosting.id)}
          className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-4 py-3 text-left text-sm hover:bg-primary/5 focus-visible:outline-primary sm:px-5 md:grid-cols-[minmax(9rem,1.5fr)_minmax(7rem,1fr)_minmax(7rem,1fr)_minmax(7rem,auto)_auto]">
          <span className="min-w-0">
            <span className="block break-words font-semibold">{hosting.clientName}</span>
            <span className="block break-all text-xs text-muted">{siteName(hosting.siteUrl)}</span>
          </span>
          <span className="col-start-1 row-start-2 min-w-0 break-words text-muted md:col-auto md:row-auto md:text-foreground">{hosting.planName}</span>
          <span className="hidden min-w-0 break-words text-muted md:block">{hosting.responsibleName || "Sin asignar"}</span>
          <span className="col-start-2 row-start-1 text-right text-xs font-semibold tabular-nums sm:text-sm md:col-auto md:row-auto md:text-left">
            {hostingDateLabel(hosting.endsOn)}
          </span>
          <span className="col-start-2 row-start-2 justify-self-end md:col-auto md:row-auto md:justify-self-start"><Status hosting={hosting} today={today} thirtyDays={thirtyDays} /></span>
        </button>
      </li>)}
    </ul>
  </>;
}

function HostingCalendar({ records, selectedDay, setSelectedDay, month, changeMonth, today, thirtyDays, open }: {
  records: HostingRecord[];
  selectedDay: string;
  setSelectedDay: (value: string) => void;
  month: string;
  changeMonth: (value: string) => void;
  today: string;
  thirtyDays: string;
  open: (id: string) => void;
}) {
  const days = hostingMonthDays(month);
  const [expandedDay, setExpandedDay] = useState<string | null>(null);
  const byDate = new Map<string, HostingRecord[]>();
  for (const record of records) {
    const bucket = byDate.get(record.endsOn);
    if (bucket) bucket.push(record);
    else byDate.set(record.endsOn, [record]);
  }

  function selectMonth(value: string, day = value) {
    changeMonth(value);
    setSelectedDay(day);
    setExpandedDay(null);
  }

  const previous = moveHostingMonth(month, -1);
  const next = moveHostingMonth(month, 1);
  const agendaDay = expandedDay ?? selectedDay;
  return <section className={`${cardClass} overflow-hidden`} aria-label="Calendario de vencimientos">
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-3 sm:px-4">
      <h2 className="text-base font-bold capitalize sm:text-lg">{hostingMonthLabel(month)}</h2>
      <div className="flex items-center gap-1.5">
        <button type="button" className={hostingButton} onClick={() => selectMonth(previous)} aria-label="Mes anterior">
          <ChevronLeft size={16} aria-hidden="true" />
        </button>
        <button type="button" className={hostingButton} onClick={() => selectMonth(moveHostingMonth(today, 0), today)}>Hoy</button>
        <button type="button" className={hostingButton} onClick={() => selectMonth(next)} aria-label="Mes siguiente">
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      </div>
    </div>
    <div className="grid grid-cols-7 border-b border-border bg-soft-background/65">
      {hostingWeekdays.map(({ short, full }) => <div key={short} className="py-2 text-center text-xs font-semibold text-muted sm:text-sm">
        <abbr title={full} className="no-underline">{short}</abbr>
      </div>)}
    </div>
    <div className="grid grid-cols-7">
      {days.map(({ key, day, currentMonth }) => {
        const entries = byDate.get(key) ?? [];
        const isToday = key === today;
        const isSelected = key === selectedDay;
        return <div key={key}
          className={`min-w-0 border-b border-r border-border p-0.5 [&:nth-child(7n)]:border-r-0 md:min-h-24 md:p-1.5 ${currentMonth ? "" : "bg-soft-background/65"}`}>
          <button type="button" className={`flex min-h-11 w-full flex-col items-center justify-center gap-0.5 rounded-lg text-sm focus-visible:outline-primary md:hidden ${isSelected ? "bg-primary/10 font-bold text-primary" : currentMonth ? "hover:bg-soft-background" : "text-muted"}`}
            onClick={() => {
              if (!currentMonth) selectMonth(moveHostingMonth(key, 0), key);
              else setSelectedDay(key);
            }}
            aria-current={isToday ? "date" : undefined} aria-pressed={isSelected}
            aria-label={`${hostingDateLabel(key, true)}, ${entries.length} ${entries.length === 1 ? "vencimiento" : "vencimientos"}`}>
            <span className={isToday && !isSelected ? "font-bold text-primary" : ""}>{day}</span>
            {entries.length > 0 && <span className="rounded-full bg-primary/10 px-1.5 text-[10px] font-semibold text-primary">{entries.length}</span>}
          </button>
          <div className="hidden space-y-1 md:block">
            <span className={`inline-flex size-6 items-center justify-center rounded-full text-xs font-semibold ${isToday ? "bg-primary text-white" : currentMonth ? "text-foreground" : "text-muted"}`}
              aria-current={isToday ? "date" : undefined}>{day}</span>
            {entries.slice(0, 3).map((entry) => {
              const label = hostingStatus(entry, today, thirtyDays);
              const site = siteName(entry.siteUrl);
              return <button key={entry.id} type="button"
                onClick={() => open(entry.id)} title={`${entry.clientName} · ${site}`}
                aria-label={`Ver hosting de ${entry.clientName}, ${site}, ${hostingDateLabel(key)}`}
                className={`flex w-full min-w-0 flex-col rounded-lg px-1.5 py-1 text-left text-xs hover:brightness-95 focus-visible:outline-primary ${statusStyles[label]}`}>
                <span className="w-full truncate font-semibold">{entry.clientName}</span>
                <span className="w-full truncate">{site}</span>
              </button>;
            })}
            {entries.length > 3 && <button type="button" onClick={() => setExpandedDay(key)}
              className="max-w-full truncate px-1 text-left text-xs font-semibold text-primary hover:underline">
              Ver {entries.length - 3} más
            </button>}
          </div>
        </div>;
      })}
    </div>
    <div className={expandedDay ? "" : "md:hidden"}>
      <h3 className="border-b border-border px-4 py-2.5 text-sm font-semibold capitalize sm:px-5">{hostingDateLabel(agendaDay, true)}</h3>
      <HostingList records={byDate.get(agendaDay) ?? []} today={today} thirtyDays={thirtyDays} open={open} selectedDay={agendaDay} />
    </div>
  </section>;
}

function HostingDetail({ hosting, today, thirtyDays, onClose, onEdit, onRenew }: {
  hosting: HostingRecord;
  today: string;
  thirtyDays: string;
  onClose: () => void;
  onEdit: () => void;
  onRenew: () => void;
}) {
  return <HostingDialog title={hosting.clientName} onClose={onClose}>
    <div className="space-y-5 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <a href={hosting.siteUrl} target="_blank" rel="noreferrer"
          className="inline-flex min-w-0 items-center gap-2 break-all text-sm font-semibold text-primary hover:underline">
          {siteName(hosting.siteUrl)} <ExternalLink size={14} className="shrink-0" aria-hidden="true" />
        </a>
        <Status hosting={hosting} today={today} thirtyDays={thirtyDays} />
      </div>
      <dl className="grid gap-3 rounded-2xl border border-border bg-soft-background/45 p-4 text-sm sm:grid-cols-2">
        <div><dt className="font-semibold text-muted">Plan</dt><dd className="mt-0.5 break-words">{hosting.planName}{hosting.planPrice === null ? "" : ` · ${formatCurrency(hosting.planPrice)}`}</dd></div>
        <div><dt className="font-semibold text-muted">Responsable</dt><dd className="mt-0.5 break-words">{hosting.responsibleName || "Sin asignar"}</dd></div>
        <div><dt className="font-semibold text-muted">Fecha de inicio</dt><dd className="mt-0.5">{hostingDateLabel(hosting.startsOn)}</dd></div>
        <div><dt className="font-semibold text-muted">Fecha de término</dt><dd className="mt-0.5">{hostingDateLabel(hosting.endsOn)}</dd></div>
        {hosting.panelUrl && <div className="sm:col-span-2">
          <dt className="sr-only">Panel de administración</dt>
          <dd><a href={hosting.panelUrl} target="_blank" rel="noreferrer"
            className="inline-flex items-center gap-2 font-semibold text-primary hover:underline">
            Abrir panel de administración <ExternalLink size={14} aria-hidden="true" />
          </a></dd>
        </div>}
      </dl>
      <section className="space-y-2" aria-label="Historial de renovaciones">
        <h3 className="text-base font-bold">Historial de renovaciones</h3>
        {!hosting.history.length ? <p className="text-sm text-muted">Todavía no hay renovaciones registradas.</p>
          : <ol className="divide-y divide-border rounded-xl border border-border">
            {hosting.history.map((period) => <li key={period.id} className="flex flex-wrap items-start justify-between gap-1.5 px-3 py-2.5 text-sm">
              <div className="min-w-0">
                <p className="break-words font-semibold">{period.planName}{period.planPrice === null ? "" : ` · ${formatCurrency(period.planPrice)}`}</p>
                <p className="text-muted">{hostingDateLabel(period.startsOn)} al {hostingDateLabel(period.endsOn)}</p>
              </div>
              <p className="break-all text-xs text-muted">
                Registrado el {hostingDateLabel(period.renewedAt.slice(0, 10))}{period.renewedBy ? ` por ${period.renewedBy}` : ""}
              </p>
            </li>)}
          </ol>}
      </section>
      <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
        <button type="button" className={hostingButton} onClick={onEdit}><Pencil size={15} aria-hidden="true" /> Editar hosting</button>
        <button type="button" className={hostingPrimary} onClick={onRenew}><RotateCw size={15} aria-hidden="true" /> Registrar renovación</button>
      </div>
    </div>
  </HostingDialog>;
}

export function HostingDashboard({ today, hostings, plans, clients, executives, selectedHostingId }: {
  today: string;
  hostings: HostingRecord[];
  plans: HostingPlanOption[];
  clients: HostingClientOption[];
  executives: HostingExecutiveOption[];
  selectedHostingId?: string | null;
}) {
  const router = useRouter();
  const [view, setView] = useState<View>("Calendario");
  const [month, setMonth] = useState(() => moveHostingMonth(today, 0));
  const [selectedDay, setSelectedDay] = useState(today);
  const [filter, setFilter] = useState<ExpirationFilter>("all");
  const [query, setQuery] = useState("");
  const [dialog, setDialog] = useState<Dialog | null>(selectedHostingId ? { kind: "detail", id: selectedHostingId } : null);
  const [notice, setNotice] = useState("");
  const thirtyDays = offsetHostingDate(today, 30);
  const overdue = (item: HostingRecord) => item.endsOn < today;
  const soon = (item: HostingRecord) => item.endsOn >= today && item.endsOn <= thirtyDays;
  const counts = { overdue: hostings.filter(overdue).length, soon: hostings.filter(soon).length };
  const term = query.trim().toLocaleLowerCase("es-CL");
  const visible = hostings.filter((item) => {
    if (filter === "overdue" && !overdue(item)) return false;
    if (filter === "soon" && !soon(item)) return false;
    return !term || `${item.clientName} ${item.siteUrl}`.toLocaleLowerCase("es-CL").includes(term);
  }).sort((a, b) => a.endsOn.localeCompare(b.endsOn) || a.clientName.localeCompare(b.clientName, "es-CL"));
  const details = dialog?.kind === "detail" ? hostings.find(({ id }) => id === dialog.id) : undefined;

  function close() {
    setDialog(null);
    if (selectedHostingId) router.replace("/dashboard/hosting", { scroll: false });
  }

  function open(id: string) {
    setDialog({ kind: "detail", id });
  }

  function toggleFilter(next: Exclude<ExpirationFilter, "all">) {
    setFilter((current) => current === next ? "all" : next);
    setView("Lista");
  }

  function saved(message: string) {
    close();
    setNotice(message);
    router.refresh();
  }

  return <div className="min-w-0 space-y-5">
    <DashboardPageHeader title="Hosting" eyebrow="Panel administrativo"
      leading={<span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-primary/15 to-magenta/15 text-primary ring-1 ring-primary/10"><Server size={21} aria-hidden="true" /></span>}
      action={view === "Planes"
        ? { label: "Nuevo plan", onClick: () => setDialog({ kind: "plan" }) }
        : { label: "Nuevo hosting", onClick: () => setDialog({ kind: "hosting" }) }} />

    <section className="flex min-w-0 flex-wrap items-center justify-between gap-3" aria-label="Vistas y filtros de Hosting">
      <div className="flex flex-wrap items-center gap-1 rounded-xl border border-border bg-white p-1" aria-label="Vistas de Hosting">
        {sections.map(({ name, icon: Icon }) => <button key={name} type="button"
          aria-pressed={view === name} onClick={() => setView(name)}
          className={`inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg px-2.5 text-sm font-semibold sm:px-3 ${view === name ? "bg-primary/10 text-primary" : "text-muted hover:bg-soft-background hover:text-foreground"}`}>
          <Icon size={15} aria-hidden="true" /> {name}
        </button>)}
      </div>
      {view !== "Planes" && <div className="flex flex-wrap items-center gap-2">
        <button type="button" aria-pressed={filter === "overdue"} onClick={() => toggleFilter("overdue")}
          className={`${hostingButton} ${filter === "overdue" ? "border-rose-300 bg-rose-50 text-rose-800" : ""}`}>
          Vencidos <span className="rounded-full bg-rose-100 px-2 py-0.5 text-xs tabular-nums text-rose-800">{counts.overdue}</span>
        </button>
        <button type="button" aria-pressed={filter === "soon"} onClick={() => toggleFilter("soon")}
          className={`${hostingButton} ${filter === "soon" ? "border-amber-300 bg-amber-50 text-amber-900" : ""}`}>
          Próximos 30 días <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs tabular-nums text-amber-900">{counts.soon}</span>
        </button>
      </div>}
    </section>

    {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-semibold text-emerald-800">{notice}</p>}

    {view !== "Planes" && <div className="flex flex-wrap items-center gap-2">
      <label className="relative w-full min-w-0 sm:max-w-sm">
        <span className="sr-only">Buscar por cliente o dominio</span><Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar por cliente o dominio"
          className="dashboard-field bg-white pl-10" />
      </label>
      {filter !== "all" && <button type="button" onClick={() => setFilter("all")} className={hostingButton}>Quitar filtro</button>}
    </div>}

    {view === "Calendario" && <HostingCalendar records={visible} month={month} changeMonth={setMonth} selectedDay={selectedDay}
      setSelectedDay={setSelectedDay} today={today} thirtyDays={thirtyDays} open={open} />}
    {view === "Lista" && <section className={`${cardClass} overflow-hidden`} aria-label="Lista de hostings">
      <HostingList records={visible} today={today} thirtyDays={thirtyDays} open={open} />
    </section>}
    {view === "Planes" && <section className={`${cardClass} overflow-hidden`} aria-label="Planes de hosting">
      {!plans.length ? <p className="p-5 text-sm text-muted">Todavía no hay planes de hosting.</p> :
        <ul className="divide-y divide-border">
          {plans.map((plan) => <li key={plan.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p className="break-words font-semibold">{plan.name}</p>
                <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${plan.active ? "bg-emerald-50 text-emerald-800" : "bg-soft-background text-muted"}`}>
                  {plan.active ? "Activo" : "Inactivo"}
                </span>
              </div>
              <p className="mt-1 text-sm text-muted">
                {plan.durationMonths} {plan.durationMonths === 1 ? "mes" : "meses"}{plan.price === null ? "" : ` · ${formatCurrency(plan.price)}`}
              </p>
            </div>
            <button type="button" onClick={() => setDialog({ kind: "plan", plan })} className={hostingButton}
              aria-label={`Editar plan ${plan.name}`}><Pencil size={15} aria-hidden="true" /> Editar</button>
          </li>)}
        </ul>}
    </section>}

    {dialog?.kind === "plan" && <HostingPlanEditor plan={dialog.plan} onClose={close}
      onSaved={() => {
        setView("Planes");
        saved(dialog.plan ? "Plan actualizado." : "Plan guardado.");
      }} />}

    {(dialog?.kind === "hosting" || dialog?.kind === "renew") && <HostingEditor
      key={`${dialog.kind}-${dialog.hosting?.id ?? "nuevo"}`} hosting={dialog.hosting} renew={dialog.kind === "renew"}
      today={today} plans={plans} clients={clients} executives={executives} onClose={close} onCreatePlan={() => setDialog({ kind: "plan" })}
      onSaved={(record) => {
        if (view === "Calendario") {
          setMonth(moveHostingMonth(record.endsOn, 0));
          setSelectedDay(record.endsOn);
        }
        saved(dialog.kind === "renew" ? "Renovación registrada." : dialog.hosting ? "Hosting actualizado." : "Hosting guardado.");
      }} />}

    {details && <HostingDetail hosting={details} today={today} thirtyDays={thirtyDays} onClose={close}
      onEdit={() => setDialog({ kind: "hosting", hosting: details })}
      onRenew={() => setDialog({ kind: "renew", hosting: details })} />}
  </div>;
}
