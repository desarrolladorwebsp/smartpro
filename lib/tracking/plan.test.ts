import assert from "node:assert/strict";
import test from "node:test";
import { duration, asMinutes, monthDue, chileDate, isOpen } from "./plan";
import { projectForSale } from "./sale";

test("La recurrencia conserva el día inicial aunque febrero sea más corto", () => {
  assert.equal(monthDue("2027-01-31", 1), "2027-02-28");
  assert.equal(monthDue("2027-01-31", 2), "2027-03-31");
  assert.equal(monthDue("2027-12-31", 2), "2028-02-29");
});
test("Los totales usan horas decimales y la entrega usa la fecha de Santiago", () => {
  assert.equal(duration(asMinutes("38,5")), "38,5 h");
  assert.equal(duration(asMinutes("0.25")), "0,25 h");
  assert.equal(chileDate(new Date("2026-12-23T01:00:00Z")), "2026-12-22");
  assert.equal(isOpen("DONE"), false);
  assert.equal(isOpen("CANCELLED"), false);
  assert.equal(isOpen("REVIEW"), true);
});
test("La venta crea un proyecto asociado al cliente comercial", () => {
  assert.equal(projectForSale("100", "c", "b").create.clientKey, "business:b");
  assert.equal(projectForSale("100", "c").create.clientKey, "person:c");
});
