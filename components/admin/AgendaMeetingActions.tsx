"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { updateCalendarZoomMeetingClient } from "@/app/dashboard/calendario/actions";
import { activityEndpoint, type ActivityEvent, type ActivityNote, type ActivityStatus } from "@/lib/work-activities/calendar";
import type { CalendarClient, CalendarLink } from "./calendar-types";

type Recipient = { id: string; label: string; email: string };
type MeetingDetails = { history: ActivityNote[]; recipients: Recipient[] };

function meetingEndpoint(id: string) {
  return activityEndpoint + "/reuniones/" + encodeURIComponent(id);
}

function useMeetingDetails(id: string, version?: string) {
  const [result, setResult] = useState<{ id: string; version?: string; data?: MeetingDetails; error?: string }>();
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(meetingEndpoint(id), { signal: controller.signal });
        const data = await response.json() as MeetingDetails & { error?: string };
        if (!response.ok) throw new Error(data.error);
        if (!controller.signal.aborted) setResult({ id, version, data });
      } catch {
        if (!controller.signal.aborted) setResult({ id, version, error: "No se pudieron cargar los datos de la reunión." });
      }
    }
    void load();
    return () => controller.abort();
  }, [id, version]);
  return result?.id === id && result.version === version ? result : undefined;
}

export async function saveAgendaMeeting(event: ActivityEvent, change: {
  status?: ActivityStatus; archived?: boolean; schedule?: { start: string; end: string }; recipients?: string[]; requestId: string;
}) {
  const response = await fetch(meetingEndpoint(event.id), {
    method: "PATCH", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ version: event.version, ...change }),
  });
  const data = await response.json() as Pick<ActivityEvent, "start" | "end" | "status" | "version"> & {
    joinUrl: string | null; notices?: { client?: string; internal?: string }; error?: string; accessNotice?: string;
  };
  if (!response.ok) throw new Error(data.error ?? "No se pudo guardar la reunión.");
  return {
    event: { ...event, start: data.start, end: data.end, status: data.status, version: data.version,
      meeting: event.meeting && { ...event.meeting, joinUrl: data.joinUrl } },
    notificationFailed: Object.values(data.notices ?? {}).includes("failed"),
    accessNotice: data.accessNotice,
  };
}

export function AgendaMeetingRecipients({ meeting, value, onChange, disabled }: {
  meeting: ActivityEvent;
  value: { mode: "none" | "select"; ids: string[] } | null;
  onChange: (selection: { mode: "none" | "select"; ids: string[] }) => void;
  disabled: boolean;
}) {
  const name = useId();
  const result = useMeetingDetails(meeting.id, meeting.version);
  const options = result?.data?.recipients ?? [];
  return <fieldset disabled={disabled} className="space-y-2 rounded-xl border border-border p-3 text-sm">
    <legend className="px-1 font-semibold">¿A quién quieres notificar por correo?</legend>
    <label className="flex cursor-pointer items-center gap-2">
      <input type="radio" name={name} checked={value?.mode === "none"} onChange={() => onChange({ mode: "none", ids: [] })}
        className="size-4 accent-primary" />
      A nadie
    </label>
    <label className="flex cursor-pointer items-center gap-2">
      <input type="radio" name={name} checked={value?.mode === "select"} onChange={() => onChange({ mode: "select", ids: [] })}
        className="size-4 accent-primary" />
      Elegir destinatarios
    </label>
    {value?.mode === "select" && <div className="space-y-2 pl-6">
      {!result && <p role="status" className="text-muted">Cargando destinatarios…</p>}
      {result?.error && <p role="alert" className="text-rose-800">{result.error}</p>}
      {result?.data && options.length === 0 && <p className="text-muted">Esta reunión aún no tiene destinatarios disponibles.</p>}
      {options.map(({ id, label, email }) => <label key={id} className="flex cursor-pointer items-start gap-2">
        <input type="checkbox" checked={value.ids.includes(id)}
          onChange={(event) => onChange({ mode: "select", ids: event.target.checked ? [...value.ids, id] : value.ids.filter((item) => item !== id) })}
          className="mt-0.5 size-4 shrink-0 accent-primary" />
        <span className="min-w-0 wrap-anywhere">{label} <span className="text-muted">· {email}</span></span>
      </label>)}
    </div>}
  </fieldset>;
}

const historyDate = new Intl.DateTimeFormat("es-CL", {
  dateStyle: "short", timeStyle: "short", timeZone: "America/Santiago",
});

