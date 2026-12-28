import "server-only";

import { googleMeetHost as host } from "./meeting-platform";
const calendarEndpoint = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
const meetEndpoint = "https://meet.googleapis.com/v2/spaces";
const timezone = "America/Santiago";

export function googleMeetCalendarConfig() {
  const clientId = process.env.GOOGLE_MEET_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_MEET_CLIENT_SECRET?.trim();
  const refreshToken = process.env.GOOGLE_MEET_REFRESH_TOKEN?.trim();
  return clientId && clientSecret && refreshToken ? { host, clientId, clientSecret, refreshToken } : null;
}

type Config = NonNullable<ReturnType<typeof googleMeetCalendarConfig>>;
type Booking = { id: string; date: string; time: string; title: string; duration: number };
type CalendarEvent = {
  id?: string;
  organizer?: { email?: string };
  hangoutLink?: string;
  conferenceData?: { createRequest?: { status?: { statusCode?: string } } };
};
type Space = { name?: string; meetingUri?: string; config?: { accessType?: string } };

async function accessToken(config: Config) {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
    body: new URLSearchParams({
      grant_type: "refresh_token", client_id: config.clientId,
      client_secret: config.clientSecret, refresh_token: config.refreshToken,
    }),
  });
  const data = await res.json();
  if (!res.ok || typeof data.access_token !== "string") throw new Error("Google OAuth");
  return data.access_token as string;
}

function api(token: string, url: string, method = "GET", body?: object) {
  return fetch(url, {
    method, cache: "no-store", signal: AbortSignal.timeout(8000),
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    ...(body && { body: JSON.stringify(body) }),
  });
}

function eventTime(date: string, time: string, duration: number) {
  const start = date + "T" + time + ":00";
  const end = new Date(Date.parse(start + "Z") + duration * 60000).toISOString().slice(0, 19);
  return { start: { dateTime: start, timeZone: timezone }, end: { dateTime: end, timeZone: timezone } };
}

function meetingCode(link: string | undefined) {
  if (!link) return null;
  const match = /^https:\/\/meet\.google\.com\/([a-z]{3}-[a-z]{4}-[a-z]{3})$/.exec(link);
  return match?.[1] ?? null;
}

async function changeAccess(token: string, code: string, accessType: "OPEN" | "TRUSTED") {
  const read = await api(token, meetEndpoint + "/" + code);
  if (!read.ok) return false;
  const space: Space = await read.json();
  if (!space.name || !/^spaces\/[A-Za-z0-9_-]+$/.test(space.name) ||
      meetingCode(space.meetingUri) !== code) return false;
  const patch = await api(token, "https://meet.googleapis.com/v2/" + space.name + "?updateMask=config.accessType",
    "PATCH", { config: { accessType } });
  if (!patch.ok) return false;
  const updated: Space = await patch.json();
  return updated.config?.accessType === accessType && meetingCode(updated.meetingUri) === code;
}

// The event ID is derived from the SmartPro request ID so a retry cannot create another conference.
export async function createGoogleMeetMeeting(config: Config, input: Booking) {
  const id = input.id.replaceAll("-", "").toLowerCase();
  if (!/^[a-f0-9]{32}$/.test(id)) return { status: "rejected", error: "Identificador de reserva inválido." } as const;
  try {
    const token = await accessToken(config);
    const response = await api(token, calendarEndpoint + "?conferenceDataVersion=1&sendUpdates=none", "POST", {
      id, summary: input.title, ...eventTime(input.date, input.time, input.duration),
      visibility: "private", reminders: { useDefault: false },
      conferenceData: { createRequest: { requestId: id, conferenceSolutionKey: { type: "hangoutsMeet" } } },
    });
    if (response.status !== 409 && !response.ok) {
      if (response.status >= 400 && response.status < 500 && response.status !== 408 && response.status !== 429)
        return { status: "rejected", error: "Google no autorizó la reserva de Meet." } as const;
      return { status: "unknown" } as const;
    }
    let event: CalendarEvent = response.ok ? await response.json() : {};
    for (let attempt = 0; !meetingCode(event.hangoutLink) && attempt < 4; attempt++) {
      if (event.conferenceData?.createRequest?.status?.statusCode === "failure") break;
      await new Promise(resolve => setTimeout(resolve, 500));
      const result = await api(token, calendarEndpoint + "/" + id);
      if (!result.ok) break;
      event = await result.json();
    }
    const code = meetingCode(event.hangoutLink);
    if (event.id !== id || event.organizer?.email?.toLowerCase() !== config.host || !code) return { status: "unknown" } as const;
    if (!await changeAccess(token, code, "OPEN"))
      return { status: "incomplete", error: "Google creó la cita, pero no confirmó el acceso abierto. No se debe enviar el enlace hasta verificarlo." } as const;
    return { status: "created", eventId: id, joinUrl: event.hangoutLink!,
      accessNotice: "Google Meet confirmó el acceso abierto mediante enlace." } as const;
  } catch {
    return { status: "unknown" } as const;
  }
}

export async function updateGoogleMeetMeeting(config: Config, eventId: string,
  input: { date: string; time: string; title: string; duration: number }) {
  if (!/^[a-f0-9]{32}$/.test(eventId)) return { error: "Identificador de reunión de Meet inválido." };
  try {
    const token = await accessToken(config);
    const res = await api(token, calendarEndpoint + "/" + eventId + "?conferenceDataVersion=1&sendUpdates=none",
      "PATCH", { summary: input.title, ...eventTime(input.date, input.time, input.duration) });
    if (res.ok) return {};
  } catch {}
  return { error: "Google Meet no confirmó el cambio de horario." };
}

export async function deleteGoogleMeetMeeting(config: Config, eventId: string, joinUrl: string) {
  const code = meetingCode(joinUrl);
  if (!/^[a-f0-9]{32}$/.test(eventId) || !code) return { error: "Identificador de reunión de Meet inválido." };
  try {
    const token = await accessToken(config);
    // Consumer accounts support TRUSTED. With no Calendar invitees, the link now requires admission.
    if (!await changeAccess(token, code, "TRUSTED")) return { error: "Google Meet no confirmó el cierre del acceso abierto." };
    const res = await api(token, calendarEndpoint + "/" + eventId + "?sendUpdates=none", "DELETE");
    if (res.ok || res.status === 404 || res.status === 410) return {};
  } catch {}
  return { error: "Google Meet no confirmó la cancelación." };
}
