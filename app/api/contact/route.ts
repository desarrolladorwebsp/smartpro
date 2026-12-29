import { after } from "next/server";
import { recordContactConversion } from "@/lib/measurement/internal/repository";
import { allowContact, contactSignal, verifyContact } from "@/lib/contact/protection";
import { parseContactForm } from "@/lib/contact/form";
import { registerWebContact } from "@/lib/contact/register";

export const runtime = "nodejs";

const maxBytes = 8192;

export async function POST(request: Request) {
  const { headers } = request;
  const site = headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return Response.json({ ok: false }, { status: 403 });
  if (headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
    return Response.json({ ok: false }, { status: 415 });
  }
  if (Number(headers.get("content-length")) > maxBytes) return Response.json({ ok: false }, { status: 413 });

  const requestId = headers.get("idempotency-key") ?? "";
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(requestId)) {
    return Response.json({ ok: false }, { status: 400 });
  }
  const raw = await request.text().catch(() => "");
  if (Buffer.byteLength(raw) > maxBytes) return Response.json({ ok: false }, { status: 413 });
  let body;
  try { body = JSON.parse(raw); } catch { return Response.json({ ok: false }, { status: 400 }); }
  const form = parseContactForm(body);
  if (!form) return Response.json({ ok: false }, { status: 400 });

  try {
    const ip = headers.get("x-vercel-forwarded-for") ?? headers.get("x-forwarded-for") ?? "local";
    if (!await allowContact(ip.split(",")[0].trim())) {
      return Response.json({ ok: false }, { status: 429, headers: { "Retry-After": "60" } });
    }
    const reason = contactSignal(form, body.website) ?? await verifyContact(body.turnstile);
    const status = await registerWebContact(form, requestId, reason);
    if (status === "review") {
      return Response.json({ ok: true, delivered: false, review: true }, { status: 202 });
    }
    after(() => recordContactConversion(request, requestId));
    // La respuesta pública no revela si el correo ya tenía una ficha.
    return Response.json({ ok: true, delivered: true, duplicate: status === "duplicate" });
  } catch {
    console.error("[smartpro:contact] No se pudo registrar la consulta en el CRM.");
    return Response.json({ ok: false }, { status: 503 });
  }
}
