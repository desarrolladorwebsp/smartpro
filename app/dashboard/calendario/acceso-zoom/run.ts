"use server";
import { createHash } from "node:crypto";
import { headers } from "next/headers";
import { requireAdminRole } from "@/lib/auth";
import { calendarMinuteInChile, calendarToday } from "@/lib/calendar-slots";
import { prisma } from "@/lib/db";
import { createZoomMeeting, deleteZoomMeeting, getZoomAccessToken, zoomCalendarConfig } from "@/lib/zoom-calendar";

type Row = { host: string; date: Date; time: string; zoomId: string | null; joinUrl: string | null };
const desired = { join_before_host: true, waiting_room: false, jbh_time: 5 };

async function inspect(row: Row, token: string, apply: boolean) {
  const { zoomId, joinUrl, host } = row;
  if (!zoomId || !joinUrl || !/^\d+$/.test(zoomId)) return "Sin reserva completa";
  const link = new URL(joinUrl);
  if (link.protocol !== "https:" || !/(^|\.)zoom\.us$/.test(link.hostname) || link.pathname !== "/j/" + zoomId ||
      !link.searchParams.get("pwd") || link.searchParams.has("zak")) return "Sin enlace protegido compatible";
  const endpoint = "https://api.zoom.us/v2/meetings/" + zoomId;
  const auth = { Authorization: "Bearer " + token, "Content-Type": "application/json" };
  const read = async () => {
    const res = await fetch(endpoint, { headers: auth, cache: "no-store", signal: AbortSignal.timeout(8000) });
    const data = await res.json();
    if (!res.ok) return { error: "Lectura HTTP " + res.status + " código " + Number(data.code) };
    if (String(data.id) !== zoomId || data.join_url !== joinUrl) return { error: "Enlace remoto diferente" };
    if (data.host_email?.toLowerCase() !== host.toLowerCase() || data.type !== 2 || data.settings?.use_pmi === true)
      return { error: "Anfitrión o tipo distinto" };
    if (data.status === "started" || !(Date.parse(data.start_time) > Date.now())) return { error: "En curso o pasada" };
    const detail = JSON.stringify({ anticipado: data.settings?.join_before_host, minutos: data.settings?.jbh_time,
      espera: data.settings?.waiting_room, personal: data.settings?.use_pmi, autenticacion: data.settings?.meeting_authentication });
    return { detail, ready: Object.entries(desired).every(([key, value]) => data.settings?.[key] === value),
      password: data.password, start: data.start_time, auth: data.settings?.meeting_authentication === true };
  };
  const before = await read();
  if (before.error) return before.error;
  if (before.ready) return before.auth ? "Verificada con autenticación" : "Verificada";
  if (!apply) return "Requiere ajuste " + before.detail;
  const res = await fetch(endpoint, { method: "PATCH", headers: auth, cache: "no-store",
    signal: AbortSignal.timeout(9500), body: JSON.stringify({ settings: desired }) });
  if (res.status !== 204) return "Edición HTTP " + res.status;
  const after = await read();
  if (after.error || after.password !== before.password || after.start !== before.start)
    return "Detener y revisar " + (after.error || "código u horario");
  return after.ready ? "Actualizada y verificada" : "Ajuste no confirmado por Zoom " + after.detail;
}

async function probe() {
  const config = zoomCalendarConfig();
  if (!config) return "Sin conexión";
  const date = new Date(calendarMinuteInChile(new Date()) + 7 * 86400000).toISOString().slice(0, 10);
  const test = await createZoomMeeting(config, { date, time: "06:15", duration: 15, title: "SmartPro · Prueba técnica temporal sin invitados" });
  if (test.status !== "created") return test.status === "unknown" ? "Falta confirmar la creación" : test.error;
  let check = "Lectura no disponible";
  let removed = false;
  try {
    const token = await getZoomAccessToken(config);
    const row = { ...test, host: config.host, date: new Date(date), time: "06:15" };
    check = await inspect(row, token, false);
    if (check.startsWith("Requiere ajuste")) {
      check += "\nEdición de prueba " + await inspect(row, token, true);
      await new Promise(resolve => setTimeout(resolve, 1600));
      check += "\nSegunda lectura " + await inspect(row, token, false);
    }
    try {
      const response = await fetch("https://api.zoom.us/v2/users/" + encodeURIComponent(config.host) + "/settings", {
        headers: { Authorization: "Bearer " + token }, cache: "no-store", signal: AbortSignal.timeout(5500),
      });
      const defaults = await response.json();
      check += "\nConfiguración de usuario " + response.status + " " + JSON.stringify({
        anticipado: defaults.schedule_meeting?.join_before_host, minutos: defaults.schedule_meeting?.jbh_time,
        espera: defaults.in_meeting?.waiting_room,
      });
    } catch { check += "\nSin lectura de configuración"; }
  } catch {
    check = "Error de lectura";
  } finally {
    removed = !(await deleteZoomMeeting(config, test.zoomId)).error;
  }
  return [test.accessNotice, check, removed ? "Prueba retirada" : "Revisar eliminación"].join("\n");
}

export async function run(_previous: string, form: FormData) {
  await requireAdminRole();
  if (process.env.VERCEL_ENV !== "production" || (await headers()).get("host") !== "smartpro.cl" ||
      Date.now() >= Date.parse("2026-12-29T03:00:00Z") || !prisma) return "Operación no disponible";
  const mode = form.get("mode");
  if (mode === "Probar y retirar cita de prueba") return probe();
  const apply = mode === "Aplicar ingreso desde 5 minutos antes";
  if (!apply && mode !== "Revisar") return "Operación no válida";
  const now = new Date();
  const rows = await prisma.calendarZoomMeeting.findMany({
    where: { deletedAt: null, status: { in: ["pending", "confirmed"] }, date: { gte: new Date(calendarToday(now)) } },
    select: { date: true, time: true, host: true, joinUrl: true, zoomId: true },
    orderBy: [{ date: "asc" }, { time: "asc" }, { id: "asc" }],
  });
  const future = rows.filter(row => row.date.getTime() + Date.parse("1970-01-01T" + row.time + ":00Z") > calendarMinuteInChile(now));
  const digest = createHash("sha256").update(JSON.stringify(future.map(r => [r.zoomId, r.joinUrl]))).digest("hex").slice(0, 20);
  const tokens = new Map<string, string>();
  const counts = new Map<string, number>();
  const started = Date.now();
  for (const row of future) {
    if (Date.now() - started > 130000) break;
    let outcome = "Cuenta no disponible";
    try {
      const config = zoomCalendarConfig(row.host);
      if (config) {
        const token = tokens.get(row.host) ?? await getZoomAccessToken(config);
        tokens.set(row.host, token);
        outcome = await inspect(row, token, apply);
      }
    } catch {
      outcome = "Error de consulta";
    }
    counts.set(outcome, (counts.get(outcome) ?? 0) + 1);
    if (outcome.startsWith("Detener") || outcome.includes("429") || (apply && outcome === "Error de consulta")) break;
  }
  return [mode, "Total futuro " + future.length, "Huella de enlaces " + digest,
    ...Array.from(counts, ([label, n]) => label + " " + n)].join("\n");
}
