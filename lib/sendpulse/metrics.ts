import { calendarToday } from "../calendar-slots";
import type { SalesPeriod } from "../sales/summary";

export type LeadRow = {
  capturedAt: Date;
  pending: number | bigint;
  quoted: number | bigint;
  converted: number | bigint;
};

export function intakeMonths({ year, month }: SalesPeriod) {
  return Array.from({ length: 6 }, (_, index) =>
    new Date(Date.UTC(year, month - 6 + index, 1)).toISOString().slice(0, 7));
}

// Find the first instant of the Chilean date, including months with a midnight DST jump.
export function chileStart(day: string) {
  let low = Date.parse(day + "T00:00:00Z");
  let high = low + 8 * 3600000;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (calendarToday(new Date(mid)) < day) low = mid + 1;
    else high = mid;
  }
  return new Date(low);
}

export function summarizeLeads(period: SalesPeriod, rows: LeadRow[], now: Date) {
  const months = intakeMonths(period).map(key => ({ key, count: 0 }));
  const today = calendarToday(now);
  const current = months[5].key === today.slice(0, 7);
  const days = current ? Math.min(Number(today.slice(8)), new Date(Date.UTC(period.year, period.month - 1, 0)).getUTCDate()) : 31;
  let pending = 0, quoted = 0, converted = 0, previous = 0, comparable = 0;
  for (const row of rows) {
    if (row.capturedAt > now) continue;
    const date = calendarToday(row.capturedAt);
    const index = months.findIndex(month => month.key === date.slice(0, 7));
    if (index < 0) continue;
    months[index].count++;
    const included = Number(date.slice(8)) <= days;
    if (index === 4 && included) previous++;
    if (index !== 5) continue;
    if (included) comparable++;
    if (row.quoted) quoted++;
    if (row.converted) converted++;
    if (row.pending && !row.quoted && !row.converted) pending++;
  }
  const total = months[5].count;
  return {
    months, total, pending, quoted, converted,
    conversion: total ? converted / total : null,
    growth: previous ? (comparable - previous) / previous : null,
    days: current ? days : null,
  };
}
