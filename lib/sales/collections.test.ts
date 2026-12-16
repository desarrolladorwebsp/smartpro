import assert from "node:assert/strict";
import test from "node:test";

import { calendarDuesByDate, type CalendarCollectionDue, allocateCollectionDues, buildCollectionPreview, buildManualCollectionSchedule, collectionInstallmentAmounts } from "./collections";

test("mantiene el día de pago acordado al pasar por un mes corto", () => {
  const plan = buildCollectionPreview("2028-01-31", [100, 120, 150, 180], 0, "2028-01-31");
  assert.deepEqual(plan.map(({ dueOn }) => dueOn), ["2028-01-31", "2028-02-29", "2028-03-31", "2028-04-30"]);
  assert.deepEqual(plan.map(({ status }) => status), ["DUE", "UPCOMING", "UPCOMING", "UPCOMING"]);
  assert.throws(() => buildCollectionPreview("2026-02-30", [100], 0), /fecha válida/);
  assert.throws(() => buildCollectionPreview("9999-12-10", [100, 100], 0), /último vencimiento/);
});

test("combina cuotas fijas y variables de la cotización con el pago único", () => {
  const proposal = { payments: [
    { mode: "ONE_TIME", amounts: [50] },
    { mode: "INSTALLMENTS", amounts: [100, 100, 100] },
    { mode: "INSTALLMENTS", amounts: [40, 60] },
  ] };
  assert.deepEqual(collectionInstallmentAmounts(proposal, 450), [190, 160, 100]);
  assert.deepEqual(collectionInstallmentAmounts(proposal, 449), []);
  assert.deepEqual(collectionInstallmentAmounts({ payments: [...proposal.payments, { mode: "RENEWABLE", amounts: [100] }] }, 550), []);
  assert.deepEqual(collectionInstallmentAmounts({ payments: [{ mode: "INSTALLMENTS", amounts: ["10", null] }] }, 10), []);
});

test("recalcula saldos tras guardar o corregir abonos y el más antiguo se cubre primero", () => {
  const schedule = [
    { id: "feb", sequence: 2, dueOn: "2027-02-01", amount: 150_000 },
    { id: "jan", sequence: 1, dueOn: "2027-01-01", amount: 100_000 },
  ];
  const now = "2027-02-01";
  const partial = allocateCollectionDues(schedule, 140_000, now);
  assert.deepEqual(partial.map(({ id, status, remaining }) => [id, status, remaining]), [
    ["jan", "PAID", 0], ["feb", "DUE", 110_000],
  ]);
  const corrected = allocateCollectionDues(schedule, 40_000, now);
  assert.deepEqual(corrected.map(({ status, remaining }) => [status, remaining]), [["OVERDUE", 60_000], ["DUE", 150_000]]);
  assert.equal(allocateCollectionDues(schedule, 250_000, now).every(({ status }) => status === "PAID"), true);
});

test("las cuotas manuales conservan las fechas y aplican los abonos previos una sola vez", () => {
  const input = [
    { dueOn: "2027-01-05", amount: "48.744" },
    { dueOn: "2026-12-05", amount: 50_000 },
  ];
  const dues = buildManualCollectionSchedule(input, 98_744, 50_000);
  assert.deepEqual(allocateCollectionDues(dues, 50_000, "2026-11-30").map(({ sequence, dueOn, remaining }) => [sequence, dueOn, remaining]), [
    [0, "2026-12-05", 0],
    [1, "2026-12-05", 50_000],
    [2, "2027-01-05", 48_744],
  ]);
  assert.deepEqual(allocateCollectionDues(dues, 75_000, "2026-12-05").map(({ remaining }) => remaining), [0, 25_000, 48_744]);
  assert.deepEqual(allocateCollectionDues(dues, 40_000, "2026-12-05").map(({ remaining }) => remaining), [10_000, 50_000, 48_744]);
  assert.throws(() => buildManualCollectionSchedule(input, 98_745, 50_000), /sumar exactamente/);
  assert.throws(() => buildManualCollectionSchedule([{ dueOn: "2026-02-30", amount: 98_744 }], 98_744, 50_000), /fecha válida/);
  assert.throws(() => buildManualCollectionSchedule([{ dueOn: "2026-12-05", amount: 98_743.9 }], 98_744, 50_000), /monto positivo/);
});

test("agrupa saldos por vencimiento, conserva abonos y respeta los filtros del calendario", () => {
  const due: CalendarCollectionDue = {
    id: "a", sequence: 1, dueOn: "2026-12-16", amount: 100, remaining: 40, status: "DUE",
    clientKey: "person:1", clientName: "Prueba", saleId: "venta", saleNumber: "QA",
    executiveId: "uno", executiveName: "Ana", agencyId: "smartpro",
  };
  const dates = calendarDuesByDate([
    due, { ...due, id: "b", remaining: 30 },
    { ...due, id: "c", dueOn: "2026-12-10", status: "OVERDUE" },
    { ...due, id: "d", dueOn: "2026-12-20", status: "UPCOMING" },
    { ...due, id: "paid", remaining: 0, status: "PAID" },
    { ...due, executiveId: "otro" }, { ...due, agencyId: "otra" }, { ...due, clientKey: "person:2" },
  ], "person:1", ["uno"], ["smartpro"]);
  assert.equal(dates.size, 3);
  assert.deepEqual(dates.get(due.dueOn)?.map(item => item.remaining), [40, 30]);
  assert.equal(dates.get("2026-12-10")?.[0].id, "c");
  assert.equal(dates.get("2026-12-20")?.[0].id, "d");
});
