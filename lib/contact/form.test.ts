import assert from "node:assert/strict";
import test from "node:test";
import { parseContactForm } from "./form";

const input = {
  name: "  Ana  Prueba ",
  phone: "+56 9 1234 5678",
  email: " ANA@example.test ",
  message: "Quiero cotizar una página web.",
};

test("normaliza el contacto, acepta empresa opcional y descarta campos internos", () => {
  assert.deepEqual(parseContactForm({ ...input, status: "ACTIVO", businessId: "externo" }), {
    ...input, name: "Ana Prueba", email: "ana@example.test", company: "",
  });
});

test("rechaza datos incompletos, inválidos o que exceden los límites del formulario", () => {
  for (const field of [{ name: "" }, { phone: "123" }, { email: "a@@b.c" }, { message: "corto" },
    { company: [] }, { company: "a".repeat(192) }, { message: "a".repeat(501) }]) {
    assert.equal(parseContactForm({ ...input, ...field }), null);
  }
  assert.equal(parseContactForm(null), null);
});
