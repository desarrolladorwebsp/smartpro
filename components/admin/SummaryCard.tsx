import { Clock3, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

type SummaryCardProps = {
  icon: LucideIcon;
  tone: string;
  label: string;
  value: ReactNode;
  hours?: string;
  className?: string;
} & (
  | { onSelect: () => void; selected: boolean }
  | { onSelect?: never; selected?: never }
);

/** Area filters are buttons. Team metrics are read-only definition list entries. */
export function SummaryCard({ icon: Icon, tone, label, value, hours, selected, onSelect, className = "" }: SummaryCardProps) {
  const base = "@container/card grid min-h-16 min-w-0 grid-cols-[clamp(2rem,21%,3.5rem)_minmax(0,1fr)] grid-rows-[auto_auto] overflow-hidden rounded-2xl border text-left shadow-sm " + className;
  const band = (
    <span aria-hidden className={"row-span-2 grid self-stretch place-items-center " + (selected ? "bg-white/15" : tone)}>
      <Icon size={19} className="@[180px]/card:size-[22px]" />
    </span>
  );
  const name = <span className="min-w-0 self-end px-1.5 pt-2 pb-0.5 text-[13px] leading-tight font-bold tracking-tight wrap-anywhere @[146px]/card:text-sm @[180px]/card:px-2 @[190px]/card:text-base">{label}</span>;
  const metric = "min-w-0 self-start pl-1.5 pr-1 pt-0.5 pb-2 leading-tight tracking-tight wrap-anywhere @[180px]/card:px-2";

  if (!onSelect) {
    return <div className={base + " border-border bg-white"}>
      <dt className="contents">{band}{name}</dt>
      <dd className={metric + " tabular-nums text-sm font-bold @[148px]/card:text-base @[180px]/card:text-lg"}>{value}</dd>
    </div>;
  }

  return (
    <button type="button" aria-pressed={selected} onClick={onSelect}
      className={base + " cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary " +
        (selected ? "border-primary bg-gradient-to-br from-primary-hover to-primary text-white" : "border-border bg-white hover:border-primary/50 hover:bg-violet-50")}>
      {band}{name}
      <span className={metric + " flex flex-wrap items-center gap-x-0.5 gap-y-0.5 @[160px]/card:gap-x-1 font-medium @[184px]/card:text-[13px] @[212px]/card:text-sm " + (hours ? "text-[11px] @[170px]/card:text-xs" : "text-xs")}>
        <span>{value}</span>
        {hours && <span className="inline-flex items-center gap-0.5 whitespace-nowrap font-bold">
          <Clock3 size={12} aria-hidden className={selected ? "text-white" : "text-primary"} />
          <span className="sr-only">Tiempo pendiente </span>{hours}
        </span>}
      </span>
    </button>
  );
}
