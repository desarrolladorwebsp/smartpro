import { parseCalendarDate } from "@/lib/calendar-slots";

export const hostingWeekdays = [
  { short: "Lun", full: "Lunes" }, { short: "Mar", full: "Martes" },
  { short: "Mié", full: "Miércoles" }, { short: "Jue", full: "Jueves" },
  { short: "Vie", full: "Viernes" }, { short: "Sáb", full: "Sábado" },
  { short: "Dom", full: "Domingo" },
];

const shortDate = new Intl.DateTimeFormat("es-CL", { dateStyle: "medium", timeZone: "UTC" });
const fullDate = new Intl.DateTimeFormat("es-CL", { dateStyle: "full", timeZone: "UTC" });
const monthLabel = new Intl.DateTimeFormat("es-CL", { month: "long", year: "numeric", timeZone: "UTC" });
const dateKey = (value: Date) => value.toISOString().slice(0, 10);

export function hostingDateLabel(value: string, detailed = false) {
  const date = parseCalendarDate(value);
  return date ? (detailed ? fullDate : shortDate).format(date) : value;
}

export function hostingMonthLabel(value: string) {
  const date = parseCalendarDate(value);
  return date ? monthLabel.format(date) : value;
}

export function offsetHostingDate(value: string, days: number) {
  const date = parseCalendarDate(value);
  if (!date) return "";
  date.setUTCDate(date.getUTCDate() + days);
  return dateKey(date);
}

export function moveHostingMonth(value: string, step: number) {
  const date = parseCalendarDate(value);
  if (!date) return value;
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + step);
  return dateKey(date);
}

export function hostingMonthDays(value: string) {
  const date = parseCalendarDate(moveHostingMonth(value, 0));
  if (!date) return [];
  const leading = (date.getUTCDay() + 6) % 7;
  const month = date.getUTCMonth();
  const lastDay = new Date(date);
  lastDay.setUTCMonth(month + 1, 0);
  const cells = Math.ceil((leading + lastDay.getUTCDate()) / 7) * 7;
  return Array.from({ length: cells }, (_, index) => {
    const cell = new Date(date);
    cell.setUTCDate(index + 1 - leading);
    return { key: dateKey(cell), day: cell.getUTCDate(), currentMonth: cell.getUTCMonth() === month };
  });
}

export function suggestedHostingEnd(value: string, durationMonths: number) {
  const start = parseCalendarDate(value);
  if (!start || !Number.isInteger(durationMonths) || durationMonths < 1) return "";
  const end = new Date(start);
  end.setUTCMonth(end.getUTCMonth() + durationMonths, 1);
  const lastDay = new Date(end);
  lastDay.setUTCMonth(lastDay.getUTCMonth() + 1, 0);
  // The end date is inclusive, so consecutive periods can start the following day.
  end.setUTCDate(Math.min(start.getUTCDate() - 1, lastDay.getUTCDate()));
  return dateKey(end);
}
