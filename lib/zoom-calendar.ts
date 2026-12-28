import "server-only";
import { newZoomMeetingAccess, zoomAccessNotice } from "./zoom-meeting-access";

function readZoomAccount(prefix: "ZOOM" | "ZOOM_PRIMARY") {
  const accountId = process.env[`${prefix}_ACCOUNT_ID`]?.trim();
  const clientId = process.env[`${prefix}_CLIENT_ID`]?.trim();
  const clientSecret = process.env[`${prefix}_CLIENT_SECRET`]?.trim();
  const host = process.env[`${prefix}_HOST_EMAIL`]?.trim().toLowerCase();
  return accountId && clientId && clientSecret && host ? { accountId, clientId, clientSecret, host } : null;
}

export function zoomCalendarConfig(meetingHost?: string) {
  const primary = readZoomAccount("ZOOM_PRIMARY");
  const existing = readZoomAccount("ZOOM");

  if (meetingHost === undefined) return primary ?? existing;
  const host = meetingHost.trim().toLowerCase();
  if (primary?.host === host) return primary;
  return existing?.host === host ? existing : null;
}

type ZoomCalendarConfig = NonNullable<ReturnType<typeof zoomCalendarConfig>>;

export async function getZoomAccessToken(config: ZoomCalendarConfig): Promise<string> {
  const response = await fetch("https://zoom.us/oauth/token", {
    method: "POST",
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
    headers: {
      Authorization: "Basic " + Buffer.from(config.clientId + ":" + config.clientSecret).toString("base64"),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ grant_type: "account_credentials", account_id: config.accountId }),
  });
  const data = await response.json();
  if (!response.ok || typeof data.access_token !== "string") throw new Error("Zoom OAuth");
  return data.access_token;
}

export async function createZoomMeeting(
  config: ZoomCalendarConfig,
  input: { date: string; time: string; title: string; duration: number },
) {
  let token: string;
  try {
    token = await getZoomAccessToken(config);
  } catch {
    return { status: "rejected", error: "Zoom no autorizó la conexión. Revisa las credenciales y la activación de la aplicación." } as const;
  }

  try {
    const response = await fetch(`https://api.zoom.us/v2/users/${encodeURIComponent(config.host)}/meetings`, {
      method: "POST",
      cache: "no-store",
      signal: AbortSignal.timeout(12000),
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify({
        type: 2,
        topic: input.title,
        start_time: input.date + "T" + input.time + ":00",
        timezone: "America/Santiago",
        duration: input.duration,
        ...newZoomMeetingAccess(),
      }),
    });
    if (response.status >= 400 && response.status < 500 && response.status !== 408) {
      return { status: "rejected", error: "Zoom rechazó la reserva. Revisa el anfitrión y el permiso para crear reuniones." } as const;
    }
    if (!response.ok) return { status: "unknown" } as const;
    const data = await response.json();
    if (!/^\d+$/.test(String(data.id)) || typeof data.join_url !== "string") return { status: "unknown" } as const;
    const url = new URL(data.join_url);
    if (url.protocol !== "https:" || !(url.hostname === "zoom.us" || url.hostname.endsWith(".zoom.us"))) {
      return { status: "unknown" } as const;
    }
    // Las invitaciones solo contienen el enlace de participante. Nunca enviar un
    // enlace sin el código integrado ni sustituirlo por la URL del anfitrión.
    if (url.pathname !== "/j/" + data.id || url.searchParams.has("zak")) return { status: "unknown" } as const;
    if (!url.searchParams.get("pwd")?.trim()) {
      // Revertir únicamente la reserva nueva. Un resultado incierto no se debe reintentar automáticamente.
      if (response.status === 201 && data.type === 2 && data.settings?.use_pmi === false) {
        const rollback = await deleteWithToken(token, String(data.id), 5000);
        if (!rollback.error) {
          return { status: "rejected", error: "No se agendó la reunión. Activa en Zoom la opción de integrar el código de acceso en el enlace de invitación." } as const;
        }
      }
      return { status: "incomplete", error: "Zoom creó la reunión sin incluir el código en el enlace. No se enviaron invitaciones. Revisa la reunión en Zoom antes de volver a agendar." } as const;
    }
    return { status: "created", zoomId: String(data.id), joinUrl: url.toString(),
      accessNotice: zoomAccessNotice(data.settings) } as const;
  } catch {
    return { status: "unknown" } as const;
  }
}

export async function updateZoomMeeting(
  config: ZoomCalendarConfig,
  zoomId: string,
  input: { title: string; duration: number; date?: string; time?: string },
): Promise<{ error?: string }> {
  if (!/^\d+$/.test(zoomId)) return { error: "La reunión no tiene un identificador válido en Zoom." };
  try {
    const token = await getZoomAccessToken(config);
    const response = await fetch(`https://api.zoom.us/v2/meetings/${encodeURIComponent(zoomId)}`, {
      method: "PATCH",
      cache: "no-store",
      signal: AbortSignal.timeout(12000),
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify({
        topic: input.title,
        duration: input.duration,
        ...(input.date && input.time ? { start_time: `${input.date}T${input.time}:00`, timezone: "America/Santiago" } : {}),
      }),
    });
    if (response.status === 204) return {};
    if (response.status === 401 || response.status === 403) {
      return { error: "Zoom no autorizó la edición. Revisa el permiso para modificar reuniones." };
    }
  } catch {
    return { error: "Zoom no confirmó el cambio. Guarda nuevamente para sincronizar la reunión." };
  }
  return { error: "Zoom no confirmó el cambio. Revisa la reunión y vuelve a intentarlo." };
}

export async function deleteZoomMeeting(config: ZoomCalendarConfig, zoomId: string): Promise<{ error?: string }> {
  if (!/^\d+$/.test(zoomId)) return { error: "La reunión no tiene un identificador válido en Zoom." };

  let token: string;
  try {
    token = await getZoomAccessToken(config);
  } catch {
    return { error: "Zoom no autorizó la conexión. Revisa la configuración de la aplicación." };
  }

  return deleteWithToken(token, zoomId, 12000);
}

async function deleteWithToken(token: string, zoomId: string, timeout: number): Promise<{ error?: string }> {
  const unconfirmed = { error: "Zoom no confirmó la eliminación. Vuelve a intentarlo." };
  try {
    const url = new URL(`https://api.zoom.us/v2/meetings/${encodeURIComponent(zoomId)}`);
    url.searchParams.set("schedule_for_reminder", "false");
    url.searchParams.set("cancel_meeting_reminder", "false");
    const response = await fetch(url, {
      method: "DELETE",
      cache: "no-store",
      signal: AbortSignal.timeout(timeout),
      headers: { Authorization: "Bearer " + token },
    });

    if (response.status === 204) return {};
    if (response.status === 404) {
      const data = await response.json().catch(() => null);
      if (data?.code === 3001) return {};
    }
    if (response.status === 401 || response.status === 403) {
      return { error: "Zoom no autorizó la eliminación. Revisa el permiso para eliminar reuniones." };
    }
  } catch {
    return unconfirmed;
  }

  return unconfirmed;
}
