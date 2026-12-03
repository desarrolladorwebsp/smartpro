import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import type { Prisma, UseAuthorization, UseAuthorizationSigner } from "@prisma/client";

import { getAgencyProfile } from "@/lib/agencies/repository";
import { getAppUrl } from "@/lib/app-url";
import { getAdminSessionSecret, type getCurrentAdminSession } from "@/lib/auth";
import { getClientAttachmentAccess } from "@/lib/clients/attachment-repository";
import { CLIENT_ATTACHMENT_MAX_BYTES } from "@/lib/clients/attachments";
import { commercialClientId } from "@/lib/clients/commercial-clients";
import { prisma } from "@/lib/db";
import { listAssignableExecutives } from "@/lib/executives/repository";
import {
  AGENCY_SIGNER_NAME, AUTHORIZATION_TEMPLATES, DEFAULT_AUTHORIZATION_COPY_EMAIL,
  type AuthorizationDocument, type AuthorizationListItem,
} from "./document";
import { buildAuthorizationEmail, sendAuthorizationEmail } from "./email";
import { authorizationFileName, buildAuthorizationPdf } from "./pdf";

type Session = NonNullable<Awaited<ReturnType<typeof getCurrentAdminSession>>>;
type Authorization = UseAuthorization & { signers: UseAuthorizationSigner[] };

const MINUTE = 60_000;
const INVITE_TTL = 7 * 24 * 60 * MINUTE;
const CHALLENGE_TTL = 10 * MINUTE;
const EMAIL_LIMIT = 8;
const ATTEMPT_LIMIT = 5;
const openEmailAuthorization = {
  canceledAt: null,
  signedAt: null,
  OR: [{ signatureMode: null }, { signatureMode: "EMAIL" }],
} satisfies Prisma.UseAuthorizationWhereInput;

export class AuthorizationError extends Error {
  constructor(message: string, public readonly status = 400) {
    super(message);
  }
}

function db() {
  if (!prisma) throw new Error("Base de datos no disponible.");
  return prisma;
}

function digest(data: string | Buffer | Uint8Array) {
  return createHash("sha256").update(data).digest("hex");
}

function challengeDigest(tokenDigest: string, code: string) {
  return createHmac("sha256", getAdminSessionSecret())
    .update(`use-authorization:code:${tokenDigest}:${code}`).digest("hex");
}

function field(value: unknown, max: number) {
  return typeof value === "string" ? value.trim().slice(0, max + 1) : "";
}

