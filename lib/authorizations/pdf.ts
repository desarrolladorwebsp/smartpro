import { readFileSync } from "node:fs";
import { resolve, sep } from "node:path";

import PDFDocument from "pdfkit";

import type { AuthorizationDocument } from "./document";

const dateFormat = new Intl.DateTimeFormat("es-CL", {
  dateStyle: "medium",
  timeStyle: "medium",
  timeZone: "America/Santiago",
});

function addAgencyLogo(pdf: PDFKit.PDFDocument, logoUrl: string) {
  const images = resolve(process.cwd(), "public", "images");
  const file = resolve(process.cwd(), "public", logoUrl.slice(1));
  if (logoUrl.startsWith("/images/") && file.startsWith(images + sep) && /\.(png|jpe?g)$/i.test(file)) {
    try {
      const logo = readFileSync(file);
      const top = pdf.y;
      pdf.roundedRect(pdf.x, top, 160, 48, 7).fill("#101024");
      pdf.image(logo, pdf.x + 10, top + 7, { fit: [140, 34], align: "center", valign: "center" });
      pdf.y = top + 58;
    } catch {
      // The agency name remains visible when the configured logo is unavailable.
    }
  }
}

export async function buildAuthorizationPdf(
  document: AuthorizationDocument,
  evidence?: { id: string; digest: string; clientSignedAt: Date; agencySignedAt: Date },
): Promise<Buffer> {
  const pdf = new PDFDocument({
    size: "A4", margin: 46,
    info: { Title: document.title, Author: document.agency.brandName, ...(evidence ? { CreationDate: evidence.agencySignedAt } : {}) },
  });
  const done = new Promise<Buffer>((resolvePdf, reject) => {
    const chunks: Buffer[] = [];
    pdf.on("data", (chunk: Buffer) => chunks.push(chunk));
    pdf.on("error", reject);
    pdf.on("end", () => resolvePdf(Buffer.concat(chunks)));
  });
  const { agency } = document;
  addAgencyLogo(pdf, agency.logoUrl);
  pdf.fillColor("#6D28D9").font("Helvetica-Bold").fontSize(11).text(agency.brandName);
  pdf.moveDown(0.55).fillColor("#101024").fontSize(22).text(document.title);
  if (!evidence) {
    pdf.moveDown(0.5).fontSize(10).fillColor("#6D28D9").text("Muestra para revisión · sin firmas");
  }
  pdf.moveDown(0.7).font("Helvetica").fontSize(10).fillColor("#474254");
  pdf.text([agency.legalName, `RUT ${agency.rut}`, agency.address].filter(Boolean).join(" · "));
  pdf.text([agency.phone, agency.email, agency.website].filter(Boolean).join(" · "));
  pdf.moveDown().fillColor("#101024").fontSize(11).font("Helvetica-Bold");
  pdf.text(`Cliente: ${document.clientName}${document.clientRut ? ` · RUT ${document.clientRut}` : ""}`);
  pdf.text(`Proyecto: ${document.project}`);
  pdf.font("Helvetica").text(`Material: ${document.material}`, { lineGap: 2 });
  pdf.moveDown();
  for (const paragraph of document.terms) pdf.text(paragraph, { lineGap: 2 }).moveDown(0.65);

  pdf.moveDown(0.5).font("Helvetica-Bold").fontSize(13).text(evidence ? "Firmas electrónicas simples" : "Firmantes");
  pdf.moveDown(0.6).font("Helvetica").fontSize(10);
  if (evidence) {
    pdf.text(`Cliente: ${document.clientSigner} · ${dateFormat.format(evidence.clientSignedAt)} (Chile)`);
    pdf.text(`Agencia: ${document.agencySigner} · ${dateFormat.format(evidence.agencySignedAt)} (Chile)`);
    pdf.text("Cada firmante confirmó su aceptación con un código enviado a su correo.");
    pdf.moveDown().fontSize(8).fillColor("#474254");
    pdf.text(`Folio ${evidence.id} · Versión ${document.version}`);
    pdf.text(`Huella SHA-256 del documento: ${evidence.digest}`);
  } else {
    pdf.text(`Cliente: ${document.clientSigner}`);
    pdf.text(`Agencia: ${document.agencySigner}`);
    pdf.moveDown().fontSize(8).fillColor("#474254").text(`Versión ${document.version}`);
  }
  pdf.end();
  return done;
}

export const authorizationFileName = (id: string) => `autorizacion-${id}.pdf`;
