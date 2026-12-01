import test from "node:test";
import assert from "node:assert/strict";

import { buildAuthorizationEmail } from "../authorizations/email";
import { DEFAULT_AGENCIES } from "../agencies/types";
import { EMAIL_BRAND, getEmailLogoUrl, normalizeAppUrl } from "./brand";
import { escapeHtml } from "./html";
import { renderCorporateEmail } from "./template";

test("normalizeAppUrl exige APP_URL válido y elimina el slash final", () => {
  assert.equal(normalizeAppUrl("https://smartpro.cl/"), "https://smartpro.cl");
  assert.throws(() => normalizeAppUrl(" "), /APP_URL/);
  assert.throws(() => normalizeAppUrl("ftp://smartpro.cl"), /HTTP/);
});

test("getEmailLogoUrl construye el logo con APP_URL y no hardcodea localhost", () => {
  const logoUrl = getEmailLogoUrl("https://smartpro.cl/");

  assert.equal(logoUrl, "https://smartpro.cl/images/logo/logo-smartpro-01.png");
  assert.doesNotMatch(logoUrl, /localhost/);
});

test("escapeHtml evita inyección en el HTML del correo", () => {
  assert.equal(escapeHtml(`Admin <img src=x>`), "Admin &lt;img src=x&gt;");
});

test("renderCorporateEmail reutiliza logo, paleta, CTA y firma", () => {
  const { html, text } = renderCorporateEmail({
    title: "Prueba SmartPro",
    preheader: "Vista previa",
    heading: "Asunto corporativo",
    greeting: "Hola,",
    intro: "Cuerpo del mensaje.",
    highlight: { label: "Rol asignado", value: 'Ejecutivo <script>' },
    actionText: "Continúa con el siguiente enlace:",
    cta: { href: "https://smartpro.cl/accion", label: "Completar invitación" },
    notices: ["Este enlace expira en 72 horas y solo puede usarse una vez."],
    closing: "Puedes ignorar este correo.",
    appUrl: "https://smartpro.cl",
  });

  assert.match(html, /logo-smartpro-01\.png/);
  assert.match(html, /email-logo-plate/);
  assert.match(html, /background-image:linear-gradient\(#FFFFFF,#FFFFFF\)/);
  assert.match(html, /https:\/\/smartpro\.cl\/images\/logo\/logo-smartpro-01\.png/);
  assert.match(html, /#101024/);
  assert.match(html, /#6D28D9/);
  assert.match(html, /#EC168C/);
  assert.match(html, /#FFFFFF|#fff/i);
  assert.match(html, /Completar invitación/);
  assert.match(html, /href="https:\/\/smartpro\.cl\/accion"/);
  assert.match(html, /Rol asignado/);
  assert.match(html, /Ejecutivo &lt;script&gt;/);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /Equipo SmartPro/);
  assert.match(html, /max-width:600px/);
  assert.match(html, /@media only screen and \(max-width: 620px\)/);
  assert.doesNotMatch(html, /<script[\s>]/i);
  assert.doesNotMatch(html, /localhost/);
  assert.match(text, /Rol asignado: Ejecutivo <script>/);
  assert.match(text, /https:\/\/smartpro\.cl\/accion/);
  assert.match(text, /Equipo SmartPro/);
  assert.equal(text.includes(EMAIL_BRAND.signature), true);
});

test("los correos de autorización conservan la identidad y el enlace directo de firma", () => {
  const appUrl = "https://smartpro.cl";
  const href = `${appUrl}/firmar-autorizacion#fragmento-de-prueba`;

  for (const agency of DEFAULT_AGENCIES) {
    const document = { agency, project: "Foto & video <marca>" };
    const invitation = buildAuthorizationEmail(document, "Paula", { kind: "invitation", href }, appUrl);
    const logo = agency.id === "smartpro" ? "logo-smartpro-01.png" : "logo-smartstudio.png";
    const instagram = agency.id === "smartpro" ? "smartpro.chile" : "smartstudiochile";
    assert.ok(invitation.html.includes(logo));
    assert.ok(invitation.html.includes(`https://www.instagram.com/${instagram}/`));
    assert.ok(invitation.html.includes(`href="${href}"`));
    assert.match(invitation.html, /Foto &amp; video &lt;marca&gt;/);
    assert.ok(invitation.text.includes(href));
    assert.match(invitation.text, /vence en 7 días/);

    const code = "014789";
    const challenge = buildAuthorizationEmail(document, "Paula", { kind: "code", code }, appUrl);
    assert.ok(challenge.html.includes(`>${code}</p>`));
    assert.ok(challenge.text.includes(`Código de verificación: ${code}`));
    assert.match(challenge.text, /vence en 10 minutos/);
    assert.ok(!challenge.subject.includes(code));
    assert.equal(challenge.html.split(code).length, 2);

    const receipt = buildAuthorizationEmail(document, "Paula", { kind: "receipt", folio: "prueba-123" }, appUrl);
    assert.match(receipt.html, /prueba-123/);
    assert.match(receipt.text, /Adjuntamos tu copia en PDF/);
  }
});
