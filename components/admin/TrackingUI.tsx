import { StaffAvatar } from "./StaffProfiles";
import { ChevronDown, Plus, Search } from "lucide-react";
import type { ReactNode } from "react";
import { states } from "@/lib/tracking/plan";
import { meetingStates } from "@/lib/tracking/briefings";

export const panel = "min-w-0 rounded-2xl border border-border bg-white shadow-sm";
export const title = "text-xl font-bold tracking-tight";
export const heading = title + " flex items-center gap-2";
export const detailTitle = "text-2xl font-bold tracking-tight";
export const control = "h-10 min-w-0 rounded-xl border border-border bg-white text-[13px] font-medium";
export const field = control + " px-2";
export const primary = "inline-flex h-10 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-primary px-3 text-sm font-bold whitespace-nowrap text-white hover:bg-primary-hover";
export const tableHead = "bg-[#f6f4fb] text-[13px] font-semibold text-slate-600";
export const listItem = "flex w-full cursor-pointer gap-3 rounded-xl border-l-4 border-l-transparent p-3 text-left hover:bg-slate-50 aria-pressed:border-l-primary aria-pressed:bg-violet-50";

export function ResultCount({ count }: { count: number }) {
  return <span className="rounded-full bg-violet-100 px-2 py-0.5 text-xs font-bold text-primary">{count}</span>;
}

const neutral = "bg-slate-100 text-slate-700";
const active = "bg-blue-100 text-blue-800";
const waiting = "bg-amber-100 text-amber-900";
const done = "bg-emerald-100 text-emerald-800";
const cancelled = "bg-red-100 text-red-700";

// Audit entries store the displayed label, including historical values.
const tones = new Map([
  [states.PENDING, neutral], [states.ACTIVE, active], [states.REVIEW, "bg-violet-100 text-violet-800"],
  [states.WAITING, waiting], [states.DONE, done], [states.CANCELLED, cancelled],
  [meetingStates.pending, neutral], [meetingStates.scheduled, active], [meetingStates.confirmed, active],
  [meetingStates.rescheduled, waiting], [meetingStates.held, done], [meetingStates.completed, done],
  [meetingStates.cancelled, cancelled], ["Cumplido", done], ["Vencida", cancelled],
  ["Activo", done], ["Recurrente", done], ["Potencial", active], ["Inactivo", neutral],
  ["Borrador", neutral], ["Creada", active], ["Enviada", active], ["Aceptada", done],
  ["Rechazada", cancelled], ["Parcial", waiting], ["Pagada", done],
]);

export function StatusBadge({ label, onClick }: { label: string; onClick?: () => void }) {
  const style = "inline-block max-w-full justify-self-start rounded-full px-2.5 py-1 text-xs font-semibold " + (tones.get(label) ?? neutral);
  return onClick
    ? <button type="button" className={style + " cursor-pointer hover:brightness-95 focus-visible:outline-primary"} onClick={onClick}>{label}</button>
    : <span className={style}>{label}</span>;
}

export function ChangeValue({ field, value, label }: { field: string; value: string; label: string }) {
  return <span className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
    <span className="text-xs text-muted">{label}</span>
    {field === "Estado" ? <StatusBadge label={value}/> :
      <span className="max-w-full rounded-lg bg-slate-100 px-2 py-1 text-slate-800">{value}</span>}
  </span>;
}

const avatarColors = [
  "bg-violet-100 text-violet-800", "bg-blue-100 text-blue-800",
  "bg-emerald-100 text-emerald-800", "bg-pink-100 text-pink-800",
];
const avatarSizes = { small: "size-6 text-[10px]", medium: "size-8 text-xs", large: "size-9 text-xs" };

export function PersonIdentity({ userId, name, size = "small", subtitle, children, className = "" }: {
  name: string;
  userId?: string | null;
  size?: keyof typeof avatarSizes;
  subtitle?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join("").toUpperCase();
  const color = Array.from(initials).reduce((sum, letter) => sum + letter.charCodeAt(0), 0) % avatarColors.length;
  return <span className={"flex min-w-0 items-center gap-2 wrap-anywhere " + className}>
    {userId ? <StaffAvatar id={userId} name={name} className={avatarSizes[size]}/> : <span aria-hidden className={"grid shrink-0 place-items-center rounded-full font-bold " + avatarSizes[size] + " " + avatarColors[color]}>
      {initials || "?"}
    </span>}
    <span className="min-w-0">
      <span className={size === "small" ? "font-medium" : "font-semibold"}>{children ?? name}</span>
      {subtitle && <span className="block text-[13px] font-normal text-muted">{subtitle}</span>}
    </span>
  </span>;
}

type FilterBarProps = {
  title?: string;
  count?: number;
  collapse?: { expanded: boolean; toggle: () => void; label?: string };
  placeholder: string;
  query: string;
  onSearch: (value: string) => void;
  action?: { label: string; onClick: () => void };
  standalone?: boolean;
  className?: string;
  children: ReactNode;
};

export function FilterBar({ title, count, collapse, placeholder, query, onSearch, action, standalone, className = "", children }: FilterBarProps) {
  const layout = standalone
    ? panel + " grid grid-cols-2 @2xl:grid-cols-3 @5xl:flex"
    : "flex flex-wrap";
  return <div className={layout + " items-center gap-2 p-4 " + className}>
    {title && <h2 className={heading + " mr-auto shrink-0"}>
      {collapse ? <button type="button" aria-expanded={collapse.expanded} aria-label={collapse.label}
        onClick={collapse.toggle} className="flex cursor-pointer items-center gap-1.5">
        <ChevronDown size={18} className={collapse.expanded ? "" : "-rotate-90"}/>{title}
      </button> : title}
      {count !== undefined && <ResultCount count={count}/>}
    </h2>}
    {collapse?.expanded !== false && <>
      <label className={"relative min-w-0 @5xl:flex-1 " + (standalone ? "col-span-2" : "order-2 w-full @5xl:order-none @5xl:w-auto")}>
        <Search aria-hidden size={16} className="absolute top-3 left-3 text-muted"/>
        <input type="search" aria-label={placeholder} placeholder={placeholder} value={query}
          onChange={event => onSearch(event.target.value)} className={field + " w-full pl-9!"}/>
      </label>
      {children}
      {action && <button type="button" className={primary + (standalone ? " col-span-2 @2xl:col-span-1" : "")} onClick={action.onClick}>
        <Plus size={16} aria-hidden/>{action.label}
      </button>}
    </>}
  </div>;
}

export function FilterSelect({ label, value, onChange, children, className = "" }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
  className?: string;
}) {
  return <select aria-label={label} className={field + " cursor-pointer " + className} value={value}
    onChange={event => onChange(event.target.value)}>{children}</select>;
}
