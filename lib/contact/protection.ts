import { createHmac } from "node:crypto";
import { getPrismaClient } from "../db";
import type { ContactForm } from "./form";

function mixedWord(value: string) {
  return /^[A-Za-z]{14,}$/.test(value) &&
    (value.match(/[A-Z]/g)?.length ?? 0) >= 3 &&
    (value.match(/[a-z]/g)?.length ?? 0) >= 3;
}

export function contactSignal(form: ContactForm, trap: unknown) {
  if (typeof trap === "string" && trap.trim()) return "Campo de control completado";
  if (mixedWord(form.message) && (mixedWord(form.name) || /^[a-z]+ LLC$/i.test(form.company)))
    return "Texto aleatorio en varios campos";
  return null;
}

export async function verifyContact(token: unknown): Promise<string | null> {
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret || !process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() ||
      (process.env.VERCEL_ENV === "production" && /^[123]x0{10}/.test(secret)))
    return "Verificación sin configurar";
  if (typeof token !== "string" || !token || token.length > 2048) return "Sin verificación";
  try {
    const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST", body: new URLSearchParams({ secret, response: token }),
      signal: AbortSignal.timeout(4500), cache: "no-store", redirect: "error",
    });
    if (!response.ok) return "Verificación no disponible";
    const result = await response.json();
    if (result.success === true && result.action === "contact" &&
        ["smartpro.cl", "www.smartpro.cl"].includes(result.hostname)) return null;
    return "Verificación no válida";
  } catch {
    return "Verificación no disponible";
  }
}

// Contadores compartidos. El bloqueo del INSERT dura hasta la lectura del contador.
export async function allowContact(ip: string, now = Date.now()) {
  const db = getPrismaClient();
  if (!db) throw new Error("CRM no disponible");
  const window = Math.floor(now / 60000);
  const id = createHmac("sha256", process.env.TURNSTILE_SECRET_KEY || process.env.ADMIN_SESSION_SECRET || "local")
    .update("contact:" + window + ":" + ip).digest("hex");
  const expiresAt = new Date((window + 1) * 60000);
  const [, bucket] = await db.$transaction([
    db.$executeRaw`INSERT INTO ContactRateWindow (id, hits, expiresAt) VALUES (${id}, 1, ${expiresAt})
      ON DUPLICATE KEY UPDATE hits = hits + 1`,
    db.contactRateWindow.findUniqueOrThrow({ where: { id } }),
  ]);
  if (bucket.hits === 1) {
    try {
      await db.$executeRaw`DELETE FROM ContactRateWindow WHERE expiresAt <= UTC_TIMESTAMP(3) LIMIT 100`;
      await db.$executeRaw`DELETE FROM ContactReview WHERE reviewedAt < UTC_TIMESTAMP(3) - INTERVAL 30 DAY LIMIT 100`;
    } catch {
      // La limpieza es independiente de la recepción del formulario.
      console.warn("[smartpro:contact] No se completó la limpieza de registros vencidos.");
    }
  }
  return bucket.hits <= 10;
}