function normalizeClientName(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("es-CL").trim();
}

export function AgendaMeetingClientEditor({ event, clients, onCancel, onSaved }: {
  event: ActivityEvent;
  clients: CalendarClient[];
  onCancel: () => void;
  onSaved: (link: CalendarLink, version: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [clientKey, setClientKey] = useState(event.clientKey ?? "");
  const [contactId, setContactId] = useState(event.contactId ?? "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const saving = useRef(false);
  const client = clients.find(({ id }) => id === clientKey);
  const contacts = client?.contacts ?? [];
  const normalizedQuery = normalizeClientName(query);
  const options = clients.filter(({ id, name }) => id === clientKey || normalizeClientName(name).includes(normalizedQuery));
  const changed = clientKey !== (event.clientKey ?? "") || contactId !== (event.contactId ?? "");

  async function save(eventForm: FormEvent<HTMLFormElement>) {
    eventForm.preventDefault();
    if (!event.version || !changed || saving.current) return;
    const form = new FormData(eventForm.currentTarget);
    saving.current = true;
    setPending(true);
    setError("");
    try {
      const result = await updateCalendarZoomMeetingClient(event.id, event.version, form);
      if ("error" in result) setError(result.error);
      else onSaved(result.link, result.version);
    } catch {
      setError("No se pudo confirmar el cambio de cliente. Vuelve a abrir la reunión e inténtalo nuevamente.");
    } finally {
      saving.current = false;
      setPending(false);
    }
  }

  return <form onSubmit={save} className="mt-2 space-y-2 rounded-xl border border-border bg-slate-50 p-3">
    <fieldset disabled={pending} className="space-y-2">
      <input type="search" autoFocus aria-label="Buscar cliente" placeholder="Buscar por nombre" value={query}
        onChange={(e) => setQuery(e.target.value)} className="dashboard-field" />
      <label className="block text-sm font-medium">Cliente asociado
        <select name="clientKey" value={clientKey} onChange={(e) => { setClientKey(e.target.value); setContactId(""); }}
          className="dashboard-field mt-1">
          <option value="">Sin cliente asociado</option>
          {clientKey && !client && <option value={clientKey} disabled>Cliente no disponible</option>}
          {options.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>
      {clientKey && <label className="block text-sm font-medium">Contacto (opcional)
        <select name="contactId" value={contactId} onChange={(e) => setContactId(e.target.value)} className="dashboard-field mt-1">
          <option value="">Sin contacto</option>
          {contactId && !contacts.some(({ id }) => id === contactId) && <option value={contactId} disabled>Contacto no disponible</option>}
          {contacts.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>}
    </fieldset>
    {error && <p role="alert" className="text-xs text-rose-800">{error}</p>}
    <div className="flex flex-wrap justify-end gap-2">
      <button type="button" disabled={pending} onClick={onCancel} className="min-h-9 rounded-lg border border-border bg-white px-3 text-sm font-semibold">Cancelar</button>
      <button type="submit" disabled={pending || !changed} className="min-h-9 rounded-lg bg-primary px-3 text-sm font-semibold text-white disabled:opacity-50">
        {pending ? "Guardando…" : "Guardar cliente"}
      </button>
    </div>
  </form>;
}

export function AgendaMeetingHistory({ event }: { event: ActivityEvent }) {
  const result = useMeetingDetails(event.id, event.version);
  return <details className="border-t border-border px-4 py-3 text-sm sm:px-5">
    <summary className="cursor-pointer rounded-md font-semibold focus-visible:outline-2 focus-visible:outline-primary">Historial de cambios</summary>
    {!result && <p role="status" className="mt-1 text-muted">Cargando historial…</p>}
    {result?.error && <p role="alert" className="mt-1 text-rose-800">{result.error}</p>}
    {result?.data && result.data.history.length === 0 && <p className="mt-1 text-muted">Todavía no hay cambios registrados.</p>}
    <ul className="divide-y divide-border">
      {result?.data?.history.map(({ id, authorName, createdAt, content }) => <li key={id} className="space-y-1 py-2">
        <p className="font-medium">{authorName} <time dateTime={createdAt} className="text-xs text-muted">· {historyDate.format(new Date(createdAt))}</time></p>
        <p className="whitespace-pre-wrap wrap-anywhere text-muted">{content}</p>
      </li>)}
    </ul>
  </details>;
}
