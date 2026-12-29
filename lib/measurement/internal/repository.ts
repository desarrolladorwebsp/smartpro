import { createHash, createHmac } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { getPrismaClient } from "../../db";
import { contextFromRequest, SMARTPRO_SITE, SESSION_IDLE_MS, type BrowserEvent, type SessionContext } from "./contract";

type Transaction = Prisma.TransactionClient;
type StoredEvent = Omit<BrowserEvent, "name"> & { name: BrowserEvent["name"] | "lead" };

export function allowedAnalyticsOrigin(request: Request) {
  if (request.headers.get("sec-fetch-site") && request.headers.get("sec-fetch-site") !== "same-origin") return false;
  const origin = request.headers.get("origin");
  if (origin === "https://smartpro.cl" || origin === "https://www.smartpro.cl") return true;
  if (process.env.NODE_ENV !== "development" || !origin) return false;
  try {
    const source = new URL(origin);
    const target = new URL(request.url);
    const local = ["localhost", "127.0.0.1"];
    return local.includes(source.hostname) && local.includes(target.hostname) && source.protocol === target.protocol && source.port === target.port;
  } catch { return false; }
}

export async function rateAllowed(request: Request, now = Date.now()) {
  const db = getPrismaClient();
  const secret = process.env.ADMIN_SESSION_SECRET?.trim();
  if (!db || !secret) return false;
  const ip = (request.headers.get("x-vercel-forwarded-for") ?? request.headers.get("x-forwarded-for") ?? "local").split(",")[0].trim();
  const window = Math.floor(now / 60_000);
  const key = createHmac("sha256", secret).update(`internal-analytics:${window}:${ip}`).digest("hex");
  const expiresAt = new Date((window + 1) * 60_000);
  const [, bucket] = await db.$transaction([
    db.$executeRaw`INSERT INTO AnalyticsRateWindow (id, hits, expiresAt) VALUES (${key}, 1, ${expiresAt}) ON DUPLICATE KEY UPDATE hits = hits + 1`,
    db.analyticsRateWindow.findUniqueOrThrow({ where: { id: key } }),
  ]);
  if (bucket.hits === 1) {
    try { await db.$executeRaw`DELETE FROM AnalyticsRateWindow WHERE expiresAt <= UTC_TIMESTAMP(3) LIMIT 100`; } catch { /* Cleanup is optional. */ }
  }
  return bucket.hits <= 90;
}

async function ensureSession(tx: Transaction, session: SessionContext, now = new Date()) {
  const { id, visitorId, landingPath, channel, source, campaign, ad, device } = session;
  // Lock this session for writing up front. INSERT IGNORE takes a shared lock
  // on duplicates, so simultaneous events can deadlock when updating lastSeenAt.
  // On conflict preserve the original visitor, attribution and activity time.
  await tx.$executeRaw`
    INSERT INTO AnalyticsSession
      (siteId, id, visitorId, landingPath, channel, source, campaign, ad, device, startedAt, lastSeenAt)
    VALUES
      (${SMARTPRO_SITE}, ${id}, ${visitorId}, ${landingPath}, ${channel}, ${source},
       ${campaign ?? null}, ${ad ?? null}, ${device ?? null}, ${now}, ${now})
    ON DUPLICATE KEY UPDATE id = id
  `;
  const existing = await tx.analyticsSession.findUnique({ where: { siteId_id: { siteId: SMARTPRO_SITE, id } }, select: { visitorId: true, lastSeenAt: true } });
  return Boolean(existing && existing.visitorId === visitorId && now.getTime() - existing.lastSeenAt.getTime() <= SESSION_IDLE_MS + 5 * 60_000);
}

async function storeEvent(session: SessionContext, event: StoredEvent) {
  const db = getPrismaClient();
  if (!db) return false;
  const now = new Date();
  return db.$transaction(async tx => {
    if (!await ensureSession(tx, session, now)) return false;
    const inserted = await tx.analyticsEvent.createMany({ data: {
      siteId: SMARTPRO_SITE, id: event.id, sessionId: session.id, name: event.name, path: event.path,
      metric: event.metric, value: event.value, detail: event.detail, occurredAt: now,
    }, skipDuplicates: true });
    if (inserted.count) await tx.analyticsSession.updateMany({
      where: { siteId: SMARTPRO_SITE, id: session.id, lastSeenAt: { lt: now } }, data: { lastSeenAt: now },
    });
    return true;
  });
}

export function recordBrowserEvent(session: SessionContext, event: BrowserEvent) {
  return storeEvent(session, event);
}

// Called only after the contact has actually reached the CRM, never by public event ingestion.
export async function recordContactConversion(request: Request, requestId: string) {
  if (!allowedAnalyticsOrigin(request)) return;
  const session = contextFromRequest(request);
  if (!session) return;
  try {
    const id = "lead-" + createHash("sha256").update(requestId).digest("hex");
    await storeEvent(session, { id, name: "lead", path: "/" });
  } catch { console.warn("[smartpro:analytics] No se pudo atribuir una consulta confirmada."); }
}

// Link the existing order once; its real payment state is verified from the order repository/report.
export async function attributeOrder(request: Request, order: { id: string; quoteId?: string; apiClientId?: string }) {
  if (order.quoteId || order.apiClientId || !allowedAnalyticsOrigin(request)) return;
  const session = contextFromRequest(request);
  const db = getPrismaClient();
  if (!session || !db) return;
  try {
    await db.$transaction(async tx => {
      if (!await ensureSession(tx, session)) return;
      await tx.analyticsOrderAttribution.createMany({ data: { orderId: order.id, siteId: SMARTPRO_SITE, sessionId: session.id }, skipDuplicates: true });
      await tx.analyticsSession.updateMany({ where: { siteId: SMARTPRO_SITE, id: session.id, lastSeenAt: { lt: new Date() } }, data: { lastSeenAt: new Date() } });
    });
  } catch { console.warn("[smartpro:analytics] No se pudo atribuir una orden."); }
}
