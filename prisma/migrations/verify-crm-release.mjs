import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import mariadb from "mariadb";
import { automaticExecutiveEmail } from "../../lib/clients/assignment-config.mjs";

const production = process.env.VERCEL_ENV === "production";
const rehearsalSocket = process.env.SMARTPRO_CRM_REHEARSAL_SOCKET;
if (!production && !rehearsalSocket) process.exit(0);

if (production && [process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY, process.env.TURNSTILE_SECRET_KEY]
  .some(key => !key?.trim() || /^[123]x0{10}/.test(key.trim()))) {
  throw new Error("Configura las claves reales de Turnstile antes de publicar el formulario.");
}

const database = production ? "smartpro_db" : "smartpro_crm_rehearsal";
if (production && process.env.DB_NAME?.trim() !== database) {
  throw new Error("La migración CRM requiere la base de producción de SmartPro.");
}

const connection = await mariadb.createConnection(production ? {
  host: process.env.DB_HOST?.trim(),
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER?.trim(),
  password: process.env.DB_PASSWORD,
  ssl: process.env.DB_SSL === "true",
  database,
} : { socketPath: rehearsalSocket, user: "root", database });

const steps = [
  ["20261230131500_staff_profile", "StaffProfile", "userId"],
  ["20261028170000_multi_agency_quotes", "Quote", "agencySnapshot"],
  ["20261116150000_client_crm_stage", "Client", "crmStage"],
  ["20261116160000_client_recurrent_status", "Client", "status", "RECURRENTE"],
  ["20261116170000_business_clients", "Sale", "businessRecipient"],
  ["20261116180000_commercial_clients", "Sale", "contactSnapshot"],
  ["20261116181000_preserve_commercial_contact_history"],
  ["20261116183000_direct_sale_request", "Sale", "directRequestHash"],
  ["20261116190000_clients_and_contacts", "Sale", "contactId"],
  ["20261116191000_quick_client_notes", "ClientNote", "accountId"],
  ["20261116192000_crm_order_responsible", "Business", "responsibleId"],
  ["20261116194000_crm_archive", "Client", "crmReactivateOn"],
  ["20261117150000_calendar_reminders", "CalendarReminder", "id"],
  ["20261117160000_calendar_client_links", "CalendarReminder", "clientKey"],
  ["20261117170000_calendar_zoom_meetings", "CalendarZoomMeeting", "id"],
  ["20261117180000_calendar_reminder_time", "CalendarReminder", "time"],
  ["20261118170000_calendar_invitation_delivery", "CalendarZoomMeeting", "clientInvitationStatus"],
  ["20261117120000_client_crm_history", "ClientCrmHistory", "id"],
  ["20261123183000_calendar_notification_targets"],
  ["20261124180000_crm_proposal_rejected", "Client", "crmStage", "PROPOSAL_REJECTED"],
  ["20261124180000_crm_proposal_rejected", "Business", "crmStage", "PROPOSAL_REJECTED"],
  ["20261125110000_sale_collection_dues", "SaleCollectionDue", "id"],
  ["20261125130200_sale_collection_alert_read", "SaleCollectionAlertRead", "id"],
  ["20261125141500_quote_crm_advance_on_send", "Quote", "crmAdvanceOnSendOnly"],
  ["20261126100000_client_board_preferences", "ClientBoardPreference", "userId"],
  ["20261126110000_sendpulse_contacts", "SendpulseContact", "externalId"],
  ["20261127120000_crm_project_completed", "Client", "crmStage", "PROJECT_COMPLETED"],
  ["20261127120000_crm_project_completed", "Business", "crmStage", "PROJECT_COMPLETED"],
  ["20261127130000_client_service_interests", "Business", "serviceInterests"],
  ["20261127130000_client_service_interests", "Client", "serviceInterests"],
  ["20261127140000_client_attachments", "ClientAttachment", "id"],
  ["20261127150000_crm_archived", "Business", "crmArchiveState", "ARCHIVED"],
  ["20261127150000_crm_archived", "Client", "crmArchiveState", "ARCHIVED"],
  ["20261128110000_sale_payment_requests", "SalePaymentRequest", "id"],
  ["20261130120000_work_activities"],
  ["20261130123000_work_activity_trash", "WorkActivity", "deletedAt"],
  ["20261201130000_use_authorizations", "UseAuthorizationSigner", "receiptSentAt"],
  ["20261202150000_authorization_request_copies", "UseAuthorization", "copyRecipients"],
  ["20261202160000_hosting_administration", "HostingReminderRead", "id"],
  ["20261203120000_use_authorization_manual_signature", "UseAuthorization", "signatureMode"],
  ["20261204160000_collection_email_reminders", "SaleCollectionEmailPreference", "recipientManuallyConfirmed"],
  ["20261204160000_collection_email_reminders", "SaleCollectionEmailDelivery", "providerMessageId"],
  ["20261206190000_sale_project_deliveries", "SaleProjectDelivery", "nextReminderAt"],
  ["20261206190000_sale_project_deliveries", "SaleProjectDeliveryItem", "quoteItemId"],
  ["20261206190000_sale_project_deliveries", "SaleProjectDeliveryAttachment", "content"],
  ["20261207120000_calendar_zoom_meeting_reason", "CalendarZoomMeeting", "reason"],
  ["20261207200000_work_activity_agencies_and_categories", "WorkActivityAgency", "activityId"],
  ["20261207200000_work_activity_agencies_and_categories", "WorkActivity", "pending"],
  ["20261207200000_work_activity_agencies_and_categories", "WorkActivityType", "category"],
  ["20261207203000_work_activity_notes", "WorkActivityNote", "id"],
  ["20261209100000_work_activity_status", "WorkActivity", "status", "'completed'"],
  ["20261210170000_agenda_meeting_agencies", "CalendarZoomMeetingAgency", "meetingId"],
  ["20261210180000_sendpulse_round_robin", "SendpulseAssignmentCursor", "key"],
  ["20261210230000_calendar_zoom_meeting_notes", "CalendarZoomMeetingNote", "id"],
  ["20261211133000_sendpulse_ad_rules", "SendpulseContact", "serviceRequestedAt"],
  ["20261214130000_client_registration_source", "Business", "registrationSource"],
  ["20261214153000_calendar_zoom_trash", "CalendarZoomMeeting", "deletedAt"],
  ["20261215120000_zoom_reminders", "ZoomReminder", "id"],
  ["20261228130000_contact_protection", "ContactRateWindow", "expiresAt"],
  ["20261228130000_contact_protection", "ContactReview", "reviewedAt"],
];

