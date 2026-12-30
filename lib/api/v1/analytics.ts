import { getPrismaClient } from "../../db";
import { chileDay, maxBatch, validEvent, type ExternalEvent } from "../../measurement/external/contract";
import { ApiError } from "./errors";
import { createApiRoute } from "./handler";
import { presentAnalyticsReceipt, presentAnalyticsVerification } from "./presenters";

const channelLabels = {
  unknown: "Desconocido",
  organic: "Buscadores",
  direct: "Directo",
  paid: "Publicidad",
  social: "Redes sociales",
  email: "Correo",
  referral: "Referencia",
};
type Operation = "events" | "batch" | "conversions" | "verify";
function parseEvents(operation: Operation, body: Record<string, unknown>): ExternalEvent[] {
  const list = operation === "batch" ? body.events : [body];
  if (
    (operation === "batch" && Object.keys(body).length !== 1) ||
    !Array.isArray(list) ||
    !list.length ||
    list.length > maxBatch ||
    !list.every((event) => validEvent(event, operation === "conversions"))
  ) {
    throw new ApiError("validation_failed", "Evento inválido. Revisa el tipo, los UUID y los campos permitidos.");
  }
  return list;
}

export function analyticsRoute(operation: Operation) {
  const verify = operation === "verify";
  return createApiRoute({
    scope: "analytics:write",
    methods: [verify ? "GET" : "POST"],
    requireSecret: true,
    requireIdempotency: !verify,
    async handler({ auth, body }) {
      const db = getPrismaClient();
      if (!db) throw new ApiError("service_unavailable", "Base no disponible.");
      const events = verify ? [] : parseEvents(operation, body);
      const apiClientId = auth.client.id;
      return db.$transaction(
        async (tx) => {
          // Serialize short writes per site, including duplicate retries with different batch boundaries.
          const [lock] = await tx.$queryRaw<
            { siteId: string }[]
          >`SELECT siteId FROM AnalyticsConnection WHERE apiClientId=${apiClientId} FOR UPDATE`;
          if (!lock) throw new ApiError("insufficient_scope", "Sitio sin vincular.");
          const siteId = lock.siteId;
          const current = await tx.apiClient.findUnique({
            where: { id: apiClientId },
            select: { status: true, publicKey: true },
          });
          if (current?.status !== "ACTIVE" || current.publicKey !== auth.client.publicKey)
            throw new ApiError("invalid_credentials", "Credencial inactiva.");
          const now = new Date();
          if (verify) {
            const link = await tx.analyticsConnection.update({
              where: { siteId },
              data: { verifiedAt: now },
              include: { site: true },
            });
            return { data: presentAnalyticsVerification(link.site.domain, link.lastEventAt) };
          }
          const day = chileDay(now);
          let accepted = 0;
          const totals = new Map<string, { count: number; total: number }>();
          for (const event of events) {
            const { id, sessionId, visitorId, path, name, value } = event;
            const previous = await tx.analyticsEvent.findUnique({ where: { siteId_id: { siteId, id } } });
            if (previous) {
              if (
                previous.sessionId !== sessionId ||
                previous.name !== name ||
                previous.path !== path ||
                previous.value !== (value ?? null)
              )
                throw new ApiError("resource_conflict", "Identificador de evento reutilizado.");
              continue;
            }
            const session = await tx.analyticsSession.upsert({
              where: { siteId_id: { siteId, id: sessionId } },
              create: {
                siteId,
                id: sessionId,
                visitorId,
                landingPath: path,
                channel: event.channel ?? "unknown",
                device: event.device,
                source: channelLabels[event.channel ?? "unknown"],
                startedAt: now,
                lastSeenAt: now,
              },
              update: { lastSeenAt: now },
              select: { visitorId: true },
            });
            if (session.visitorId !== visitorId) throw new ApiError("resource_conflict", "Sesión inconsistente.");
            await tx.analyticsEvent.create({
              data: {
                siteId,
                id,
                sessionId,
                name,
                path,
                value,
                occurredAt: now,
                detail: name === "scroll_depth" ? String(value) : null,
              },
            });
            const bucket = totals.get(name) ?? { count: 0, total: 0 };
            bucket.count++;
            bucket.total += value ?? 0;
            totals.set(name, bucket);
            accepted++;
          }
          for (const [name, { count, total }] of totals) {
            await tx.analyticsDailyTotal.upsert({
              where: { siteId_day_name: { siteId, day, name } },
              create: { siteId, day, name, count, total },
              update: { count: { increment: count }, total: { increment: total } },
            });
          }
          if (accepted) await tx.analyticsConnection.update({ where: { siteId }, data: { lastEventAt: now } });
          return { data: presentAnalyticsReceipt(accepted, events.length - accepted) };
        },
        { timeout: 10000 },
      );
    },
  });
}
