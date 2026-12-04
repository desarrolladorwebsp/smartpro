import { existsSync } from "node:fs";
import path from "node:path";

import PDFDocument from "pdfkit";

import { formatCurrency, TAX_RATE } from "../orders/service";
import { buildQuotePaymentUrls } from "./access";
import { hasQuotePaymentRecipient } from "./checkout";
import { formatQuoteDateLabel } from "./dates";
import { PAYMENT_SETUP_NOTICE, proposalHasRenewal } from "./proposal";
import { buildQuoteCommercialTerms } from "./terms";
import { formatQuoteDiscountLabel, formatQuoteDiscountValue, quoteItemsGross } from "./pricing";
import { getQuoteStatusLabel, type QuoteRecord } from "./types";
import { SMARTPRO_AGENCY_ID } from "../agencies/types";

const COLORS = {
  navy: "#101024",
  violet: "#6D28D9",
  magenta: "#EC168C",
  ink: "#0B0B14",
  muted: "#6E6B7B",
  border: "#E8E5EF",
  surface: "#F8F7FC",
  soft: "#F3F0FA",
  white: "#FFFFFF",
} as const;

const PAGE = {
  width: 595.28,
  height: 841.89,
  margin: 42,
};

const FOOTER_HEIGHT = 50;
const CONTINUATION_HEADER = 40;

function formatDate(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("es-CL", {
    day: "2-digit",
    month: "long",
    year: "numeric",
    timeZone: "America/Santiago",
  }).format(date);
}

function resolveHeaderLogoPath(logoUrl: string): string | null {
  const candidates = logoUrl.startsWith("/")
    ? [path.join(process.cwd(), "public", logoUrl.replace(/^\/+/, ""))]
    : [];

  return candidates.find((candidate) => existsSync(candidate)) ?? null;
}

function collectPdf(doc: InstanceType<typeof PDFDocument>): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
}

