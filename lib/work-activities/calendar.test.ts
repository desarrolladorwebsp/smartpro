import assert from "node:assert/strict";
import test from "node:test";

import {
  activityCalendarRange, activityConflicts, activityIntervals, moveActivityCalendar, occupiedActivityMinutes,
  parseActivityTime, placeActivityBlocks, type ActivityEvent,
} from "./calendar";

const recording: ActivityEvent = {
  id: "recording", kind: "activity", title: "Grabación", start: "2026-12-06T23:15", end: "2026-12-07T00:15", assigneeIds: ["a", "b"],
};
const meeting: ActivityEvent = {
  id: "meeting", kind: "meeting", title: "Reunión", start: "2026-12-06T23:35", end: "2026-12-06T23:55", assigneeIds: ["b", "c"],
};

test("navega por día, semana de lunes a domingo y mes sin alterar las horas locales", () => {
  assert.deepEqual(activityCalendarRange("2026-12-06", "Semana").days,
    ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"]);
  const february = activityCalendarRange("2028-02-29", "Mes");
  assert.equal(february.from, "2028-01-31");
  assert.equal(february.to, "2028-03-06");
  assert.ok(february.days.includes("2028-02-29"));
  assert.equal(moveActivityCalendar("2026-12-31", "Mes", 1), "2027-01-01");
  assert.equal(moveActivityCalendar("2026-12-31", "Día", 1), "2027-01-01");
  assert.equal(parseActivityTime("2026-12-06T00:00")?.toISOString(), "2026-12-06T00:00:00.000Z");
  assert.equal(parseActivityTime("2026-02-29T09:00"), null);
  assert.equal(parseActivityTime("2026-12-06T24:00"), null);
});

test("detecta cruces solo entre los ejecutivos compartidos y excluye la propia actividad", () => {
  const events = [recording, meeting];
  assert.deepEqual(activityConflicts(events, "2026-12-06T23:20", "2026-12-07T00:30", ["a", "b"], "recording"), [
    { event: meeting, assigneeIds: ["b"] },
  ]);
  assert.deepEqual(activityConflicts(events, "2026-12-07T00:15", "2026-12-07T01:00", ["a", "b", "c"]), []);
  assert.deepEqual(activityConflicts(events, "2026-12-06T23:20", "2026-12-07T00:30", ["d"]), []);
});

test("separa bloques que se cruzan y cuenta los minutos ocupados una sola vez", () => {
  const sunday = activityIntervals([meeting, recording], "2026-12-06");
  assert.equal(occupiedActivityMinutes(sunday), 45);
  assert.deepEqual(placeActivityBlocks(sunday).map(({ column, columns }) => [column, columns]), [[0, 2], [1, 2]]);
  const monday = activityIntervals([meeting, recording], "2026-12-07");
  assert.equal(occupiedActivityMinutes(monday), 15);
  assert.deepEqual(placeActivityBlocks(monday).map(({ start, end, columns }) => [start, end, columns]), [[0, 15, 1]]);
});
