import { consumeRateLimit, type RateLimitStore } from "@/lib/api/v1/rate-limit";
import { parseContactForm } from "@/lib/contact/form";
import { registerWebContact } from "@/lib/contact/register";

export const runtime = "nodejs";

const limits: RateLimitStore = new Map();
const maxBytes = 8192;

export async function POST(request: Request) {
  const { headers } = request;
  const site = headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return Response.json({ ok: false }, { status: 403 });
  if (headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
    return Response.json({ ok: false }, { status: 415 });
  }
  if (Number(headers.get("content-length")) > maxBytes) return Response.json({ ok: false }, { status: 413 });

  const now = Date.now();
  for (const [key, bucket] of limits) if (bucket.resetAt <= now) limits.delete(key);
  const ip = headers.get("x-vercel-forwarded-for") ?? headers.get("x-forwarded-for") ?? "local";
  const limit = consumeRateLimit(ip.split(",")[0].trim(), 10, { store: limits, now });
  if (!limit.allowed) {
    return Response.json({ ok: false }, { status: 429, headers: { "Retry-After": "60" } });
  }

  const requestId = headers.get("idempotency-key") ?? "";
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(requestId)) {
    return Response.json({ ok: false }, { status: 400 });
  }
  const form = parseContactForm(await request.json().catch(() => null));
  if (!form) return Response.json({ ok: false }, { status: 400 });

  try {
    await registerWebContact(form, requestId);
    // La respuesta pública no revela si el correo ya tenía una ficha.
    return Response.json({ ok: true, delivered: true });
  } catch {
    console.error("[smartpro:contact] No se pudo registrar la consulta en el CRM.");
    return Response.json({ ok: false }, { status: 503 });
  }
}
