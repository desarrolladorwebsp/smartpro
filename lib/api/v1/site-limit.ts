import { getPrismaClient } from "../../db";
import { sha256Hex } from "./signature";
import type { ApiClientRecord } from "./types";
import { ApiError } from "./errors";

// El límite en memoria del handler es por instancia. La ventana en BD cubre todo el despliegue.
export async function consumeSiteLimit(client: ApiClientRecord, domain: string | null) {
  const db = getPrismaClient();
  if (!db) throw new ApiError("service_unavailable", "Sin conexión.");
  const minute = Math.floor(Date.now() / 60000);
  const id = sha256Hex("external:" + client.id + ":" + minute);
  const expires = new Date((minute + 2) * 60000);
  const hits = await db.$transaction(async (tx) => {
    await tx.$executeRaw`INSERT INTO AnalyticsRateWindow (id,hits,expiresAt) VALUES (${id},1,${expires}) ON DUPLICATE KEY UPDATE hits=hits+1`;
    return (await tx.analyticsRateWindow.findUniqueOrThrow({ where: { id } })).hits;
  });
  const connection = await db.analyticsConnection.findUnique({
    where: { apiClientId: client.id },
    select: { site: { select: { domain: true } } },
  });
  if (!connection || connection.site.domain !== domain)
    throw new ApiError("origin_not_allowed", "El dominio no corresponde a la credencial.");
  if (hits > client.rateLimitPerMinute) throw new ApiError("rate_limited", "Límite por sitio alcanzado.");
}
