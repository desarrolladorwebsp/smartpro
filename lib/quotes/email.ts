import { getAppUrl } from "../app-url";
import { sendEmail } from "../email/resend";
import { renderCorporateEmail } from "../email/template";
import { formatCurrency } from "../orders/service";
import { buildQuotePaymentUrls } from "./access";
import { hasQuotePaymentRecipient } from "./checkout";
import { buildQuotePdf } from "./pdf";
import { PAYMENT_SETUP_NOTICE, paymentScheduleText, proposalHasRenewal } from "./proposal";
import { formatQuoteDiscountLabel } from "./pricing";
import { getQuoteStatusLabel, type QuoteRecord } from "./types";
import { SMARTPRO_AGENCY_ID } from "../agencies/types";

function formatDate(value: string | null): string {
  if (!value) return "Sin vencimiento";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Sin vencimiento";
  return new Intl.DateTimeFormat("es-CL", {
    day: "2-digit",
    month: "long",
    year: "numeric",
    timeZone: "America/Santiago",
  }).format(date);
}

export function buildQuoteEmail(quote: QuoteRecord, appUrl = getAppUrl()) {
  const greetingName = quote.clientName || quote.clientCompany || "equipo";
  const accessUrls = buildQuotePaymentUrls(quote, appUrl);
  const paymentUrls = quote.agencyId === SMARTPRO_AGENCY_ID && !quote.proposal && hasQuotePaymentRecipient(quote) ? accessUrls : null;
  const proposal = quote.proposal;
  const totalLabel = proposalHasRenewal(proposal) ? "Base cotizada" : "Total de la cotización";
  const viewUrl = accessUrls?.viewUrl ?? appUrl.replace(/\/$/, "");

  return renderCorporateEmail({
    title: `Cotización ${quote.number} — ${quote.agency.brandName}`,
    preheader: `Cotización ${quote.number} · ${totalLabel}: ${formatCurrency(quote.total)}.`,
    heading: `Cotización ${quote.number}`,
    greeting: `Hola ${greetingName},`,
    intro: [
      `Adjuntamos la cotización ${quote.number} preparada por ${quote.agency.brandName} para ${quote.clientCompany || quote.clientName}.`,
      "El documento PDF incluye el detalle de servicios, valores e información de pago.",
    ],
    highlight: {
      label: totalLabel,
      value: formatCurrency(quote.total),
    },
    details: [
      { label: "Agencia", value: quote.agency.brandName },
      { label: "Entidad legal", value: quote.agency.legalName },
      ...(quote.agency.rut ? [{ label: "RUT", value: quote.agency.rut }] : []),
      ...(quote.agency.email ? [{ label: "Correo de contacto", value: quote.agency.email }] : []),
      ...(quote.agency.phone ? [{ label: "Teléfono", value: quote.agency.phone }] : []),
      { label: "Titular de la cuenta", value: quote.agency.bankAccountHolder },
      ...(quote.agency.bankRut ? [{ label: "RUT del titular", value: quote.agency.bankRut }] : []),
      ...(quote.agency.bankName ? [{ label: "Banco", value: quote.agency.bankName }] : []),
      ...(quote.agency.bankAccountType ? [{ label: "Tipo de cuenta", value: quote.agency.bankAccountType }] : []),
      ...(quote.agency.bankAccountNumber ? [{ label: "Número de cuenta", value: quote.agency.bankAccountNumber }] : []),
      ...(quote.agency.bankEmail ? [{ label: "Correo de la cuenta", value: quote.agency.bankEmail }] : []),
      { label: "Número", value: quote.number },
      { label: "Estado", value: getQuoteStatusLabel(quote.status) },
      { label: "Emisión", value: formatDate(quote.createdAt) },
      ...(proposal?.showExpiration === false ? [] : [{ label: "Vencimiento", value: formatDate(quote.validUntil) }]),
      ...(proposal?.showDelivery ? [{ label: "Plazo de entrega", value: `${quote.deliveryBusinessDays} días hábiles` }] : []),
      ...(proposal?.showDeposit ? [{ label: "Pago inicial propuesto", value: `${quote.initialPaymentPercent}%` }] : []),
      ...(proposal?.payments.map((schedule, index) => ({
        label: quote.items[index].planName,
        value: paymentScheduleText(schedule),
      })) ?? []),
      ...(proposal?.blocks.map(({ title, description }) => ({ label: title, value: description })) ?? []),
      { label: "Servicios", value: String(quote.items.length) },
      ...(formatQuoteDiscountLabel(quote)
        ? [{ label: "Descuento", value: `${formatQuoteDiscountLabel(quote)} (${formatCurrency(quote.discountAmount)})` }]
        : []),
    ],
    notices: [...(proposal ? [PAYMENT_SETUP_NOTICE] : []), "Este correo incluye la cotización en PDF como archivo adjunto."],
    closing: "Quedamos atentos para resolver cualquier consulta y coordinar el siguiente paso.",
    cta: {
      href: viewUrl,
      label: paymentUrls ? "Ver cotización y pagar" : `Ver cotización de ${quote.agency.brandName}`,
    },
    brandName: quote.agency.brandName,
    brandLogoUrl: quote.agency.logoUrl,
    signature: `Equipo ${quote.agency.brandName}`,
    appUrl,
  });
}

export async function sendQuoteEmail(quote: QuoteRecord) {
  if (!quote.clientEmail) {
    throw new Error("El cliente no tiene un correo electrónico registrado.");
  }

  const outboundQuote = { ...quote, status: "SENT" as const };
  const { html, text } = buildQuoteEmail(outboundQuote);
  const pdf = await buildQuotePdf(outboundQuote);

  return sendEmail({
    ...(quote.agency.email ? { from: `${quote.agency.brandName} <${quote.agency.email}>` } : {}),
    to: quote.clientEmail,
    subject: `Cotización ${quote.number} — ${quote.agency.brandName}`,
    html,
    text,
    attachments: [
      {
        filename: `${quote.number}.pdf`,
        content: pdf,
        contentType: "application/pdf",
      },
    ],
  });
}