export async function buildQuotePdf(quote: QuoteRecord): Promise<Buffer> {
  const agency = quote.agency;
  const doc = new PDFDocument({
    size: "A4",
    margin: PAGE.margin,
    autoFirstPage: true,
    bufferPages: true,
    info: {
      Title: `Cotización ${quote.number}`,
      Author: agency.brandName,
      Subject: `Cotización ${agency.brandName} ${quote.number}`,
      Keywords: `${agency.brandName}, cotización, propuesta comercial`,
    },
  });
  const done = collectPdf(doc);
  const contentWidth = PAGE.width - PAGE.margin * 2;
  const pageBottom = PAGE.height - FOOTER_HEIGHT - 18;
  const onlinePaymentsSupported = quote.agencyId === SMARTPRO_AGENCY_ID && !quote.proposal;
  const hasPaymentRecipient = hasQuotePaymentRecipient(quote);
  const paymentUrls = onlinePaymentsSupported && hasPaymentRecipient ? buildQuotePaymentUrls(quote) : null;
  let y = PAGE.margin;
  const addContentPage = doc.addPage.bind(doc);
  let allowPageBreak = false;

  doc.addPage = ((options?: PDFKit.PDFDocumentOptions) => {
    if (!allowPageBreak) return doc;
    const page = addContentPage(options);
    doc.page.margins.bottom = 0;
    return page;
  }) as typeof doc.addPage;
  doc.page.margins.bottom = 0;

  const drawFooter = () => {
    const footerY = PAGE.height - FOOTER_HEIGHT;
    doc.save();
    doc.rect(0, footerY, PAGE.width, FOOTER_HEIGHT).fill(COLORS.navy);
    doc.rect(0, footerY, PAGE.width, 3).fill(COLORS.magenta);
    doc.fillColor(COLORS.white).font("Helvetica").fontSize(8).text(
      [agency.brandName, agency.email, agency.phone].filter(Boolean).join("  ·  "),
      PAGE.margin,
      footerY + 14,
      { width: contentWidth, align: "center", lineBreak: false, height: 12 },
    );
    doc.fillColor("#C9C6D6").fontSize(7.5).text(agency.website, PAGE.margin, footerY + 28, {
      width: contentWidth,
      align: "center",
      lineBreak: false,
      height: 10,
      ...(agency.website ? { link: agency.website } : {}),
    });
    doc.restore();
  };

  const drawContinuationHeader = () => {
    doc.save();
    doc.rect(0, 0, PAGE.width, CONTINUATION_HEADER).fill(COLORS.navy);
    doc.rect(0, CONTINUATION_HEADER, PAGE.width / 2, 3).fill(COLORS.violet);
    doc.rect(PAGE.width / 2, CONTINUATION_HEADER, PAGE.width / 2, 3).fill(COLORS.magenta);
    doc.fillColor(COLORS.white).font("Helvetica-Bold").fontSize(10).text(`Cotización ${quote.number}`, PAGE.margin, 14, {
      width: contentWidth / 2,
    });
    doc.fillColor("#C9C6D6").font("Helvetica").fontSize(8).text(agency.brandName, PAGE.margin, 14, {
      width: contentWidth,
      align: "right",
    });
    doc.restore();
  };

  const ensureSpace = (needed: number) => {
    if (y + needed < pageBottom) return;
    allowPageBreak = true;
    addContentPage();
    allowPageBreak = false;
    doc.page.margins.bottom = 0;
    drawContinuationHeader();
    y = CONTINUATION_HEADER + 18;
  };

  const drawSectionTitle = (title: string) => {
    const label = title.toUpperCase();
    doc.font("Helvetica-Bold").fontSize(8);
    const height = doc.heightOfString(label, { width: contentWidth });
    // Keep the heading with at least the first line of the section.
    ensureSpace(height + 45);
    y += 10;
    doc.fillColor(COLORS.violet).text(label, PAGE.margin, y, { width: contentWidth });
    y += Math.max(0, height - 9);
    doc
      .moveTo(PAGE.margin, y + 12)
      .lineTo(PAGE.margin + 36, y + 12)
      .strokeColor(COLORS.magenta)
      .lineWidth(1.5)
      .stroke();
    y += 20;
  };

  const drawParagraph = (text: string, options?: { bold?: boolean; color?: string; size?: number }) => {
    const size = options?.size ?? 9;
    doc.font(options?.bold ? "Helvetica-Bold" : "Helvetica").fontSize(size);
    const height = doc.heightOfString(text, { width: contentWidth });
    ensureSpace(height + 10);
    doc.fillColor(options?.color ?? COLORS.ink).text(text, PAGE.margin, y, { width: contentWidth, height });
    y += height + 8;
  };

  const drawBullets = (items: string[]) => {
    for (const item of items) {
      const bullet = `•  ${item}`;
      doc.font("Helvetica").fontSize(9);
      const height = Math.max(14, doc.heightOfString(bullet, { width: contentWidth - 8 }));
      ensureSpace(height + 4);
      doc.fillColor(COLORS.ink).text(bullet, PAGE.margin, y, { width: contentWidth, height });
      y += height + 3;
    }
  };

  const drawButton = (input: {
    x: number;
    y: number;
    width: number;
    height: number;
    fill: string;
    label: string;
    url?: string | null;
    textColor?: string;
    border?: string;
  }) => {
    doc.save();
    if (input.border) {
      doc.roundedRect(input.x, input.y, input.width, input.height, 7).lineWidth(1).strokeColor(input.border).fillAndStroke(input.fill, input.border);
    } else {
      doc.roundedRect(input.x, input.y, input.width, input.height, 7).fill(input.fill);
    }
    doc
      .fillColor(input.textColor ?? COLORS.white)
      .font("Helvetica-Bold")
      .fontSize(9)
      .text(input.label, input.x + 6, input.y + input.height / 2 - 6, {
        width: input.width - 12,
        align: "center",
      });
    if (input.url) {
      doc.link(input.x, input.y, input.width, input.height, input.url);
    }
    doc.restore();
  };

  doc.rect(0, 0, PAGE.width, 108).fill(COLORS.navy);
  doc.rect(0, 0, 8, 108).fill(COLORS.magenta);
  doc
    .opacity(0.18)
    .polygon([PAGE.width - 170, 0], [PAGE.width, 0], [PAGE.width, 108], [PAGE.width - 70, 108])
    .fill(COLORS.violet);
  doc.opacity(1);
  doc.rect(0, 108, PAGE.width / 2, 4).fill(COLORS.violet);
  doc.rect(PAGE.width / 2, 108, PAGE.width / 2, 4).fill(COLORS.magenta);

  const logoPath = resolveHeaderLogoPath(agency.logoUrl);
  if (logoPath) {
    doc.image(logoPath, PAGE.margin, 28, { fit: [210, 52] });
  } else {
    doc.fillColor(COLORS.white).font("Helvetica-Bold").fontSize(22).text(agency.brandName, PAGE.margin, 36);
  }

  if (agency.tagline) {
    doc.fillColor(COLORS.white).font("Helvetica-Bold").fontSize(11).text(agency.tagline, PAGE.margin, 36, {
      width: contentWidth,
      align: "right",
    });
  }
  if (agency.website) {
    doc.fillColor("#C9C6D6").fontSize(8).text(agency.website.replace(/^https?:\/\//, ""), PAGE.margin, 70, {
      width: contentWidth,
      align: "right",
      link: agency.website,
    });
  }

  y = 128;
  doc.fillColor(COLORS.magenta).font("Helvetica-Bold").fontSize(8).text("COTIZACIÓN", PAGE.margin, y);
  y += 14;
  doc.fillColor(COLORS.navy).font("Helvetica-Bold").fontSize(24).text(quote.number, PAGE.margin, y);
  doc
    .moveTo(PAGE.margin, y + 30)
    .lineTo(PAGE.margin + 42, y + 30)
    .strokeColor(COLORS.magenta)
    .lineWidth(2.5)
    .stroke();
  doc.fillColor(COLORS.muted).font("Helvetica").fontSize(10).text("Propuesta comercial", PAGE.margin, y + 36);

  const dateCardWidth = 196;
  const dateCardX = PAGE.width - PAGE.margin - dateCardWidth;
  doc.roundedRect(dateCardX, 128, dateCardWidth, quote.proposal?.showExpiration === false ? 40 : 62, 8).fill(COLORS.soft);
  doc.fillColor(COLORS.muted).font("Helvetica-Bold").fontSize(7).text("FECHA DE EMISIÓN", dateCardX + 14, 138);
  doc.fillColor(COLORS.ink).font("Helvetica-Bold").fontSize(9).text(formatDate(quote.createdAt), dateCardX + 14, 150, {
    width: dateCardWidth - 28,
  });
  if (quote.proposal?.showExpiration !== false) {
    doc.fillColor(COLORS.muted).font("Helvetica-Bold").fontSize(7).text("VÁLIDA HASTA", dateCardX + 14, 168);
    doc.fillColor(COLORS.ink).font("Helvetica-Bold").fontSize(9).text(formatDate(quote.validUntil), dateCardX + 14, 180, {
      width: dateCardWidth - 28,
    });
  }

  y = 210;
  const cardGap = 12;
  const cardWidth = (contentWidth - cardGap) / 2;
  const issuerLines = [
    agency.legalName,
    agency.rut ? `RUT ${agency.rut}` : "",
    agency.address,
    agency.commune,
    agency.phone,
    agency.email,
    agency.website.replace(/^https?:\/\//, ""),
  ].filter(Boolean);
  const clientLines = [
    quote.clientName,
    quote.clientRut ? `RUT ${quote.clientRut}` : "",
    quote.clientEmail,
    quote.clientPhone,
    quote.clientAddress,
  ].filter(Boolean);

  doc.font("Helvetica").fontSize(8.5);
  const issuerBody = `${agency.brandName}\n${issuerLines.join("\n")}`;
  const clientTitle = quote.clientCompany || quote.clientName || "Cliente";
  const clientBody = `${clientTitle}\n${clientLines.join("\n")}`;
  const hasRecipient = Boolean(quote.clientId || quote.businessId);
  const issuerWidth = hasRecipient ? cardWidth : contentWidth;
  const issuerInnerWidth = issuerWidth - 24;
  const clientInnerWidth = cardWidth - 24;
  const clientX = PAGE.margin + cardWidth + cardGap;
  const issuerHeight = doc.heightOfString(issuerBody, { width: issuerInnerWidth });
  const clientHeight = hasRecipient ? doc.heightOfString(clientBody, { width: clientInnerWidth }) : 0;
  const cardHeight = Math.max(issuerHeight, clientHeight) + 36;

  ensureSpace(cardHeight + 8);
  doc.roundedRect(PAGE.margin, y, issuerWidth, cardHeight, 10).fill(COLORS.surface);
  doc.fillColor(COLORS.violet).font("Helvetica-Bold").fontSize(7.5).text("EMITIDA POR", PAGE.margin + 12, y + 10);
  doc.fillColor(COLORS.ink).font("Helvetica-Bold").fontSize(10).text(agency.brandName, PAGE.margin + 12, y + 24, {
    width: issuerInnerWidth,
  });
  doc
    .fillColor(COLORS.muted)
    .font("Helvetica")
    .fontSize(8.5)
    .text(issuerLines.join("\n"), PAGE.margin + 12, y + 40, { width: issuerInnerWidth });
  if (hasRecipient) {
    doc.roundedRect(clientX, y, cardWidth, cardHeight, 10).fill(COLORS.surface);
    doc.fillColor(COLORS.violet).font("Helvetica-Bold").fontSize(7.5).text("CLIENTE", clientX + 12, y + 10);
    doc.fillColor(COLORS.ink).fontSize(10).text(clientTitle, clientX + 12, y + 24, { width: clientInnerWidth });
    if (clientLines.length) {
      doc.fillColor(COLORS.muted).font("Helvetica").fontSize(8.5)
        .text(clientLines.join("\n"), clientX + 12, y + 40, { width: clientInnerWidth });
    }
  }
  y += cardHeight + 18;

  const columns = [
    { label: "Servicio / plan", width: 248 },
    { label: "Cant.", width: 48 },
    { label: "Precio", width: 92 },
    { label: "Total", width: 91 },
  ];
  const tableWidth = columns.reduce((sum, column) => sum + column.width, 0);

  ensureSpace(48);
  doc.roundedRect(PAGE.margin, y, tableWidth, 22, 6).fill(COLORS.navy);
  let headerX = PAGE.margin + 8;
  doc.fillColor(COLORS.white).font("Helvetica-Bold").fontSize(8);
  doc.text(columns[0].label, headerX, y + 7, { width: columns[0].width - 8 });
  headerX += columns[0].width;
  doc.text(columns[1].label, headerX, y + 7, { width: columns[1].width - 8, align: "right" });
  headerX += columns[1].width;
  doc.text(columns[2].label, headerX, y + 7, { width: columns[2].width - 8, align: "right" });
  headerX += columns[2].width;
  doc.text(columns[3].label, headerX, y + 7, { width: columns[3].width - 16, align: "right" });
  y += 22;

  for (const [index, item] of quote.items.entries()) {
    const name = item.planName || "Servicio";
    const category = `${item.categoryName}${item.subcategoryName ? ` · ${item.subcategoryName}` : ""}`;
    doc.font("Helvetica-Bold").fontSize(9);
    const nameHeight = doc.heightOfString(name, { width: columns[0].width - 12 });
    doc.font("Helvetica").fontSize(8);
    const categoryHeight = doc.heightOfString(category, { width: columns[0].width - 12 });
    const rowHeight = Math.max(34, nameHeight + categoryHeight + 14);

    ensureSpace(rowHeight + 4);
    if (index % 2 === 0) {
      doc.rect(PAGE.margin, y, tableWidth, rowHeight).fill(COLORS.surface);
    }

    const textX = PAGE.margin + 8;
    doc.fillColor(COLORS.ink).font("Helvetica-Bold").fontSize(9).text(name, textX, y + 6, {
      width: columns[0].width - 12,
    });
    doc.fillColor(COLORS.muted).font("Helvetica").fontSize(8).text(category, textX, y + 8 + nameHeight, {
      width: columns[0].width - 12,
    });

    const moneyY = y + Math.max(10, (rowHeight - 10) / 2);
    let moneyX = PAGE.margin + columns[0].width;
    doc.fillColor(COLORS.ink).font("Helvetica").fontSize(9);
    doc.text(String(item.quantity), moneyX, moneyY, { width: columns[1].width - 8, align: "right" });
    moneyX += columns[1].width;
    doc.text(formatCurrency(item.unitPrice), moneyX, moneyY, { width: columns[2].width - 8, align: "right" });
    moneyX += columns[2].width;
    doc.font("Helvetica-Bold").text(formatCurrency(item.subtotal), moneyX, moneyY, {
      width: columns[3].width - 16,
      align: "right",
    });
    y += rowHeight;
  }

  y += 14;
  const discountLabel = formatQuoteDiscountLabel(quote);
  ensureSpace(discountLabel ? 108 : 92);
  const totalsWidth = 230;
  const totalsX = PAGE.width - PAGE.margin - totalsWidth;
  const taxPercent = Math.round((quote.items[0]?.taxRate ?? TAX_RATE) * 100);
  const gross = quoteItemsGross(quote.items);

  const drawTotalRow = (label: string, value: string, muted = true) => {
    doc.fillColor(muted ? COLORS.muted : COLORS.ink).font("Helvetica").fontSize(9).text(label, totalsX, y, { width: 110 });
    doc.fillColor(COLORS.ink).text(value, totalsX + 110, y, { width: 120, align: "right" });
    y += 16;
  };

  drawTotalRow("Subtotal", formatCurrency(gross.subtotal));
  if (discountLabel) {
    drawTotalRow(discountLabel, formatQuoteDiscountValue(quote));
  }
  drawTotalRow(`IVA (${taxPercent}%)`, formatCurrency(quote.tax));
  doc.moveTo(totalsX, y).lineTo(PAGE.width - PAGE.margin, y).strokeColor(COLORS.border).lineWidth(1).stroke();
  y += 10;
  doc.fillColor(COLORS.navy).font("Helvetica-Bold").fontSize(10).text(proposalHasRenewal(quote.proposal) ? "BASE COTIZADA" : "INVERSIÓN TOTAL", totalsX, y + 2, { width: 110 });
  doc.fillColor(COLORS.magenta).font("Helvetica-Bold").fontSize(16).text(formatCurrency(quote.total), totalsX + 90, y, {
    width: 140,
    align: "right",
  });
  y += 22;
  doc.fillColor(COLORS.muted).font("Helvetica").fontSize(8).text("IVA incluido", totalsX, y, { width: totalsWidth, align: "right" });
  y += 18;

  const payBoxHeight = paymentUrls ? 92 : 58;
  ensureSpace(payBoxHeight + 8);
  doc.roundedRect(PAGE.margin, y, contentWidth, payBoxHeight, 12).fill(COLORS.soft);
  if (paymentUrls) {
    doc.fillColor(COLORS.navy).font("Helvetica-Bold").fontSize(12).text("Elige cómo pagar tu cotización", PAGE.margin + 16, y + 12, {
      width: contentWidth - 32,
    });
    doc.fillColor(COLORS.muted).font("Helvetica").fontSize(8.5).text("Paga fácil, seguro y 100% online. El monto se carga desde esta cotización.", PAGE.margin + 16, y + 30, {
      width: 320,
    });
    const buttonY = y + 48;
    const buttonHeight = 28;
    const buttonWidth = 132;
    drawButton({ x: PAGE.margin + 16, y: buttonY, width: buttonWidth, height: buttonHeight, fill: COLORS.magenta, label: "Pagar con Webpay", url: paymentUrls.webpayUrl });
    drawButton({ x: PAGE.margin + 16 + buttonWidth + 10, y: buttonY, width: buttonWidth + 16, height: buttonHeight, fill: COLORS.violet, label: "Pagar con Mercado Pago", url: paymentUrls.mercadoPagoUrl });
    drawButton({ x: PAGE.width - PAGE.margin - 148, y: buttonY, width: 132, height: buttonHeight, fill: COLORS.white, textColor: COLORS.navy, border: COLORS.border, label: "Ver datos bancarios", url: paymentUrls.bankUrl });
  } else if (quote.proposal) {
    doc.fillColor(COLORS.navy).font("Helvetica-Bold").fontSize(11).text("Coordinación del pago", PAGE.margin + 16, y + 13, { width: contentWidth - 32 });
    doc.fillColor(COLORS.muted).font("Helvetica").fontSize(8.5).text(PAYMENT_SETUP_NOTICE, PAGE.margin + 16, y + 31, { width: contentWidth - 32 });
  } else if (onlinePaymentsSupported && !hasPaymentRecipient) {
    doc.fillColor(COLORS.navy).font("Helvetica-Bold").fontSize(11).text("Coordinación del pago", PAGE.margin + 16, y + 13, { width: contentWidth - 32 });
    doc.fillColor(COLORS.muted).font("Helvetica").fontSize(8.5).text("Contacta a la agencia para coordinar el pago de esta cotización.", PAGE.margin + 16, y + 31, { width: contentWidth - 32 });
  } else {
    doc.fillColor(COLORS.navy).font("Helvetica-Bold").fontSize(11).text("Pago por transferencia bancaria", PAGE.margin + 16, y + 13, { width: contentWidth - 32 });
    doc.fillColor(COLORS.muted).font("Helvetica").fontSize(8.5).text(`Usa los datos bancarios de ${agency.brandName} incluidos en esta propuesta.`, PAGE.margin + 16, y + 31, { width: contentWidth - 32 });
  }
  y += payBoxHeight + 8;
  if (paymentUrls) {
    doc.fillColor(COLORS.muted).font("Helvetica").fontSize(8).text("Aceptamos tarjetas de débito, crédito y prepago.", PAGE.margin, y, { width: contentWidth });
    y += 10;
  }

  const terms = buildQuoteCommercialTerms({
    items: quote.items,
    agency,
    deliveryBusinessDays: quote.deliveryBusinessDays,
    initialPaymentPercent: quote.initialPaymentPercent,
    proposal: quote.proposal,
    validUntilLabel: quote.validUntil ? formatQuoteDateLabel(quote.validUntil) : null,
  });

  drawSectionTitle(terms.scopeTitle);
  drawParagraph(terms.scopeIntro, { bold: true });

  if (terms.scopeGroups.length === 0) {
    drawParagraph("Según el detalle de los planes cotizados.", { color: COLORS.muted });
  } else {
    for (const group of terms.scopeGroups) {
      if (terms.scopeGroups.length > 1) {
        drawParagraph(group.planName, { bold: true });
      }
      drawBullets(group.items);
      y += 4;
    }
  }

  for (const [index, section] of terms.sections.entries()) {
    const isBankSection = index === terms.sections.length - 1;
    if (isBankSection) {
      doc.addNamedDestination("datos-bancarios");
    }
    drawSectionTitle(section.title);
    if (section.intro) {
      drawParagraph(section.intro);
    }
    if (section.items?.length) {
      drawBullets(section.items);
    }
    if (section.paragraphs?.length) {
      for (const paragraph of section.paragraphs) {
        for (const line of paragraph.split(/\r?\n/)) {
          if (line.trim()) drawParagraph(line);
        }
      }
    }
  }

  if (quote.notes) {
    drawSectionTitle("Observaciones");
    drawParagraph(quote.notes);
  }

  drawSectionTitle(`Contacto ${agency.brandName}`);
  drawParagraph([
    agency.brandName,
    agency.legalName,
    agency.rut ? `RUT ${agency.rut}` : "",
    [agency.address, agency.commune].filter(Boolean).join(", "),
    [agency.phone, agency.email].filter(Boolean).join(" · "),
    agency.website,
  ].filter(Boolean).join("\n"));
  doc.fillColor(COLORS.muted).font("Helvetica").fontSize(8).text(`Estado interno: ${getQuoteStatusLabel(quote.status)}`, PAGE.margin, y, {
    width: contentWidth,
  });

  const range = doc.bufferedPageRange();
  for (let pageIndex = 0; pageIndex < range.count; pageIndex += 1) {
    doc.switchToPage(range.start + pageIndex);
    drawFooter();
    doc.fillColor("#C9C6D6").font("Helvetica").fontSize(7).text(`Página ${pageIndex + 1} de ${range.count}`, PAGE.margin, PAGE.height - 16, {
      width: contentWidth,
      align: "right",
      lineBreak: false,
      height: 10,
    });
  }

  doc.end();
  return done;
}