const protectedTables = ["Business", "Client", "ClientNote", "Contact", "ClientContact", "ClientCrmHistory", "Quote", "QuoteItem", "Sale", "SalePayment", "SaleInternalComment"];
const migrationColumns = new Set(["businessId", "agencyId", "agencySnapshot", "contactId", "contactSnapshot"]);

async function ensureAgendaZoomSchema() {
  const changes = "20261210150000_agenda_zoom_changes";
  const conflicts = "20261210160000_agenda_advisory_zoom_conflicts";
  const sql = await readFile(new URL(`./${changes}/migration.sql`, import.meta.url), "utf8");
  const [addColumns, addHistory] = sql.split(/;\s*(?:\r?\n|$)/).filter((part) => part.trim());
  const [status] = await connection.query(
    "SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'CalendarZoomMeeting' AND COLUMN_NAME = 'status'",
  );
  if (!status) await connection.query(addColumns);

  const [history] = await connection.query(
    "SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'CalendarZoomMeetingChange'",
  );
  if (!history) await connection.query(addHistory);

  const [hostDateIndex] = await connection.query(
    "SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'CalendarZoomMeeting' AND INDEX_NAME = 'calendar_zoom_host_date_idx'",
  );
  if (!hostDateIndex) {
    const indexSql = await readFile(new URL(`./${conflicts}/migration.sql`, import.meta.url), "utf8");
    await connection.query(indexSql);
  }
  console.log("[smartpro:crm] Esquema de reuniones y cruces de Agenda verificado.");
}

