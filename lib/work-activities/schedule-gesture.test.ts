import assert from "node:assert/strict";
import test from "node:test";

import { activityScheduleRange } from "./schedule-gesture";

const day = "2026-12-08";
const event = { start: day + "T10:00", end: day + "T11:00" };

test("estira el borde inferior y conserva el inicio", () => {
  assert.deepEqual(activityScheduleRange({ event, action: "resize", sourceDay: day, targetDay: "2026-12-09", verticalMinutes: 118 }), {
    start: day + "T10:00", end: day + "T13:00",
  });
});

test("mueve a otro día y horario conservando la duración", () => {
  const next = "2026-12-09";
  assert.deepEqual(activityScheduleRange({ event, action: "move", sourceDay: day, targetDay: next, verticalMinutes: 82 }), {
    start: next + "T11:15", end: next + "T12:15",
  });
});

test("el intervalo conserva su duración al cruzar medianoche", () => {
  const overnight = { start: day + "T23:30", end: "2026-12-09T01:00" };
  assert.deepEqual(activityScheduleRange({
    event: overnight, action: "move", sourceDay: "2026-12-09", targetDay: "2026-12-10", verticalMinutes: 15,
  }), { start: "2026-12-09T23:45", end: "2026-12-10T01:15" });
});

test("ajusta a los cuartos de hora y conserva la hora en un traslado solo horizontal", () => {
  const offGrid = { start: day + "T10:10", end: day + "T11:03" };
  const next = "2026-12-09";
  assert.deepEqual(activityScheduleRange({
    event: offGrid, action: "move", sourceDay: day, targetDay: next, verticalMinutes: 5,
  }), { start: next + "T10:10", end: next + "T11:03" });
  assert.deepEqual(activityScheduleRange({
    event: offGrid, action: "move", sourceDay: day, targetDay: next, verticalMinutes: 57,
  }), { start: next + "T11:00", end: next + "T11:53" });
  assert.deepEqual(activityScheduleRange({
    event: offGrid, action: "resize", sourceDay: day, targetDay: day, verticalMinutes: 58,
  }), { start: day + "T10:10", end: day + "T12:00" });
});

test("descarta movimientos mínimos y evita un término anterior al inicio", () => {
  assert.equal(activityScheduleRange({ event, action: "move", sourceDay: day, targetDay: day, verticalMinutes: 5 }), null);
  assert.deepEqual(activityScheduleRange({ event, action: "resize", sourceDay: day, targetDay: day, verticalMinutes: -80 }), {
    start: day + "T10:00", end: day + "T10:15",
  });
});

test("el arrastre a medianoche queda en el día de destino y conserva la duración", () => {
  const next = "2026-12-09";
  assert.deepEqual(activityScheduleRange({
    event: { start: day + "T00:15", end: day + "T00:45" }, action: "move", sourceDay: day, targetDay: next,
    verticalMinutes: -30, visibleMinutes: { start: 0, end: 1440 },
  }), { start: next + "T00:00", end: next + "T00:30" });
});

test("el último tramo visible limita el arrastre y el ajuste de duración", () => {
  const next = "2026-12-09";
  const visibleMinutes = { start: 420, end: 1200 };
  assert.deepEqual(activityScheduleRange({
    event: { start: day + "T19:40", end: day + "T19:55" }, action: "move", sourceDay: day, targetDay: next, verticalMinutes: 24, visibleMinutes,
  }), { start: next + "T19:45", end: next + "T20:00" });
  assert.deepEqual(activityScheduleRange({
    event: { start: day + "T19:40", end: day + "T19:55" }, action: "resize", sourceDay: day, targetDay: day, verticalMinutes: 20, visibleMinutes,
  }), { start: day + "T19:40", end: day + "T20:00" });
});

test("una continuación sigue visible mientras se mueve o se acorta en el día donde se muestra", () => {
  const next = "2026-12-09";
  const destination = "2026-12-10";
  const overnight = { start: day + "T23:30", end: next + "T00:20" };
  const visibleMinutes = { start: 0, end: 1440 };
  assert.deepEqual(activityScheduleRange({
    event: overnight, action: "move", sourceDay: next, targetDay: destination, verticalMinutes: 0, visibleMinutes,
  }), { start: next + "T23:30", end: destination + "T00:20" });
  assert.deepEqual(activityScheduleRange({
    event: overnight, action: "move", sourceDay: next, targetDay: destination, verticalMinutes: -20, visibleMinutes,
  }), { start: next + "T23:25", end: destination + "T00:15" });
  assert.deepEqual(activityScheduleRange({
    event: overnight, action: "resize", sourceDay: next, targetDay: next, verticalMinutes: -20, visibleMinutes,
  }), { start: day + "T23:30", end: next + "T00:15" });
});
