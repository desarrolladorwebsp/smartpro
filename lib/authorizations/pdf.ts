import { readFileSync } from "node:fs";
import { resolve, sep } from "node:path";

import PDFDocument from "pdfkit";

import type { AuthorizationDocument } from "./document";

const dateFormat = new Intl.DateTimeFormat("es-CL", {
  dateStyle: "medium",
  timeStyle: "medium",
  timeZone: "America/Santiago",
});

const margin = 43;
const footerHeight = 87;
const navy = "#101024";
const ink = "#141421";
const muted = "#525163";
const regular = "Plex";
const semibold = "PlexSemibold";
const agencyStyles = {
  smartpro: { accent: "#5B21B6", line: "#D9CBEF", panel: "#F6F2FB", logo: "/images/logo/logo-smartpro-full.png" },
  smartstudio: { accent: "#9E145A", line: "#EDD0DE", panel: "#FBF2F7", logo: "/images/email/logo-smartstudio.png" },
} as const;

type SignatureEvidence = { id: string; digest: string; clientSignedAt: Date; agencySignedAt: Date };
type AuthorizationPdfOptions = { manual?: boolean };
type TextStyle = { bold?: boolean; size?: number; lineGap?: number; color?: string; align?: "left" | "right" };

function addAgencyLogo(pdf: PDFKit.PDFDocument, agency: AuthorizationDocument["agency"], fallback: string, height: number) {
  const publicDir = resolve(process.cwd(), "public");
  const imageDir = resolve(publicDir, "images");
  const configured = agency.logoUrl === "/images/logo/logo-smartpro-01.png" && agency.id === "smartpro"
    ? fallback : agency.logoUrl;
  for (const logoUrl of new Set([configured, fallback])) {
    const file = resolve(publicDir, logoUrl.slice(1));
    if (!logoUrl.startsWith("/images/") || !file.startsWith(imageDir + sep) || !/\.(png|jpe?g)$/i.test(file)) continue;
    try {
      pdf.image(readFileSync(file), margin, (height - 58) / 2, { fit: [172, 58], valign: "center" });
      return;
    } catch {
      // Try the agency's default logo before using a text header.
    }
  }
  pdf.fillColor("#FFFFFF").font(semibold).fontSize(21).text(agency.brandName, margin, (height - 21) / 2, { width: 172 });
}