async function ensureClientSoftDeleteSchema() {
  const folder = "20261123120000_client_soft_delete";
  const sql = await readFile(new URL(`./${folder}/migration.sql`, import.meta.url), "utf8");
  const statements = sql.split(/;\s*(?:\r?\n|$)/).filter((part) => part.trim());
  const guards = [
    ["Business", "COLUMNS", "COLUMN_NAME", "deletedAt"],
    ["Client", "COLUMNS", "COLUMN_NAME", "deletedAt"],
    ["Business", "STATISTICS", "INDEX_NAME", "Business_deletedAt_idx"],
    ["Client", "STATISTICS", "INDEX_NAME", "Client_deletedAt_idx"],
  ];
  if (statements.length !== guards.length) throw new Error("Migración de clientes incompleta.");

  for (const [index, [table, catalog, field, name]] of guards.entries()) {
    const existing = await connection.query(
      `SELECT 1 FROM information_schema.${catalog} WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND ${field} = ?`,
      [table, name],
    );
    if (existing.length === 0) await connection.query(statements[index]);
  }
  console.log("[smartpro:crm] Esquema de eliminación lógica de clientes verificado.");
}

async function snapshot() {
  const tables = new Map();
  for (const table of protectedTables) {
    const fields = await connection.query("SELECT COLUMN_NAME AS name FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION", [table]);
    if (fields.length === 0) continue;
    const columns = fields.map(({ name }) => name).filter((name) => !migrationColumns.has(name) || table === "ClientContact");
    const query = 'SELECT ' + columns.map((name) => '`' + name + '`').join(', ') + ' FROM `' + table + '`';
    const rows = await connection.query(query);
    const digests = rows.map((row) => createHash("sha256").update(JSON.stringify(row, (_, value) =>
      typeof value === "bigint" ? value.toString() : value,
    )).digest("hex"));
    tables.set(table, { columns, digests });
  }
  return tables;
}

async function ensureClientOriginSchema() {
  const [column] = await connection.query("SELECT COLUMN_DEFAULT AS defaultValue FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Business' AND COLUMN_NAME = 'origin'");
  if (column && !column.defaultValue?.includes("CAMPAIGN_WEB")) return;

  const folder = "20261126120000_client_origin";
  const sql = await readFile(new URL(`./${folder}/migration.sql`, import.meta.url), "utf8");
  const [addOrigin, dropDefault] = sql.split(/;\s*(?:\r?\n|$)/).filter((statement) => statement.trim());
  // The temporary default fills existing rows. Removing it keeps future signups optional.
  if (!column) await connection.query(addOrigin);
  await connection.query(dropDefault);
  console.log(`[smartpro:crm] Migración aplicada: ${folder}`);
}

async function hasOptionalQuoteRecipientSchema() {
  const fields = await connection.query(`
    SELECT COLUMN_NAME AS name, IS_NULLABLE AS nullable, DATA_TYPE AS type, COLUMN_DEFAULT AS defaultValue
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Quote'
      AND COLUMN_NAME IN ('clientId', 'publicLinkVersion')
  `);
  const client = fields.find(({ name }) => name === "clientId");
  const linkVersion = fields.find(({ name }) => name === "publicLinkVersion");
  return client?.nullable === "YES" && linkVersion?.nullable === "NO"
    && linkVersion.type === "int" && ["0", "'0'"].includes(String(linkVersion.defaultValue));
}

async function ensureOptionalQuoteRecipientSchema() {
  if (await hasOptionalQuoteRecipientSchema()) return;
  const folder = "20261204120000_quote_optional_recipient";
  const sql = await readFile(new URL(`./${folder}/migration.sql`, import.meta.url), "utf8");
  await connection.query(sql);
  if (!await hasOptionalQuoteRecipientSchema()) {
    throw new Error("La migración de destinatario opcional de cotizaciones quedó incompleta.");
  }
  console.log(`[smartpro:crm] Migración aplicada: ${folder}`);
}

