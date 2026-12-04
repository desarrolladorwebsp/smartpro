import test from "node:test";
import assert from "node:assert/strict";
import { inflateSync } from "node:zlib";

import { buildQuotePdf } from "./pdf";
import type { QuoteRecord } from "./types";
import { DEFAULT_AGENCIES } from "../agencies/types";

function searchablePdfText(pdf: Buffer): string {
  const source = pdf.toString("latin1");
  const streams = [...source.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)].map((match) => {
    const stream = Buffer.from(match[1] ?? "", "latin1");
    try { return inflateSync(stream).toString("latin1"); } catch { return ""; }
  });
  const decodedStreams = streams.join("\n");
  const hexStrings = [...decodedStreams.matchAll(/<([0-9A-Fa-f]+)>/g)]
    .map((match) => Buffer.from(match[1] ?? "", "hex").toString("latin1"))
    .join(" ");
  return `${source}\n${decodedStreams}\n${hexStrings}`;
}

const quote: QuoteRecord = {
  id: "quote-1",
  number: "COT-2026-0001",
  status: "CREATED",
  clientId: "client-1",
  clientName: "Ana Pérez",
  clientCompany: "Empresa Demo SpA",
  clientEmail: "ana@empresa.cl",
  clientPhone: "+56 9 1111 1111",
  clientRut: "76.123.456-7",
  clientAddress: "Santa Elena 941 B",
  agencyId: "smartpro",
  agency: DEFAULT_AGENCIES[0]!,
  createdByEmail: "ejecutivo@smartpro.cl",
  notes: "Incluye implementación inicial.",
  validUntil: "2026-09-24T23:59:59.000Z",
  deliveryBusinessDays: 15,
  initialPaymentPercent: 50,
  discountType: "NONE",
  discountValue: 0,
  discountAmount: 0,
  subtotal: 100000,
  tax: 19000,
  total: 119000,
  sentAt: null,
  createdAt: "2026-09-09T12:00:00.000Z",
  updatedAt: "2026-09-09T12:00:00.000Z",
  items: [
    {
      id: "item-1",
      planId: "plan-1",
      planName: "Plan Pro corporativo con nombre extendido para comprobar el ajuste de texto en la tabla",
      categoryName: "Marketing digital",
      subcategoryName: "Sitios web",
      quantity: 2,
      unitPrice: 50000,
      taxRate: 0.19,
      includedItems: ["Hosting anual", "Soporte"],
      subtotal: 100000,
      tax: 19000,
      total: 119000,
      sortOrder: 0,
    },
  ],
};

test("buildQuotePdf genera un PDF corporativo con datos de la cotización", async () => {
  const previousSecret = process.env.ADMIN_SESSION_SECRET;
  const previousUrl = process.env.APP_URL;
  process.env.ADMIN_SESSION_SECRET = "pdf-quote-secret";
  process.env.APP_URL = "https://smartpro.cl";

  try {
    const pdf = await buildQuotePdf(quote);
    const searchable = searchablePdfText(pdf).replace(/\0/g, "");

    assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
    assert.ok(pdf.length > 1000);
    const pageCount = pdf.toString("latin1").match(/\/Type\s*\/Page(?!s)/g)?.length ?? 0;
    assert.ok(pageCount >= 1 && pageCount <= 3, `el PDF no debe agregar hojas en blanco (${pageCount})`);
    assert.match(searchable, /COT-2026-0001/);
    assert.match(searchable, /SmartPro/);
    assert.match(searchable, /\/URI\s*\(/);
    assert.match(searchable, /cotizacion\//);
    assert.match(searchable, /pago=webpay/);
    assert.match(searchable, /pago=mercadopago/);
    assert.match(searchable, /#datos-bancarios/);
    assert.doesNotMatch(searchable, /pago=webpay.*119000|119000.*pago=webpay/);
  } finally {
    if (previousSecret === undefined) delete process.env.ADMIN_SESSION_SECRET;
    else process.env.ADMIN_SESSION_SECRET = previousSecret;
    if (previousUrl === undefined) delete process.env.APP_URL;
    else process.env.APP_URL = previousUrl;
  }
});

test("buildQuotePdf usa solo la identidad y cuenta bancaria de SmartStudio", async () => {
  const previousSecret = process.env.ADMIN_SESSION_SECRET;
  const previousUrl = process.env.APP_URL;
  process.env.ADMIN_SESSION_SECRET = "pdf-agency-secret";
  process.env.APP_URL = "https://smartpro.cl";
  try {
    const pdf = await buildQuotePdf({ ...quote, agencyId: "smartstudio", agency: DEFAULT_AGENCIES[1]! });
    const searchable = searchablePdfText(pdf).replace(/\0/g, "");
    assert.match(searchable, /SmartStudio/);
    assert.match(searchable, /Vilero Group SpA/);
    assert.match(searchable, /77174361/);
    assert.doesNotMatch(searchable, /97610224/);
    assert.doesNotMatch(searchable, /pago=webpay/);
    assert.doesNotMatch(searchable, /smartpro\.cl|Agencia de marketing digital|Ideas.*Tecnología/);
  } finally {
    if (previousSecret === undefined) delete process.env.ADMIN_SESSION_SECRET;
    else process.env.ADMIN_SESSION_SECRET = previousSecret;
    if (previousUrl === undefined) delete process.env.APP_URL;
    else process.env.APP_URL = previousUrl;
  }
});

test("el PDF sin cliente omite el destinatario y el acceso a pagos en línea", async () => {
  const previousSecret = process.env.ADMIN_SESSION_SECRET;
  const previousUrl = process.env.APP_URL;
  process.env.ADMIN_SESSION_SECRET = "pdf-unassigned-test-secret";
  process.env.APP_URL = "https://smartpro.cl";

  try {
    const pdf = await buildQuotePdf({ ...quote, clientId: null, businessId: null });
    const searchable = searchablePdfText(pdf).replace(/\s|\0/g, "");

    assert.ok(searchable.includes("EMITIDAPOR"), "el PDF conserva los datos de la agencia");
    assert.ok(!/CLIENTE|EmpresaDemoSpA|ana@empresa\.cl/.test(searchable), "el PDF omite el bloque destinatario");
    assert.ok(!/pago=webpay|pago=mercadopago/.test(searchable), "el PDF no enlaza a un cobro sin destinatario");
  } finally {
    if (previousSecret === undefined) delete process.env.ADMIN_SESSION_SECRET;
    else process.env.ADMIN_SESSION_SECRET = previousSecret;
    if (previousUrl === undefined) delete process.env.APP_URL;
    else process.env.APP_URL = previousUrl;
  }
});
