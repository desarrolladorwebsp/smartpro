import assert from "node:assert/strict";
import test from "node:test";
import { parseIncomingContacts } from "./contact";

test("filtra por bot y mensaje entrante y conserva solo los datos del contacto", () => {
  const message = {
    service: "whatsapp",
    title: "incoming_message",
    bot: { id: "smartpro" },
    contact: { id: "contact-1", name: "Cliente de prueba", last_message: "texto privado" },
    info: { message: { channel_data: { message: { type: "text", from: 56912345678, text: { body: "texto privado" } } } } },
  };

  assert.deepEqual(parseIncomingContacts([
    { ...message, title: "outgoing_message" },
    { ...message, bot: { id: "otro-bot" } },
    { ...message, service: "telegram" },
    message,
    message,
  ], "smartpro"), [{ id: "contact-1", name: "Cliente de prueba", phone: "56912345678" }]);
});


test("conserva la referencia de anuncio y la solicitud de servicio más reciente de un lote", () => {
  const event = (message: Record<string, unknown>) => ({
    service: "whatsapp",
    title: "incoming_message",
    bot: { id: "smartpro" },
    contact: { id: "contact-1", name: "Cliente de prueba" },
    info: { message: { channel_data: { message: { from: 56912345678, ...message } } } },
  });

  assert.deepEqual(parseIncomingContacts([
    event({ type: "text", referral: { source_type: "ad", source_id: "52885902938327", headline: "Administración RRSS" } }),
    event({ type: "interactive", timestamp: 1733841180, interactive: { button_reply: { title: "Página web" } } }),
    event({ type: "text", timestamp: 1733841060, text: { body: "Quiero redes sociales" } }),
    event({ type: "text", timestamp: 1733841240, text: { body: "No quiero un podcast" } }),
  ], "smartpro"), [{
    id: "contact-1", name: "Cliente de prueba", phone: "56912345678",
    ad: { id: "52885902938327", title: "Administración RRSS" },
    serviceInterests: ["WEB_DEVELOPMENT"], requestedAt: new Date(1733841180000),
  }]);

  const [sharedPost] = parseIncomingContacts([
    event({ type: "text", referral: { source_type: "post", source_id: "52885902938327" } }),
  ], "smartpro");
  assert.equal(sharedPost.ad, undefined);
});