async function hasDefaultCollectionEmailReminderSchema() {
  const fields = await connection.query(`
    SELECT COLUMN_NAME AS name, IS_NULLABLE AS nullable, COLUMN_TYPE AS type, COLUMN_DEFAULT AS defaultValue
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'SaleCollectionEmailPreference'
      AND COLUMN_NAME IN ('recipient', 'disabled')
  `);
  const recipient = fields.find(({ name }) => name === "recipient");
  const disabled = fields.find(({ name }) => name === "disabled");
  return recipient?.nullable === "YES" && recipient.type === "varchar(191)"
    && disabled?.nullable === "NO" && disabled.type === "tinyint(1)"
    && ["0", "'0'"].includes(String(disabled.defaultValue));
}

async function ensureDefaultCollectionEmailReminderSchema() {
  if (await hasDefaultCollectionEmailReminderSchema()) return;

  const folder = "20261204180000_default_collection_email_reminders";
  const sql = await readFile(new URL(`./${folder}/migration.sql`, import.meta.url), "utf8");
  for (const statement of sql.split(/;\s*(?:\r?\n|$)/).filter((part) => part.trim())) {
    await connection.query(statement);
  }
  if (!await hasDefaultCollectionEmailReminderSchema()) {
    throw new Error("La migración de recordatorios de cobro por defecto quedó incompleta.");
  }
  console.log(`[smartpro:crm] Migración aplicada: ${folder}`);
}

async function assertNoDemos() {
  const tables = await connection.query("SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Business'");
  const queries = ["SELECT COUNT(*) AS count FROM Client WHERE id LIKE 'crm-scroll-demo-%' OR companyName LIKE 'Demo CRM%'"];
  if (tables.length) queries.push("SELECT COUNT(*) AS count FROM Business WHERE id LIKE 'crm-scroll-demo-%' OR name LIKE 'Demo CRM%'");
  for (const query of queries) {
    const [{ count }] = await connection.query(query);
    if (Number(count) > 0) throw new Error("Se encontraron clientes Demo CRM en la base de destino.");
  }
}

async function ensureBusinessCreationDateSchema() {
  const [column] = await connection.query("SELECT COLUMN_DEFAULT AS defaultValue FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Business' AND COLUMN_NAME = 'createdAt'");
  if (column?.defaultValue?.toLowerCase().startsWith("current_timestamp")) return;

  const folder = "20261127110000_business_created_at";
  const sql = await readFile(new URL(`./${folder}/migration.sql`, import.meta.url), "utf8");
  const [addColumn, backfill, setDefault] = sql.split(/;\s*(?:\r?\n|$)/).filter((statement) => statement.trim());
  if (!column) await connection.query(addColumn);
  await connection.query(backfill);
  await connection.query(setDefault);
  console.log(`[smartpro:crm] Migración aplicada: ${folder}`);
}

async function ensureSendpulseStage() {
  const folder = "20261204130000_crm_sendpulse_stage";
  const [table] = await connection.query("SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'CrmDataMigration'");
  if (table) {
    const [applied] = await connection.query("SELECT 1 FROM CrmDataMigration WHERE name = ?", [folder]);
    if (applied) return;
  }

  const sql = await readFile(new URL(`./${folder}/migration.sql`, import.meta.url), "utf8");
  const statements = sql.split(/;\s*(?:\r?\n|$)/).map((part) => part.trim()).filter(Boolean);
  const start = statements.indexOf("START TRANSACTION");
  if (start < 0 || statements.at(-1) !== "COMMIT") throw new Error("Migración SendPulse incompleta.");
  for (const statement of statements.slice(0, start)) {
    await connection.query(statement);
  }

  const cardStages = "SELECT id, crmStage, crmPosition, origin, crmArchiveState, deletedAt IS NULL AS visible FROM Business";
  await connection.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
  await connection.beginTransaction();
  try {
    const before = await connection.query(`${cardStages} FOR UPDATE`);
    for (const statement of statements.slice(start + 1, -1)) await connection.query(statement);
    const after = new Map((await connection.query(cardStages)).map((card) => [card.id, card]));
    if (after.size !== before.length) throw new Error("Cambió el número de clientes durante la migración SendPulse.");

    let moved = 0;
    for (const card of before) {
      const eligible = card.origin === "SENDPULSE" && card.crmStage === "NEW"
        && card.crmArchiveState === null && Number(card.visible) === 1;
      const updated = after.get(card.id);
      if (updated?.crmStage !== (eligible ? "SENDPULSE" : card.crmStage) ||
          updated.crmPosition !== (eligible ? null : card.crmPosition)) {
        throw new Error("La migración SendPulse no respetó las etapas de los clientes.");
      }
      if (eligible) moved++;
    }

    await connection.commit();
    console.log(`[smartpro:crm] SendPulse: ${moved} clientes elegibles movidos desde Nuevo; ${before.length - moved} fuera de alcance con etapa y posición conservadas.`);
  } catch (error) {
    await connection.rollback();
    throw error;
  }
  console.log(`[smartpro:crm] Migración aplicada: ${folder}`);
}

