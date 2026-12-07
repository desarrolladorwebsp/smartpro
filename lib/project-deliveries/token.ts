import { createHmac, timingSafeEqual } from "node:crypto";

export const PROJECT_DELIVERY_LINK_DAYS = 30;
const linkLifetimeSeconds = PROJECT_DELIVERY_LINK_DAYS * 24 * 60 * 60;
const deliveryIdPattern = /^[a-zA-Z0-9_-]{1,191}$/;
const tokenPattern = /^([a-zA-Z0-9_-]{1,191})\.([0-9]{1,12})\.([a-zA-Z0-9_-]{43})$/;

function signature(payload: string, secret: string) {
  return createHmac("sha256", secret).update(`smartpro:project-delivery:v1:${payload}`).digest("base64url");
}

export function createProjectDeliveryToken(deliveryId: string, now = new Date()): string {
  const secret = process.env.ADMIN_SESSION_SECRET?.trim();
  if (!secret) throw new Error("Falta configurar la clave para los enlaces de entrega.");
  if (!deliveryIdPattern.test(deliveryId) || !Number.isFinite(now.getTime())) throw new Error("La entrega no es válida.");
  const payload = `${deliveryId}.${Math.floor(now.getTime() / 1_000) + linkLifetimeSeconds}`;
  return `${payload}.${signature(payload, secret)}`;
}

export function readProjectDeliveryToken(token: string, now = new Date()): string | null {
  const secret = process.env.ADMIN_SESSION_SECRET?.trim();
  const match = tokenPattern.exec(token);
  if (!secret || !match) return null;
  const [, id, expiry, sentSignature] = match;
  if (!Number.isFinite(now.getTime()) || Number(expiry) <= Math.floor(now.getTime() / 1_000)) return null;
  const expectedSignature = signature(`${id}.${expiry}`, secret);
  return timingSafeEqual(Buffer.from(sentSignature), Buffer.from(expectedSignature)) ? id : null;
}
