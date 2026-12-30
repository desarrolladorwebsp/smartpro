// Node 22+. No importar desde el navegador. El kit sustituye los marcadores al descargar.
import { createHash, createHmac } from "node:crypto";
const base = "__SMARTPRO_BASE__";
const domain = "__CLIENT_DOMAIN__";
const actions = __ALLOWED_ACTIONS__;
const paths = __ALLOWED_PAGES__;
let verifiedKey;
const sha = (text) => createHash("sha256").update(text).digest("hex");
async function send(operation, event) {
  const secret = process.env.SMARTPRO_ANALYTICS_SECRET;
  if (!secret) throw new Error("Falta SMARTPRO_ANALYTICS_SECRET");
  if (event && verifiedKey !== secret) await verify();
  const body = event ? JSON.stringify(event) : "";
  const method = event ? "POST" : "GET";
  const route = "/api/v1/analytics/" + operation;
  const timestamp = String(Math.floor(Date.now() / 1000));
  const digest = sha(body);
  const payload = ["v1", timestamp, method, route, digest].join("\n");
  const signature = createHmac("sha256", secret).update(payload).digest("hex");
  const response = await fetch(base + route, {
    method,
    body: body || undefined,
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
    headers: {
      "X-SmartPro-Site": domain,
      Authorization: "Bearer " + secret,
      "X-SmartPro-Timestamp": timestamp,
      "X-SmartPro-Signature": "v1=" + signature,
      ...(body ? { "Content-Type": "application/json", "Idempotency-Key": digest } : {}),
    },
  });
  if (!response.ok) throw new Error("Error de analítica HTTP " + response.status);
  return (await response.json()).data;
}
export async function verify() {
  const data = await send("verify");
  if (!data.connected || data.domain !== domain) throw new Error("La credencial no corresponde a este dominio");
  verifiedKey = process.env.SMARTPRO_ANALYTICS_SECRET;
  return data;
}
// Únicamente después de confirmar la operación en el servidor y verificar el consentimiento.
// Conservar y reutilizar el mismo UUID del evento en cada reintento.
export function confirmConversion(event) {
  if (!["lead", "booking", "purchase"].includes(event.name)) throw new Error("Tipo de conversión inválido");
  const { id, sessionId, visitorId, path, name, value, device, channel } = event;
  return send("conversions", { id, sessionId, visitorId, path, name, value, device, channel });
}
// Montar como POST /api/medicion. Ambos callbacks son obligatorios y se ejecutan en el servidor.
export async function receive(request, { consented, withinLimit }) {
  if (
    request.method !== "POST" ||
    request.headers.get("origin") !== "https://" + domain ||
    request.headers.get("content-type")?.split(";")[0] !== "application/json" ||
    !(await consented(request)) ||
    !(await withinLimit(request))
  )
    return new Response(null, { status: 403 });
  const length = Number(request.headers.get("content-length"));
  if (!length || length > 16384 || !request.body) return new Response(null, { status: 413 });
  const reader = request.body.getReader();
  let size = 0;
  const bytes = [];
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 16384) {
      await reader.cancel();
      return new Response(null, { status: 413 });
    }
    bytes.push(value);
  }
  let list;
  try {
    list = JSON.parse(Buffer.concat(bytes).toString("utf8"));
  } catch {
    return new Response(null, { status: 400 });
  }
  if (
    !Array.isArray(list) ||
    !list.length ||
    list.length > 20 ||
    !list.every(
      (e) =>
        e &&
        actions.includes(e.name) &&
        paths.includes(e.path) &&
        [e.id, e.sessionId, e.visitorId].every(
          (k) =>
            typeof k === "string" &&
            /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(k),
        ) &&
        (e.channel === undefined || __CHANNELS__.includes(e.channel)) &&
        (e.device === undefined || __DEVICES__.includes(e.device)) &&
        (e.value === undefined || Number.isSafeInteger(e.value)) &&
        Object.keys(e).every((k) =>
          ["id", "sessionId", "visitorId", "name", "path", "value", "device", "channel"].includes(k),
        ),
    )
  )
    return new Response(null, { status: 422 });
  try {
    await send("batch", { events: list });
    return new Response(null, { status: 204 });
  } catch {
    return new Response(null, { status: 502 });
  }
}
