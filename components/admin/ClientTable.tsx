import { ChevronLeft, ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { tableHead } from "./TrackingUI";

export type ClientColumn<Row> = {
  title: string;
  cell: (row: Row) => ReactNode;
  align?: "left" | "center" | "right";
  wide?: boolean;
};

const alignment = { left: "text-left", center: "@4xl:text-center", right: "@4xl:text-right" };

export function ClientTable<Row extends { id: string }>({ label, columns, rows, empty }: {
  label: string;
  columns: ClientColumn<Row>[];
  rows: Row[];
  empty: ReactNode;
}) {
  if (!rows.length) return <div role="status" className="border-t border-border p-8 text-center text-sm text-muted">{empty}</div>;
  return <table aria-label={label} className="block w-full text-sm tabular-nums @4xl:table">
    <thead className={tableHead + " hidden border-y border-border @4xl:table-header-group"}>
      <tr>{columns.map(({title, align}) => <th key={title} scope="col"
        className={"px-2 py-3 font-semibold first:pl-4 last:pr-4 " + alignment[align ?? "left"]}>{title}</th>)}</tr>
    </thead>
    <tbody className="block @4xl:table-row-group">
      {rows.map(row => <tr key={row.id} className="grid grid-cols-2 items-center gap-3 border-t border-border p-4 hover:bg-violet-50/40 @4xl:table-row">
        {columns.map(({ title, cell, align, wide }) => <td key={title}
          className={"min-w-0 wrap-anywhere @4xl:px-2 @4xl:py-3 @4xl:first:pl-4 @4xl:last:pr-4 " + alignment[align ?? "left"] + (wide ? " col-span-2" : "")}>
          <span className="mb-1 block text-xs text-muted @4xl:hidden">{title}</span>
          {cell(row)}
        </td>)}
      </tr>)}
    </tbody>
  </table>;
}

export function Pagination({ total, page, pageSize, label, onPage, children }: {
  total: number; page: number; pageSize: number; label: string;
  onPage: (page: number) => void; children?: ReactNode;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const button = "grid size-8 cursor-pointer place-items-center rounded-lg hover:bg-violet-50 disabled:cursor-default disabled:opacity-30";
  return <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-2 text-xs text-muted">
    <span aria-live="polite">{total ? (page - 1) * pageSize + 1 + "–" + Math.min(page * pageSize, total) + " de " : ""}{total} {label}</span>
    <nav aria-label={"Paginación de " + label} className="flex flex-wrap items-center gap-2 font-semibold text-primary">
      {children}
      <button type="button" className={button} disabled={page <= 1} aria-label="Página anterior" onClick={() => onPage(page - 1)}><ChevronLeft size={16}/></button>
      <span>{page} / {pages}</span>
      <button type="button" className={button} disabled={page >= pages} aria-label="Página siguiente" onClick={() => onPage(page + 1)}><ChevronRight size={16}/></button>
    </nav>
  </footer>;
}
