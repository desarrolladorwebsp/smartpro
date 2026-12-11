"use client";

import { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { calendarTimeSlots, formatCalendarTime, parseCalendarDate } from "@/lib/calendar-slots";
import { activityEndpoint, activityTime, parseActivityTime } from "@/lib/work-activities/calendar";
import type { CalendarParticipant } from "./calendar-types";

export function CalendarZoomConflict({ date, time, duration, participantIds, participants, meetingId }: {
  date: string; time: string; duration: number;
  participantIds: string[]; participants: CalendarParticipant[]; meetingId?: string;
}) {
  const [result, setResult] = useState<{ query: string; ids: string[]; error?: boolean }>();
  const start = parseActivityTime(`${date}T${time}`);
  const params = start && duration > 0 && duration <= 1440 ? new URLSearchParams({
    start: activityTime(start), end: activityTime(new Date(start.getTime() + duration * 60_000)), organizer: "1",
    ...(meetingId ? { editing: meetingId, editingKind: "meeting" } : {}),
  }) : null;
  participantIds.forEach((id) => params?.append("assignee", id));
  const query = params?.toString() ?? "";
  const current = result?.query === query ? result : null;

  useEffect(() => {
    if (!query) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(activityEndpoint + "?" + query, { signal: controller.signal });
        if (!response.ok) throw new Error();
        const { conflicts } = await response.json() as { conflicts: { assigneeIds: string[] }[] };
        if (!controller.signal.aborted) setResult({ query, ids: [...new Set(conflicts.flatMap(({ assigneeIds }) => assigneeIds))] });
      } catch {
        if (!controller.signal.aborted) setResult({ query, ids: [], error: true });
      }
    }, 180);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [query]);

  if (!query) return null;
  if (!current) return <p role="status" className="text-xs text-muted">Revisando cruces de horario…</p>;
  if (current.error) return <p role="status" className="text-sm text-muted">No pudimos revisar los cruces. Puedes guardar la reunión.</p>;
  if (!current.ids.length) return null;
  const names = participants.filter(({ id }) => current.ids.includes(id)).map(({ name }) => name);
  return <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
    <p className="flex items-center gap-2 font-semibold"><AlertTriangle size={16} aria-hidden="true" /> Cruce de horario</p>
    <p className="mt-1">{names.length ? names.join(", ") + " · " : ""}Hay otro evento en ese horario. Puedes guardar la reunión.</p>
  </div>;
}

export function CalendarScheduleFields({ initialDate, minDate, initialTime = "", allowUntimed = false, activityId, kind }: {
  initialDate: string;
  minDate?: string;
  initialTime?: string;
  allowUntimed?: boolean;
  activityId?: string;
  kind?: "zoom" | "reminder";
}) {
  const [date, setDate] = useState(initialDate);
  const [time, setTime] = useState(initialTime);
  const [availability, setAvailability] = useState<{ date: string; occupied: string[] | null } | null>(null);
  const validDate = Boolean(parseCalendarDate(date));
  const status = availability?.date === date ? availability : null;
  const occupied = new Set(status?.occupied ?? []);
  const slots = initialTime && !calendarTimeSlots.includes(initialTime) ? [...calendarTimeSlots, initialTime].sort() : calendarTimeSlots;

  useEffect(() => {
    if (!validDate || kind === "zoom") return;
    const controller = new AbortController();

    async function loadAvailability() {
      try {
        const params = new URLSearchParams({ date });
        if (activityId && kind) { params.set("activityId", activityId); params.set("kind", kind); }
        const response = await fetch(`/api/calendar/occupied-slots?${params}`, { signal: controller.signal });
        if (!response.ok) throw new Error("Agenda no disponible.");
        const result: { occupied: string[] } = await response.json();
        if (!controller.signal.aborted) setAvailability({ date, occupied: result.occupied });
      } catch {
        if (!controller.signal.aborted) setAvailability({ date, occupied: null });
      }
    }

    void loadAvailability();
    return () => controller.abort();
  }, [date, validDate, activityId, kind]);

  return (
    <div className="grid items-start gap-3 sm:grid-cols-2">
      <label className="block text-sm font-medium">
        Fecha
        <input name="date" type="date" required defaultValue={initialDate} min={minDate}
          onInput={(event) => { setDate(event.currentTarget.value); setAvailability(null); }} className="dashboard-field mt-1.5" />
      </label>
      <div>
        <label className="block text-sm font-medium">
          Hora de Chile
          <select name="time" required={!allowUntimed} value={time} onChange={(event) => setTime(event.target.value)}
            data-occupied={occupied.has(time) ? "" : undefined} className="dashboard-field calendar-time-select mt-1.5">
            <option value="" disabled={!allowUntimed}>{allowUntimed ? "Sin hora" : "Elige una hora"}</option>
            {slots.map((slot) => (
              <option key={slot} value={slot} data-occupied={occupied.has(slot) ? "" : undefined}>
                {formatCalendarTime(slot)}{occupied.has(slot) ? " · Ocupado" : ""}
              </option>
            ))}
          </select>
        </label>
        {kind !== "zoom" && validDate && !status && <p role="status" className="mt-1 text-xs text-muted">Consultando agenda…</p>}
        {status && !status.occupied && <p role="status" className="mt-1 text-xs text-amber-800">No se pudo consultar la agenda.</p>}
      </div>
    </div>
  );
}
