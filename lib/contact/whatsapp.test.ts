import assert from "node:assert/strict";
import test from "node:test";
import { getContactWhatsAppUrl } from "./whatsapp";

test("abre el chat sin mensaje para móviles chilenos e internacionales", () => {
  for (const phone of ["+56 9 1234 5678", "9 1234-5678", "56912345678"]) {
    assert.equal(getContactWhatsAppUrl(phone), "https://wa.me/56912345678");
  }
  assert.equal(getContactWhatsAppUrl("+1 (202) 555-0123"), "https://wa.me/12025550123");
});

test("omite teléfonos ausentes o inválidos", () => {
  for (const phone of [null, undefined, "", "123", "9 1234 5678 anexo 2"]) {
    assert.equal(getContactWhatsAppUrl(phone), undefined);
  }
});
