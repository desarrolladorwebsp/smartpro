import { randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import mariadb from "mariadb";
import { hashApiSecret, buildSecretPreview } from "../lib/api/v1/keys";

// Only additive analytics DDL. Never create commercial accounts or rotate an existing key on build.
async function prepare() {
  const env = process.env;
  const production = env.VERCEL_ENV === "production";
  const socketPath = env.ANALYTICS_REHEARSAL_SOCKET;
  if (!production && !socketPath) return;
  if (production && (env.DB_NAME !== "smartpro_db" || !env.DB_HOST || !env.DB_USER))
    throw new Error("Destino de analítica inesperado");
  const database = production ? "smartpro_db" : "smartpro_external_api_test";
  const db = await mariadb.createConnection(
    production
      ? {
          host: env.DB_HOST,
          port: Number(env.DB_PORT || 3306),
          database,
          user: env.DB_USER,
          password: env.DB_PASSWORD,
          ssl: env.DB_SSL === "true",
        }
      : { socketPath, user: "root", database },
  );
  try {
    const [lock] = await db.query("SELECT DATABASE() AS db, GET_LOCK('smartpro_analytics_setup',20) AS ok");
    if (lock.db !== database || Number(lock.ok) !== 1) throw new Error("Base ocupada");
    const sql = await readFile("prisma/migrations/20261230160000_external_analytics/migration.sql", "utf8");
    for (const statement of sql
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean)) {
      const fk = statement.match(/^ALTER TABLE `(\w+)` ADD CONSTRAINT `(\w+)` FOREIGN KEY/);
      if (fk) {
        const [exists] = await db.query(
          "SELECT 1 FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME=? AND CONSTRAINT_NAME=?",
          [fk[1], fk[2]],
        );
        if (exists) continue;
      }
      await db.query(statement);
    }
    const secret = env.SP_ANALYTICS_ISP_INITIAL_KEY?.trim();
    if (!secret) return;
    const domain = production ? "isaprespremium.cl" : "isaprespremium.test";
    if (!(production ? /^sk_live_[\w-]{43}$/ : /^sk_test_[\w-]{43}$/).test(secret))
      throw new Error("Clave de entorno inválida");
    const hash = hashApiSecret(secret);
    await db.beginTransaction();
    const [site] = await db.query(
      "SELECT s.id,a.secretHash FROM AnalyticsSite s LEFT JOIN AnalyticsConnection c ON c.siteId=s.id LEFT JOIN ApiClient a ON a.id=c.apiClientId WHERE s.domain=? FOR UPDATE",
      [domain],
    );
    if (site && site.secretHash !== hash)
      throw new Error("El dominio ya está registrado con otra configuración");
    if (!site) {
      const siteId = randomUUID();
      const clientId = randomUUID();
      await db.query("INSERT INTO AnalyticsSite(id,name,domain) VALUES(?,?,?)", [
        siteId,
        "Isapres Premium",
        domain,
      ]);
      await db.query(
        "INSERT INTO ApiClient(id,name,slug,publicKey,secretHash,secretPreview,scopes,allowedOrigins,allowedReturnUrls,allowedServiceIds,notes,updatedAt) VALUES(?,?,?,?,?,?,?,?,?,?,?,NOW(3))",
        [
          clientId,
          domain,
          "analytics-" + siteId,
          (production ? "pk_live_" : "pk_test_") + randomBytes(24).toString("base64url"),
          hash,
          buildSecretPreview(secret),
          JSON.stringify(["analytics:write"]),
          "[]",
          "[]",
          "[]",
          "",
        ],
      );
      await db.query(
        "INSERT INTO AnalyticsConnection(siteId,apiClientId,ownerKey,goal,retentionMonths) VALUES(?,?,?,?,12)",
        [siteId, clientId, "internal:" + domain, "leads"],
      );
    }
    await db.commit();
    console.log("[analytics] Conexión de escritura verificada");
  } catch (error) {
    await db.rollback();
    throw error;
  } finally {
    await db.end();
  }
}
prepare().catch((error) => {
  console.error(
    "[analytics] Error de preparación",
    error.code ?? "revisa el dominio y las variables de entorno",
  );
  process.exitCode = 1;
});
