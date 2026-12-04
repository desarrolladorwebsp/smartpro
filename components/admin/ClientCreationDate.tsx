const format = new Intl.DateTimeFormat("es-CL", { dateStyle: "medium", timeZone: "America/Santiago" });
const formatWithTime = new Intl.DateTimeFormat("es-CL", {
  dateStyle: "short", timeStyle: "short", hourCycle: "h23", timeZone: "America/Santiago",
});

export function ClientCreationDate({ createdAt, showTime = false }: { createdAt?: string | Date | null; showTime?: boolean }) {
  if (!createdAt) return "Sin fecha registrada";
  const date = new Date(createdAt);
  return <time dateTime={date.toISOString()}>{(showTime ? formatWithTime : format).format(date)}</time>;
}