async function ensureDefaultCompletedProjectColumn() {
  const folder = "20261204140000_default_completed_project_column";
  const [applied] = await connection.query("SELECT 1 FROM CrmDataMigration WHERE name = ?", [folder]);
  if (applied) return;

  const sql = await readFile(new URL(`./${folder}/migration.sql`, import.meta.url), "utf8");
  const statements = sql.split(/;\s*(?:\r?\n|$)/).map((part) => part.trim()).filter(Boolean);
  const [begin, insert, capture, update, commit] = statements;
  if (statements.length !== 5 || begin !== "START TRANSACTION" || commit !== "COMMIT") {
    throw new Error("Migración de la columna Proyectos finalizados incompleta.");
  }

  await connection.beginTransaction();
  try {
    await connection.query(insert);
    await connection.query(capture);
    const { affectedRows } = await connection.query(update);
    await connection.commit();
    console.log(`[smartpro:crm] Proyectos finalizados visible por defecto: ${affectedRows} preferencias actualizadas (${folder}).`);
  } catch (error) {
    await connection.rollback();
    throw error;
  }
}

async function ensureClientTrackingSchema() {
  const folders = [
    "20261222201500_client_tracking",
    "20261223130000_work_plan",
    "20261223150000_work_materials",
    "20261223170000_briefings",
    "20261223190000_client_actions",
    "20261228230000_social_publications",
    "20261229010000_website_analytics",
    "20261229013000_analytics_funnel",
    "20261229210000_tracking_task_trash",
    "20261229220000_internal_task_time",
  ];
  for (const folder of folders) {
    const [applied] = await connection.query("SELECT 1 FROM CrmDataMigration WHERE name = ?", [folder]);
    if (applied) continue;
    const sql = await readFile(new URL(`./${folder}/migration.sql`, import.meta.url), "utf8");
    const statements = sql.split(/;\s*(?:\r?\n|$)/)
      .map(statement => statement.replace(/^--.*$/gm, "").trim()).filter(Boolean);
    const dataStatements = [];
    for (const statement of statements) {
      if (/^(INSERT|UPDATE)\b/.test(statement)) {
        dataStatements.push(statement);
        continue;
      }
      const foreignKey = statement.match(/^ALTER TABLE `([^`]+)` ADD CONSTRAINT `([^`]+)` FOREIGN KEY/);
      if (foreignKey) {
        const [existing] = await connection.query(
          "SELECT 1 FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = ? AND CONSTRAINT_NAME = ?",
          [foreignKey[1], foreignKey[2]],
        );
        if (existing) continue;
      }
      await connection.query(statement);
    }
    await connection.beginTransaction();
    try {
      for (const statement of dataStatements) await connection.query(statement);
      await connection.query("INSERT INTO CrmDataMigration(name) VALUES (?)", [folder]);
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    }
    console.log(`[smartpro:crm] Migración aplicada: ${folder}`);
  }
}