export async function buildAuthorizationPdf(
  document: AuthorizationDocument,
  signatureEvidence?: SignatureEvidence,
  { manual = false }: AuthorizationPdfOptions = {},
): Promise<Buffer> {
  const evidence = manual ? undefined : signatureEvidence;
  const { agency } = document;
  const style = agency.id === "smartstudio" ? agencyStyles.smartstudio : agencyStyles.smartpro;
  const pdf = new PDFDocument({
    size: "A4",
    margins: { top: margin, left: margin, right: margin, bottom: footerHeight + 20 },
    bufferPages: true,
    info: { Title: document.title, Author: agency.brandName, ...(evidence ? { CreationDate: evidence.agencySignedAt } : {}) },
  });
  const fonts = resolve(process.cwd(), "lib", "authorizations", "fonts");
  pdf.registerFont(regular, readFileSync(resolve(fonts, "IBMPlexSans-Regular.ttf")));
  pdf.registerFont(semibold, readFileSync(resolve(fonts, "IBMPlexSans-SemiBold.ttf")));

  const done = new Promise<Buffer>((resolvePdf, reject) => {
    const chunks: Buffer[] = [];
    pdf.on("data", (chunk: Buffer) => chunks.push(chunk));
    pdf.on("error", reject);
    pdf.on("end", () => resolvePdf(Buffer.concat(chunks)));
  });

  const pageWidth = pdf.page.width;
  const pageHeight = pdf.page.height;
  const right = pageWidth - margin;
  const contentWidth = right - margin;
  const setTextStyle = (textStyle: TextStyle) => pdf.font(textStyle.bold ? semibold : regular)
    .fontSize(textStyle.size ?? 11).fillColor(textStyle.color ?? ink);
  const measure = (text: string, width: number, textStyle: TextStyle = {}) => setTextStyle(textStyle)
    .heightOfString(text, { width, lineGap: textStyle.lineGap ?? 1 });
  const write = (text: string, x: number, y: number, width: number, textStyle: TextStyle = {}) => {
    setTextStyle(textStyle).text(text, x, y, { width, lineGap: textStyle.lineGap ?? 1, align: textStyle.align ?? "left" });
    return pdf.y;
  };
  const rule = (from: number, to: number, y: number, color: string = style.line) => {
    pdf.moveTo(from, y).lineTo(to, y).lineWidth(0.65).strokeColor(color).stroke();
  };

  const headerX = 259;
  const headerWidth = right - headerX;
  const headerStyle = { color: "#F8F4FB", align: "right", lineGap: 0.75 } as const;
  const identity = [
    { text: agency.legalName, bold: true },
    { text: `RUT ${agency.rut}` },
    { text: agency.address },
    { text: [agency.phone, agency.email].filter(Boolean).join(" · ") },
    { text: agency.website },
  ].filter(({ text }) => text);
  const identityHeight = identity.reduce((height, row) => height + measure(row.text, headerWidth, { ...headerStyle, bold: row.bold }), 0);
  const bandHeight = Math.max(112, identityHeight + 34);
  pdf.rect(0, 0, pageWidth, bandHeight).fill(navy);
  rule(0, pageWidth, bandHeight, "#EC168C");
  addAgencyLogo(pdf, agency, style.logo, bandHeight);
  let headerY = (bandHeight - identityHeight) / 2;
  for (const row of identity) headerY = write(row.text, headerX, headerY, headerWidth, { ...headerStyle, bold: row.bold });

  const bodyTop = bandHeight + 25;
  const panelX = 375;
  const panelWidth = right - panelX;
  const inset = 15;
  const sectionHeading = { bold: true, size: 13, color: style.accent } as const;
  const label = { bold: true, color: style.accent } as const;
  const subdued = { color: muted } as const;
  const client = document.clientRut ? `${document.clientName} · RUT ${document.clientRut}` : document.clientName;
  const confirmation = evidence ? "Cada firmante confirmó su aceptación con un código enviado a su correo."
    : "Cada firma se confirma con un código enviado al correo del firmante.";
  const panelRows: { text: string; gap?: number; style?: TextStyle; rule?: boolean }[] = [
    { text: "Cliente", style: label },
    { text: client },
    { text: "Proyecto", gap: 14, rule: true, style: label },
    { text: document.project },
  ];
  if (!manual) {
    panelRows.push(
      { text: "Firmas electrónicas simples", gap: 17, rule: true, style: sectionHeading },
      { text: "Cliente", gap: 8, style: { bold: true } },
      { text: document.clientSigner },
      { text: evidence ? `${dateFormat.format(evidence.clientSignedAt)} (Chile)` : "Pendiente de firma", style: subdued },
      { text: "Agencia", gap: 10, style: { bold: true } },
      { text: document.agencySigner },
      { text: evidence ? `${dateFormat.format(evidence.agencySignedAt)} (Chile)` : "Pendiente de firma", style: subdued },
      { text: confirmation, gap: 13, rule: true, style: subdued },
    );
  }
  const measurePanel = (width: number) => 2 * inset + panelRows.reduce(
    (height, row) => height + (row.gap ?? 0) + measure(row.text, width - 2 * inset, row.style), 0,
  );
  const drawPanel = (x: number, top: number, width: number) => {
    const height = measurePanel(width);
    pdf.roundedRect(x, top, width, height, 9).fill(style.panel);
    let y = top + inset;
    for (const row of panelRows) {
      if (row.rule) rule(x + inset, x + width - inset, y + 5);
      y = write(row.text, x + inset, y + (row.gap ?? 0), width - 2 * inset, row.style);
    }
    return top + height;
  };
  const panelFits = bodyTop + measurePanel(panelWidth) <= pageHeight - pdf.page.margins.bottom;
  const panelBottom = panelFits ? drawPanel(panelX, bodyTop, panelWidth) : bodyTop;
  const leftWidth = panelFits ? panelX - margin - 25 : contentWidth;
  const drawDivider = (bottom: number) => {
    const lastPage = pdf.bufferedPageRange().count - 1;
    pdf.switchToPage(0);
    const dividerBottom = lastPage ? pageHeight - pdf.page.margins.bottom : Math.max(bottom, panelBottom);
    pdf.moveTo(panelX - 13, bodyTop).lineTo(panelX - 13, dividerBottom).lineWidth(0.65).strokeColor(style.line).stroke();
    return lastPage;
  };
  let y = write(document.title, margin, bodyTop, leftWidth, { bold: true, size: 27, lineGap: 1 });
  y = write("Alcance autorizado", margin, y + 16, leftWidth, sectionHeading);
  y = write(document.material, margin, y + 5, leftWidth);
  if (manual && panelFits) {
    const lastPage = drawDivider(y);
    pdf.switchToPage(lastPage);
    if (!lastPage) y = Math.max(y, panelBottom);
  }
  const termsWidth = manual ? contentWidth : leftWidth;
  y = write("Condiciones", margin, y + 14, termsWidth, sectionHeading);
  for (const term of document.terms) y = write(term, margin, y + 6, termsWidth);

  if (panelFits && !manual) drawDivider(y);
  if (!panelFits) {
    const height = measurePanel(contentWidth);
    if (y + 22 + height > pageHeight - pdf.page.margins.bottom) {
      pdf.addPage();
      y = margin - 22;
    }
    y = drawPanel(margin, y + 22, contentWidth);
  }

  if (manual) {
    const signatureTitle = "Firma manuscrita del cliente";
    const signingSpace = 37;
    const fieldWidth = (contentWidth - 2 * inset) * 0.64;
    const signedByStyle = { bold: true, size: 10 };
    const height = 2 * inset + measure(signatureTitle, contentWidth - 2 * inset, sectionHeading)
      + signingSpace + 6 + measure(document.clientSigner, fieldWidth, signedByStyle);
    let top = y + 22;
    if (top + height > pageHeight - pdf.page.margins.bottom) {
      pdf.addPage();
      top = margin;
    }
    pdf.roundedRect(margin, top, contentWidth, height, 9).fill(style.panel);
    const from = margin + inset;
    const dateX = from + fieldWidth + 28;
    const lineY = write(signatureTitle, from, top + inset, contentWidth - 2 * inset, sectionHeading) + signingSpace;
    rule(from, from + fieldWidth, lineY, muted);
    rule(dateX, right - inset, lineY, muted);
    write(document.clientSigner, from, lineY + 6, fieldWidth, signedByStyle);
    write("Fecha", dateX, lineY + 6, right - inset - dateX, signedByStyle);
  }

  const { count } = pdf.bufferedPageRange();
  const footerY = pageHeight - footerHeight;
  for (let index = 0; index < count; index++) {
    pdf.switchToPage(index);
    pdf.page.margins.bottom = 24;
    rule(margin, right, footerY, style.accent);
    write(manual ? `Versión ${document.version} · Firma manuscrita`
      : evidence ? `Versión ${document.version} · Folio ${evidence.id}`
      : `Versión ${document.version} · Muestra para revisión`,
    margin, footerY + 10, contentWidth - 76, { bold: true });
    const marker = manual || evidence ? (count > 1 ? `${index + 1} / ${count}` : "") : "Sin firmas";
    if (marker) write(marker, right - 76, footerY + 10, 76, { ...subdued, align: "right" });
    if (evidence && index === count - 1) {
      write(`Huella SHA-256 del documento:\n${evidence.digest}`, margin, footerY + 28, contentWidth, subdued);
    } else if (!manual && !evidence && index === count - 1) {
      write("La copia firmada incluye las fechas de firma, el folio y la huella SHA-256.",
        margin, footerY + 28, contentWidth, subdued);
    }
  }

  pdf.end();
  return done;
}

export const authorizationFileName = (id: string) => `autorizacion-${id}.pdf`;
