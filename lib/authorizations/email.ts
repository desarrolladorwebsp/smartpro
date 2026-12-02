import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";

import { getAppUrl } from "@/lib/app-url";
import { corporateEmailAgencyBrand } from "@/lib/email/brand";
import { sendEmail, type SendEmailInput } from "@/lib/email/resend";
import { renderCorporateEmail, type CorporateEmailContent } from "@/lib/email/template";
import type { AuthorizationDocument } from "./document";

type AuthorizationEmailEvent =
  | { kind: "invitation"; href: string }
  | { kind: "request-copy"; clientName: string }
  | { kind: "code"; code: string }
  | { kind: "receipt"; folio: string };

export function buildAuthorizationEmail(
  document: Pick<AuthorizationDocument, "agency" | "project">,
  signerName: string,
  event: AuthorizationEmailEvent,
  appUrl = getAppUrl(),
) {
  const { agency, project } = document;
  const common = {
    ...corporateEmailAgencyBrand(agency),
    appUrl,
    greeting: `Hola, ${signerName}.`,
    details: [{ label: "Proyecto", value: project }],
  };

  let content: CorporateEmailContent;
  switch (event.kind) {
    case "invitation":
      content = {
        ...common,
        title: `Firma pendiente · ${agency.brandName}`,
        preheader: "Revisa y firma la autorización de uso audiovisual.",
        heading: "Tienes una autorización pendiente de firma",
        intro: "Te invitamos a revisar la autorización de uso de material audiovisual y firmarla en línea.",
        cta: { href: event.href, label: "Revisar y firmar autorización" },
        notices: ["El enlace vence en 7 días y es personal. Si no esperabas este correo, puedes ignorarlo."],
      };
      break;
    case "request-copy":
      content = {
        ...common,
        title: `Copia de solicitud de autorización · ${agency.brandName}`,
        preheader: "Se envió una solicitud de autorización audiovisual al cliente.",
        heading: "Solicitud de autorización enviada",
        greeting: "Hola, equipo.",
        intro: "Recibes esta copia porque te seleccionaron para seguir la solicitud de autorización de uso audiovisual.",
        details: [
          { label: "Cliente", value: event.clientName },
          ...common.details,
          { label: "Firmante del cliente", value: signerName },
        ],
      };
      break;
    case "code":
      content = {
        ...common,
        title: `Código de firma · ${agency.brandName}`,
        preheader: "Verifica tu correo para confirmar la firma.",
        heading: "Tu código de firma",
        intro: "Ingresa este código en la página de la autorización para confirmar tu firma.",
        highlight: { label: "Código de verificación", value: event.code, kind: "code" },
        notices: ["El código vence en 10 minutos. No lo compartas."],
      };
      break;
    case "receipt":
      content = {
        ...common,
        title: `Autorización firmada · ${agency.brandName}`,
        preheader: "Tu copia firmada está adjunta en PDF.",
        heading: "La autorización ya está firmada",
        intro: "Ambas partes firmaron la autorización de uso audiovisual. Adjuntamos tu copia en PDF.",
        details: [...common.details, { label: "Folio", value: event.folio }],
      };
      break;
  }

  return { subject: content.title, ...renderCorporateEmail(content) };
}

export async function sendAuthorizationEmail(input: SendEmailInput): Promise<boolean> {
  const capture = process.env.AUTHORIZATION_MAIL_CAPTURE_DIR;
  if (process.env.NODE_ENV === "development" && capture && isAbsolute(capture)) {
    const appUrl = new URL(process.env.APP_URL ?? "http://127.0.0.1");
    if (!["127.0.0.1", "localhost", "[::1]"].includes(appUrl.hostname)) {
      throw new Error("La captura de correos requiere una dirección local.");
    }
    await writeFile(join(capture, `${Date.now()}-${randomUUID()}.json`), JSON.stringify({
      to: input.to,
      subject: input.subject,
      html: input.html,
      text: input.text,
      attachments: input.attachments?.map(({ filename, content }) => ({
        filename,
        content: Buffer.isBuffer(content) ? content.toString("base64") : content,
      })),
    }), { flag: "wx", mode: 0o600 });
    return true;
  }

  return (await sendEmail(input)).delivered;
}