try {
  const [{ name }] = await connection.query("SELECT DATABASE() AS name");
  if (name !== database) throw new Error("La conexión del CRM apunta a una base inesperada.");
  const [{ locked }] = await connection.query("SELECT GET_LOCK('smartpro_crm_release_20261116', 20) AS locked");
  if (Number(locked) !== 1) throw new Error("Otra migración del CRM está en curso.");

  await assertNoDemos();
  const before = await snapshot();
  const automaticDates = await connection.query(
    "SELECT TABLE_NAME AS name FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('Quote', 'Sale') AND COLUMN_NAME = 'updatedAt' AND LOWER(EXTRA) LIKE '%on update%' ORDER BY TABLE_NAME",
  );
  if (automaticDates.length) {
    console.log(`[smartpro:crm] Fechas automáticas de modificación en: ${automaticDates.map(({ name }) => name).join(", ")}.`);
  }

  for (const [folder, table, field, expectedType] of steps) {
    if (table) {
      const [column] = await connection.query("SELECT COLUMN_TYPE AS type FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?", [table, field]);
      if (column && (!expectedType || column.type.includes(expectedType))) continue;
    }
    const sql = await readFile(new URL(`./${folder}/migration.sql`, import.meta.url), "utf8");
    for (const statement of sql.split(/;\s*(?:\r?\n|$)/).filter((part) => part.trim())) {
      await connection.query(statement);
    }
    console.log(`[smartpro:crm] Migración aplicada: ${folder}`);
  }

  await ensureAgendaZoomSchema();
  await ensureDefaultCollectionEmailReminderSchema();
  await ensureOptionalQuoteRecipientSchema();
  await ensureClientSoftDeleteSchema();
  await ensureClientOriginSchema();
  await assertNoDemos();
  for (const [table, { columns, digests }] of before) {
    const query = 'SELECT ' + columns.map((name) => '`' + name + '`').join(', ') + ' FROM `' + table + '`';
    const rows = await connection.query(query);
    const found = new Map();
    for (const row of rows) {
      const digest = createHash("sha256").update(JSON.stringify(row, (_, value) =>
        typeof value === "bigint" ? value.toString() : value,
      )).digest("hex");
      found.set(digest, (found.get(digest) ?? 0) + 1);
    }
    for (const digest of digests) {
      const matches = found.get(digest) ?? 0;
      if (!matches) throw new Error(`Cambió el historial existente de ${table} durante la migración CRM.`);
      found.set(digest, matches - 1);
    }
    console.log(`[smartpro:crm] ${table}: ${digests.length} registros previos conservados.`);
  }

  const [{ contacts, linked, mismatched }] = await connection.query(`
    SELECT (SELECT COUNT(*) FROM Contact) AS contacts,
           (SELECT COUNT(*) FROM ClientContact) AS linked,
           (SELECT COUNT(*) FROM Client c
            LEFT JOIN ClientContact link ON link.legacyClientId = c.id
            LEFT JOIN Contact ct ON ct.id = link.contactId
            WHERE c.id = ct.id AND NOT (
              c.contactFirstName <=> ct.firstName AND c.contactLastName <=> ct.lastName
              AND c.phone <=> ct.phone AND c.email <=> ct.email
            )) AS mismatched
  `);
  if (Number(mismatched) || Number(linked) < before.get("Client").digests.length) {
    throw new Error("La verificación de los contactos migrados encontró diferencias.");
  }
  console.log(`[smartpro:crm] Contactos: ${contacts}. Vínculos: ${linked}. Demo CRM: 0.`);
  await ensureBusinessCreationDateSchema();
  // Repeat safely to catch leads received by the previous build during deployment.
  const intakeSql = await readFile(new URL("./20261221160000_sendpulse_leads/migration.sql", import.meta.url), "utf8");
  for (const statement of intakeSql.split(/;\s*(?:\r?\n|$)/).filter((part) => part.trim())) {
    await connection.query(statement);
  }
  // The SendPulse migration intentionally changes the stage of qualifying cards.
  await ensureSendpulseStage();
  await ensureDefaultCompletedProjectColumn();
  await ensureClientTrackingSchema();
  if (production) {
    const recipients = await connection.query(
      "SELECT 1 FROM User WHERE email = ? AND status = 'ACTIVE' AND deletedAt IS NULL AND role IN ('ADMIN', 'EXECUTIVE')",
      [automaticExecutiveEmail],
    );
    if (recipients.length === 1) console.log("[smartpro:crm] Asignación automática verificada: cuenta activa.");
    else console.warn("[smartpro:crm] Cuenta de asignación no disponible. Las altas quedarán sin responsable.");
  }
} catch (error) {
  if (error.sqlMessage) throw new Error(`Falló la migración CRM (${error.code}).`);
  throw error;
} finally {
  await connection.end();
}