function validEmail(value: string) {
  return value.length <= 191 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function clientAndAgency(authorization: Pick<Authorization, "signers">) {
  const client = authorization.signers.find(({ role }) => role === "CLIENT");
  const agency = authorization.signers.find(({ role }) => role === "AGENCY");
  if (!client || !agency) throw new Error("Faltan los firmantes de la autorización.");
  return { client, agency };
}

export function readAuthorizationDocument(record: Pick<UseAuthorization, "document" | "documentDigest">): AuthorizationDocument {
  if (digest(record.document) !== record.documentDigest) throw new Error("La huella del documento no coincide.");
  return JSON.parse(record.document) as AuthorizationDocument;
}

function summarize(record: Pick<Authorization, "id" | "clientKey" | "document" | "documentDigest" | "canceledAt" | "signedAt" | "signatureMode" | "signers" | "copyRecipients" | "copySentAt">): AuthorizationListItem {
  const document = readAuthorizationDocument(record);
  const { client, agency } = clientAndAgency(record);
  const manual = record.signatureMode === "MANUAL";
  const status = record.canceledAt ? "canceled" : record.signedAt ? "signed" :
    manual ? "manual" : client.signedAt ? "agency" : client.invitedAt ? "client" : "draft";
  return {
    id: record.id, clientKey: record.clientKey, clientName: document.clientName,
    project: document.project, agency: document.agency.brandName, status, manual, hasClientEmail: validEmail(client.email),
    deliveryPending: !manual && (status === "signed" ? !client.receiptSentAt || !agency.receiptSentAt :
      status === "agency" ? !agency.inviteSentAt : status === "client" && !client.inviteSentAt),
    copyPending: !manual && !record.canceledAt && Boolean(client.inviteSentAt) && !record.copySentAt &&
      Array.isArray(record.copyRecipients) && record.copyRecipients.length > 0,
  };
}

export async function listAuthorizationClients(session: Session) {
  const administrator = session.role === "ADMIN";
  const contact = { contactFirstName: true, contactLastName: true, email: true } as const;
  const [businesses, people] = await Promise.all([
    db().business.findMany({
      where: { deletedAt: null, ...(administrator ? {} : {
        OR: [{ responsibleId: session.id }, { clients: { some: { deletedAt: null, assignedExecutiveId: session.id } } }],
      }) },
      select: {
        id: true, name: true, rut: true,
        clients: { where: { deletedAt: null }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: contact },
      },
    }),
    db().client.findMany({
      where: { deletedAt: null, businessId: null, ...(administrator ? {} : { assignedExecutiveId: session.id }) },
      select: { id: true, rut: true, ...contact },
    }),
  ]);
  const signer = (entry?: (typeof people)[number] | (typeof businesses)[number]["clients"][number]) => ({
    signerName: [entry?.contactFirstName, entry?.contactLastName].filter(Boolean).join(" "),
    signerEmail: entry?.email ?? "",
  });
  return [
    ...businesses.map((business) => ({
      key: commercialClientId("", business.id), name: business.name, rut: business.rut ?? "",
      ...signer(business.clients.find(({ email }) => email) ?? business.clients[0]),
    })),
    ...people.map((person) => ({
      key: commercialClientId(person.id), name: signer(person).signerName, rut: person.rut, ...signer(person),
    })),
  ].sort((a, b) => a.name.localeCompare(b.name, "es-CL"));
}

export async function listAuthorizations(clientKeys: string[]) {
  if (!clientKeys.length) return [];
  const records = await db().useAuthorization.findMany({
    where: { clientKey: { in: clientKeys } },
    select: {
      id: true, clientKey: true, document: true, documentDigest: true, canceledAt: true, signedAt: true, signatureMode: true,
      signers: true, copyRecipients: true, copySentAt: true,
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  return records.map(summarize);
}

export async function getAuthorizationForStaff(id: string, session: Session) {
  const record = id.length <= 191 ? await db().useAuthorization.findUnique({
    where: { id }, include: { signers: true },
  }) : null;
  if (!record || !await getClientAttachmentAccess(record.clientKey, session)) {
    throw new AuthorizationError("Autorización no disponible.", 404);
  }
  return record;
}

function signerEmailForAgency(agencyId: string) {
  const email = (agencyId === "smartpro" ? process.env.AUTHORIZATION_SIGNER_EMAIL_SMARTPRO :
    process.env.AUTHORIZATION_SIGNER_EMAIL_SMARTSTUDIO)?.trim().toLowerCase() ?? "";
  return validEmail(email) ? email : "";
}

export async function listAuthorizationCopyOptions() {
  const options = new Map([[DEFAULT_AUTHORIZATION_COPY_EMAIL, ""]]);
  for (const { firstName, lastName, email } of await listAssignableExecutives()) {
    const address = email.trim().toLowerCase();
    if (validEmail(address)) options.set(address, [firstName, lastName].filter(Boolean).join(" "));
  }
  return Array.from(options, ([email, name]) => ({ email, name }));
}

async function validateCopyRecipients(value: unknown) {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new AuthorizationError("Selecciona destinatarios válidos para la copia.");
  if (!value.length) return [];

  const allowed = new Set((await listAuthorizationCopyOptions()).map(({ email }) => email));
  const recipients = new Set<string>();
  for (const item of value) {
    const email = field(item, 191).toLowerCase();
    if (!allowed.has(email)) throw new AuthorizationError("Selecciona destinatarios válidos para la copia.");
    recipients.add(email);
  }
  return [...recipients];
}

export async function createAuthorization(input: Record<string, unknown>, session: Session) {
  const clientKey = field(input.clientKey, 191);
  const agencyId = field(input.agencyId, 64);
  const project = field(input.project, 160);
  const clientSigner = field(input.signerName, 120);
  const clientEmail = field(input.signerEmail, 191).toLowerCase();
  const template = AUTHORIZATION_TEMPLATES.find(({ id, version }) => `${id}:${version}` === input.template);

  if (!template || !["smartpro", "smartstudio"].includes(agencyId)) {
    throw new AuthorizationError("Selecciona una agencia y una plantilla disponibles.");
  }
  if (!project || project.length > 160 || !clientSigner || clientSigner.length > 120) {
    throw new AuthorizationError("Completa el proyecto y los datos del firmante.");
  }
  if ((input.signerEmail != null && typeof input.signerEmail !== "string") || (clientEmail && !validEmail(clientEmail))) {
    throw new AuthorizationError("Ingresa un correo válido para el firmante.");
  }
  if (!await getClientAttachmentAccess(clientKey, session)) throw new AuthorizationError("Cliente no disponible.", 404);

  const [clients, profile, copyRecipients] = await Promise.all([
    listAuthorizationClients(session), getAgencyProfile(agencyId), validateCopyRecipients(input.copyRecipients),
  ]);
  const client = clients.find(({ key }) => key === clientKey);
  if (!client) throw new AuthorizationError("Cliente no disponible.", 404);
  const { brandName, legalName, rut, address, commune, phone, email, website, logoUrl } = profile;
  if (![brandName, legalName, rut, phone].every((value) => value.trim()) || !validEmail(email)) {
    throw new AuthorizationError("Completa el nombre, RUT, teléfono y correo de esta agencia en Agencias.");
  }
  const agencyEmail = signerEmailForAgency(agencyId);

  const snapshot: AuthorizationDocument = {
    templateId: template.id, version: template.version, title: template.documentTitle,
    clientName: client.name, clientRut: client.rut, project, material: template.material,
    agency: { id: agencyId, brandName, legalName, rut, address: [address, commune].filter(Boolean).join(", "), phone, email, website, logoUrl },
    clientSigner, agencySigner: AGENCY_SIGNER_NAME,
    terms: template.terms(brandName, email),
  };
  const document = JSON.stringify(snapshot);
  const { id } = await db().useAuthorization.create({
    data: {
      clientKey, document, documentDigest: digest(document), createdBy: session.email,
      ...(copyRecipients.length ? { copyRecipients } : {}),
      signers: { create: [
        { role: "CLIENT", name: clientSigner, email: clientEmail },
        { role: "AGENCY", name: AGENCY_SIGNER_NAME, email: agencyEmail },
      ] },
    },
    select: { id: true },
  });
  return id;
}

export async function inviteAuthorizationSigner(authorization: Authorization) {
  if (authorization.canceledAt || authorization.signedAt) {
    throw new AuthorizationError("La autorización ya está cerrada.", 409);
  }
  if (authorization.signatureMode === "MANUAL") {
    throw new AuthorizationError("Esta autorización está preparada para firma manual.", 409);
  }
  const { client, agency } = clientAndAgency(authorization);
  const signer = client.signedAt ? agency : client;
  const invitedAt = new Date();
  if (signer.invitedAt && +invitedAt - +signer.invitedAt < MINUTE) {
    throw new AuthorizationError("Espera un minuto antes de volver a enviar el enlace.", 429);
  }

  const document = readAuthorizationDocument(authorization);
  const agencyEmail = agency.email || signerEmailForAgency(document.agency.id);
  if (!validEmail(client.email)) throw new AuthorizationError("La autorización requiere un correo válido del cliente para enviarla.", 409);
  if (!validEmail(agencyEmail)) throw new AuthorizationError("Configura el correo individual de Andrea para esta agencia.", 409);
  if (agencyEmail === client.email) throw new AuthorizationError("Cada firmante necesita un correo distinto.", 409);
  const token = randomBytes(32).toString("base64url");
  const url = new URL("/firmar-autorizacion", getAppUrl());
  url.hash = token;
  await db().$transaction(async (transaction) => {
    await transaction.useAuthorization.updateMany({
      where: { id: authorization.id, signatureMode: null, canceledAt: null, signedAt: null },
      data: { signatureMode: "EMAIL" },
    });
    const { count } = await transaction.useAuthorizationSigner.updateMany({
      where: {
        id: signer.id, revision: signer.revision, signedAt: null,
        authorization: { signatureMode: "EMAIL", canceledAt: null, signedAt: null },
      },
      data: {
        inviteDigest: digest(token), invitedAt, inviteSentAt: null, challengeAt: null, challengeDigest: null,
        attempts: 0, challengeSends: 0, revision: { increment: 1 },
      },
    });
    if (!count) throw new AuthorizationError("La solicitud cambió. Actualiza la página.", 409);
    if (!agency.email) {
      const binding = await transaction.useAuthorizationSigner.updateMany({
        where: { id: agency.id, email: "" },
        data: { email: agencyEmail },
      });
      if (!binding.count) throw new AuthorizationError("La solicitud cambió. Actualiza la página.", 409);
    }
  });

  const sent = await sendAuthorizationEmail({
    to: signer.role === "CLIENT" ? client.email : agencyEmail,
    ...buildAuthorizationEmail(document, signer.name, { kind: "invitation", href: url.href }),
  });
  if (sent) await db().useAuthorizationSigner.updateMany({ where: { id: signer.id, inviteDigest: digest(token) }, data: { inviteSentAt: new Date() } });
  return sent;
}

export async function prepareManualAuthorization(record: Authorization) {
  const { count } = await db().useAuthorization.updateMany({
    where: {
      id: record.id, signatureMode: null, signedAt: null, canceledAt: null,
      signers: { none: { OR: [{ invitedAt: { not: null } }, { inviteDigest: { not: null } }, { signedAt: { not: null } }] } },
    },
    data: { signatureMode: "MANUAL" },
  });
  if (count) return;

  const pending = await db().useAuthorization.findFirst({
    where: { id: record.id, signatureMode: "MANUAL", signedAt: null, canceledAt: null },
    select: { id: true },
  });
  if (!pending) throw new AuthorizationError("Solo puedes preparar la firma manual de un borrador sin solicitudes enviadas.", 409);
}

export async function getManualAuthorizationPdf(record: Authorization) {
  if (record.signatureMode !== "MANUAL" || record.canceledAt) {
    throw new AuthorizationError("PDF para firma manual no disponible.", 404);
  }
  return buildAuthorizationPdf(readAuthorizationDocument(record), undefined, { manual: true });
}

function isCompletePdf(bytes: Buffer) {
  const header = bytes.subarray(0, 10).toString("ascii");
  const tail = bytes.subarray(-1024).toString("latin1");
  const trailer = /(?:^|[\r\n])startxref\s+(\d+)\s+%%EOF[\x00\t\n\f\r ]*$/.exec(tail);
  if (!/^%PDF-(?:1\.[0-7]|2\.0)(?:[\r\n])/.test(header) || !trailer) return false;
  const offset = Number(trailer[1]);
  if (!Number.isSafeInteger(offset) || offset < header.trim().length || offset >= bytes.length) return false;
  const xref = bytes.subarray(offset, offset + 80).toString("latin1");
  return /^(?:xref\s|\d+\s+\d+\s+obj(?:\s|<))/.test(xref);
}

export async function saveManualAuthorizationPdf(record: Authorization, file: File, uploadedBy: string) {
  if (record.signatureMode !== "MANUAL" || record.canceledAt) {
    throw new AuthorizationError("La autorización no está disponible para cargar una firma manual.", 409);
  }
  if (!file.size || file.size > CLIENT_ATTACHMENT_MAX_BYTES) {
    throw new AuthorizationError("El PDF debe pesar entre 1 byte y 4 MB.", file.size ? 413 : 400);
  }
  if (file.type !== "application/pdf") throw new AuthorizationError("Selecciona un archivo PDF.", 415);

  const bytes = Buffer.from(await file.arrayBuffer());
  if (!isCompletePdf(bytes)) throw new AuthorizationError("El archivo no contiene un PDF válido o está incompleto.");
  const pdfDigest = digest(bytes);
  const { count } = await db().useAuthorization.updateMany({
    where: { id: record.id, signatureMode: "MANUAL", signedAt: null, canceledAt: null, pdfDigest: null },
    data: { signedAt: new Date(), signedPdf: Uint8Array.from(bytes), pdfDigest, manualUploadedBy: uploadedBy },
  });
  if (count) return;

  const alreadySaved = await db().useAuthorization.findFirst({
    where: { id: record.id, signatureMode: "MANUAL", signedAt: { not: null }, canceledAt: null, pdfDigest },
    select: { id: true },
  });
  if (!alreadySaved) throw new AuthorizationError("La autorización cambió o ya tiene un PDF firmado.", 409);
}

export async function sendAuthorizationRequestCopy(id: string) {
  const record = await db().useAuthorization.findUnique({
    where: { id },
    select: { id: true, copyRecipients: true, copySentAt: true, canceledAt: true, signatureMode: true, document: true, documentDigest: true, signers: true },
  });
  if (!record || record.canceledAt || record.signatureMode === "MANUAL") {
    throw new AuthorizationError("La autorización no está disponible para enviar la copia.", 409);
  }
  if (record.copySentAt || !Array.isArray(record.copyRecipients) || !record.copyRecipients.length) return true;

  const { client } = clientAndAgency(record);
  if (!client.inviteSentAt) throw new AuthorizationError("Envía primero la solicitud al cliente.", 409);

  const allowed = new Set((await listAuthorizationCopyOptions()).map(({ email }) => email));
  const recipients = record.copyRecipients.filter((email): email is string =>
    typeof email === "string" && email !== client.email && allowed.has(email),
  ).sort();
  if (recipients.length) {
    const document = readAuthorizationDocument(record);
    const sent = await sendAuthorizationEmail({
      to: recipients,
      idempotencyKey: `authorization-copy/${id}/${digest(recipients.join(","))}`,
      ...buildAuthorizationEmail(document, client.name, { kind: "request-copy", clientName: document.clientName }),
    });
    if (!sent) return false;
  }

  await db().useAuthorization.updateMany({
    where: { id, copySentAt: null },
    data: { copySentAt: new Date() },
  });
  return true;
}

export async function cancelAuthorization(record: Authorization) {
  const { count } = await db().useAuthorization.updateMany({
    where: { id: record.id, signedAt: null, canceledAt: null },
    data: { canceledAt: new Date() },
  });
  if (!count) throw new AuthorizationError("Solo se pueden anular autorizaciones pendientes.", 409);
}

async function signerByToken(raw: unknown) {
  if (typeof raw !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(raw)) {
    throw new AuthorizationError("Este enlace ya no está disponible.", 404);
  }
  const tokenDigest = digest(raw);
  const signer = await db().useAuthorizationSigner.findUnique({
    where: { inviteDigest: tokenDigest }, include: { authorization: { include: { signers: true } } },
  });
  if (!signer?.invitedAt || Date.now() - +signer.invitedAt >= INVITE_TTL ||
      signer.authorization.canceledAt || signer.authorization.signatureMode === "MANUAL") {
    throw new AuthorizationError("Este enlace ya no está disponible. Solicita uno nuevo a la agencia.", 404);
  }
  return { signer, tokenDigest, authorization: signer.authorization };
}

export async function inspectAuthorizationInvitation(token: unknown) {
  const { signer, authorization } = await signerByToken(token);
  const [local, domain] = signer.email.split("@");
  return {
    completed: Boolean(signer.signedAt),
    email: `${local.slice(0, 1)}•••@${domain}`,
    document: readAuthorizationDocument(authorization),
  };
}

export async function issueAuthorizationCode(token: unknown) {
  const { signer, tokenDigest, authorization } = await signerByToken(token);
  if (signer.signedAt || authorization.signedAt) throw new AuthorizationError("Esta firma ya fue registrada.", 409);
  const now = new Date();
  if (signer.challengeSends >= EMAIL_LIMIT) throw new AuthorizationError("Solicita un nuevo enlace a la agencia.", 429);
  if (signer.challengeAt && +now - +signer.challengeAt < MINUTE) {
    throw new AuthorizationError("Espera un minuto antes de solicitar otro código.", 429);
  }

  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const { count } = await db().useAuthorizationSigner.updateMany({
    where: { id: signer.id, revision: signer.revision, signedAt: null, authorization: openEmailAuthorization },
    data: {
      challengeAt: now, challengeDigest: challengeDigest(tokenDigest, code), attempts: 0,
      challengeSends: { increment: 1 }, revision: { increment: 1 },
    },
  });
  if (!count) throw new AuthorizationError("La solicitud cambió. Vuelve a intentarlo.", 409);

  const document = readAuthorizationDocument(authorization);
  const sent = await sendAuthorizationEmail({
    to: signer.email,
    ...buildAuthorizationEmail(document, signer.name, { kind: "code", code }),
  });
  if (!sent) throw new AuthorizationError("No pudimos enviar el código. Intenta nuevamente en un minuto.", 502);
}

export async function sendAuthorizationReceipts(authorization: Authorization) {
  if (authorization.signatureMode === "MANUAL") {
    throw new AuthorizationError("El PDF de firma manual se descarga desde la ficha del cliente.", 409);
  }
  if (!authorization.signedAt || !authorization.signedPdf || !authorization.pdfDigest ||
      digest(authorization.signedPdf) !== authorization.pdfDigest) {
    throw new AuthorizationError("El PDF firmado no está disponible.", 409);
  }
  const document = readAuthorizationDocument(authorization);
  const attachment = {
    filename: authorizationFileName(authorization.id),
    content: Buffer.from(authorization.signedPdf),
    contentType: "application/pdf",
  };
  const results = await Promise.allSettled(authorization.signers.filter(({ receiptSentAt }) => !receiptSentAt)
    .map(async (signer) => {
      const sent = await sendAuthorizationEmail({
        to: signer.email,
        ...buildAuthorizationEmail(document, signer.name, { kind: "receipt", folio: authorization.id }),
        attachments: [attachment],
        idempotencyKey: `authorization-receipt-${authorization.id}-${signer.role}`,
      });
      if (sent) await db().useAuthorizationSigner.update({ where: { id: signer.id }, data: { receiptSentAt: new Date() } });
      return sent;
    }));
  return results.every((result) => result.status === "fulfilled" && result.value);
}

export async function signAuthorization(token: unknown, rawCode: unknown, accepted: unknown) {
  if (accepted !== true) throw new AuthorizationError("Confirma que leíste y aceptas el documento.");
  if (typeof rawCode !== "string" || !/^\d{6}$/.test(rawCode)) throw new AuthorizationError("Ingresa el código de 6 dígitos.");
  const { signer, tokenDigest, authorization } = await signerByToken(token);
  if (signer.signedAt) return;
  const signedAt = new Date();
  if (!signer.challengeAt || !signer.challengeDigest || +signedAt - +signer.challengeAt >= CHALLENGE_TTL ||
      signer.attempts >= ATTEMPT_LIMIT) {
    throw new AuthorizationError("Solicita un nuevo código para continuar.", 409);
  }
  const actual = Buffer.from(signer.challengeDigest, "hex");
  const expected = Buffer.from(challengeDigest(tokenDigest, rawCode), "hex");
  const where = { id: signer.id, revision: signer.revision, signedAt: null, authorization: openEmailAuthorization };
  const attempt = await db().useAuthorizationSigner.updateMany({
    where,
    data: { attempts: { increment: 1 }, revision: { increment: 1 } },
  });
  if (!attempt.count) throw new AuthorizationError("La solicitud cambió. Vuelve a intentarlo.", 409);
  if (!timingSafeEqual(actual, expected)) {
    throw new AuthorizationError("El código no es correcto.");
  }

  const document = readAuthorizationDocument(authorization);
  const { client } = clientAndAgency(authorization);
  if (signer.role === "AGENCY" && !client.signedAt) throw new AuthorizationError("La firma del cliente está pendiente.", 409);
  const pdf = signer.role === "AGENCY" && client.signedAt ? await buildAuthorizationPdf(document, {
    id: authorization.id, digest: authorization.documentDigest, clientSignedAt: client.signedAt, agencySignedAt: signedAt,
  }) : null;

  await db().$transaction(async (transaction) => {
    const { count } = await transaction.useAuthorizationSigner.updateMany({
      where: { ...where, revision: signer.revision + 1 },
      data: { signedAt, challengeDigest: null, revision: { increment: 1 } },
    });
    if (!count) throw new AuthorizationError("La solicitud cambió. Vuelve a abrir el enlace.", 409);
    if (pdf) {
      const saved = await transaction.useAuthorization.updateMany({
        where: { id: authorization.id, ...openEmailAuthorization },
        data: { signedAt, signedPdf: Uint8Array.from(pdf), pdfDigest: digest(pdf) },
      });
      if (!saved.count) throw new AuthorizationError("La autorización ya está cerrada.", 409);
    }
  });

  try {
    const updated = await db().useAuthorization.findUniqueOrThrow({
      where: { id: authorization.id }, include: { signers: true },
    });
    if (pdf) await sendAuthorizationReceipts(updated);
    else await inviteAuthorizationSigner(updated);
  } catch {
    // The signature is recorded. Staff can retry undelivered emails from the dashboard.
  }
}

export function readSignedAuthorizationPdf(authorization: Authorization) {
  const { signedPdf, signedAt, pdfDigest } = authorization;
  if (!signedAt || !signedPdf || !pdfDigest || digest(signedPdf) !== pdfDigest) {
    throw new AuthorizationError("PDF firmado no disponible.", 404);
  }
  return signedPdf;
}
