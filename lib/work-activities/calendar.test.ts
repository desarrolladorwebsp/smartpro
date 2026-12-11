import assert from "node:assert/strict";
import test from "node:test";

import {
  activityBlocksSchedule, activityCalendarRange, activityConflicts, activityDisplayRange, activityIntervals, calendarEventsWithConflicts, moveActivityCalendar, occupiedActivityMinutes,
  parseActivityTime, placeActivityBlocks, placeActivityTimeline, visibleActivityConflicts, type ActivityEvent,
} from "./calendar";
import { chileanPublicHoliday } from "./chilean-holidays";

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

test("conserva una actividad cancelada en la agenda sin ocupar horario ni generar cruces", () => {
  const cancelled = { ...recording, status: "cancelled" as const };
  const displayed = calendarEventsWithConflicts([cancelled, meeting], true);
  assert.deepEqual(displayed, [cancelled, meeting]);
  assert.deepEqual(activityConflicts([cancelled], meeting.start, meeting.end, meeting.assigneeIds), []);
  const intervals = activityIntervals(displayed, "2026-12-06").filter(({ event }) => activityBlocksSchedule(event));
  assert.equal(occupiedActivityMinutes(intervals), 20);
});

test("muestra los feriados nacionales del periodo y usa sus fechas de observancia", () => {
  const december = activityCalendarRange("2026-12-08", "Mes").days;
  assert.deepEqual(december.filter((day) => day.startsWith("2026-12-") && chileanPublicHoliday(day)),
    ["2026-12-08", "2026-12-25"]);
  assert.equal(chileanPublicHoliday("2026-11-01"), undefined);
  assert.equal(chileanPublicHoliday("2027-01-01"), "Año Nuevo");
  assert.equal(chileanPublicHoliday("2027-06-28"), "San Pedro y San Pablo");
  assert.equal(chileanPublicHoliday("2027-06-29"), undefined);
  assert.equal(chileanPublicHoliday("2027-09-17"), "Feriado adicional de Fiestas Patrias");
  assert.equal(chileanPublicHoliday("2027-10-11"), "Encuentro de Dos Mundos");
  assert.equal(chileanPublicHoliday("2027-10-12"), undefined);
  assert.equal(chileanPublicHoliday("2027-12-25"), "Navidad");
  assert.equal(chileanPublicHoliday("2028-01-01"), undefined);
});

test("la agenda solo avisa en las actividades que comparten ejecutivo a las 09:00", () => {
  const start = "2026-12-07T09:00";
  const events = [
    { ...recording, id: "podcast", start, end: "2026-12-07T10:00", assigneeIds: ["camila"] },
    { ...recording, id: "edicion", start, end: "2026-12-07T09:30", assigneeIds: ["diego"] },
    { ...recording, id: "entrega", start, end: "2026-12-07T10:30", assigneeIds: ["valentina"] },
    { ...recording, id: "siguiente", start: "2026-12-07T10:00", end: "2026-12-07T11:00", assigneeIds: ["camila"] },
  ];
  assert.deepEqual(calendarEventsWithConflicts(events, false), events);

  const withSharedExecutive = events.map((event) =>
    event.id === "edicion" ? { ...event, assigneeIds: ["diego", "camila"] } : event);
  const result = calendarEventsWithConflicts(withSharedExecutive, false);
  const conflict = { kind: "activity", start, end: "2026-12-07T09:30", assigneeIds: ["camila"] };
  assert.deepEqual(result.map(({ conflicts }) => conflicts), [[conflict], [conflict], undefined, undefined]);
});

test("un cruce más allá de la medianoche se mantiene aunque la reunión esté oculta", () => {
  const afterMidnight = {
    ...meeting, id: recording.id, start: "2026-12-07T00:00", end: "2026-12-07T00:30",
  };
  const overlap = { start: "2026-12-07T00:00", end: "2026-12-07T00:15", assigneeIds: ["b"] };
  const annotatedActivity = { ...recording, conflicts: [{ kind: "meeting", ...overlap }] };
  assert.deepEqual(calendarEventsWithConflicts([recording, afterMidnight], false), [annotatedActivity]);
  assert.deepEqual(calendarEventsWithConflicts([afterMidnight, recording], true), [
    { ...afterMidnight, conflicts: [{ kind: "activity", ...overlap }] }, annotatedActivity,
  ]);
});

test("una continuación de medianoche solo avisa en el tramo que tiene el cruce", () => {
  const [event] = calendarEventsWithConflicts([recording, meeting], false);
  assert.equal(visibleActivityConflicts(event, activityDisplayRange("2026-12-06")).length, 1);
  assert.deepEqual(visibleActivityConflicts(event, activityDisplayRange("2026-12-07")), []);
  assert.deepEqual(visibleActivityConflicts(event, activityDisplayRange("2026-12-06", 7 * 60, 20 * 60)), []);
  assert.equal(visibleActivityConflicts(event).length, 1);
});

test("separa bloques que se cruzan y cuenta los minutos ocupados una sola vez", () => {
  const sunday = activityIntervals([meeting, recording], "2026-12-06");
  assert.equal(occupiedActivityMinutes(sunday), 45);
  assert.deepEqual(placeActivityBlocks(sunday).map(({ column, columns }) => [column, columns]), [[0, 2], [1, 2]]);
  const monday = activityIntervals([meeting, recording], "2026-12-07");
  assert.equal(occupiedActivityMinutes(monday), 15);
  assert.deepEqual(placeActivityBlocks(monday).map(({ start, end, columns }) => [start, end, columns]), [[0, 15, 1]]);
});

test("usa una hora de altura para eventos cortos y separa los cruces solo visuales", () => {
  const day = "2026-12-07";
  const event = (base: ActivityEvent, id: string, start: string, end: string): ActivityEvent =>
    ({ ...base, id, start: day + "T" + start, end: day + "T" + end });
  const events = [
    event(meeting, "quince", "10:00", "10:15"),
    event(recording, "treinta", "10:30", "11:00"),
    event(meeting, "una hora", "11:30", "12:30"),
    event(recording, "dos horas", "13:00", "15:00"),
  ];
  const intervals = activityIntervals(events, day);
  const cards = placeActivityTimeline(intervals, 1);
  assert.deepEqual(cards.map(({ start, end, column, columns, blocks }) =>
    [end - start, blocks[0].end - start, column, columns, blocks.length]),
  [[60, 15, 0, 2, 1], [60, 30, 1, 2, 1], [60, 60, 0, 1, 1], [120, 120, 0, 1, 1]]);
  assert.equal(occupiedActivityMinutes(intervals), 225);
});

test("mantiene los cruces reales apilados y separa la próxima tarjeta sin cruce real", () => {
  const day = "2026-12-07";
  const events = [
    { ...meeting, start: day + "T10:00", end: day + "T10:30" },
    { ...recording, start: day + "T10:15", end: day + "T10:45" },
    { ...meeting, id: "next", start: day + "T10:45", end: day + "T11:00" },
  ];
  const intervals = activityIntervals(events, day);
  const [stack, next] = placeActivityTimeline(intervals, 1);
  assert.deepEqual(stack.blocks.map(({ event, start, visualEnd }) => [event.id, visualEnd - start]),
    [[meeting.id, 60], [recording.id, 60]]);
  assert.deepEqual(next.blocks.map(({ event }) => event.id), ["next"]);
  assert.notEqual(stack.column, next.column);
  assert.equal(placeActivityTimeline(intervals, 2).length, 3);
});

test("recorta la cuadrícula a 07:00–20:00 y conserva las actividades para la vista de 24 horas", () => {
  const day = "2026-12-06";
  const early = { ...recording, id: "early", start: day + "T06:30", end: day + "T07:30" };
  const late = { ...meeting, id: "late", start: day + "T19:45", end: day + "T21:00" };
  const atClose = { ...recording, id: "at-close", start: day + "T20:00", end: day + "T21:00" };
  const events = [recording, early, late, atClose];
  const daytime = activityIntervals(events, day, 7 * 60, 20 * 60);
  assert.deepEqual(daytime.map(({ event, start, end }) => [event.id, start, end]), [
    ["early", 420, 450],
    ["late", 1185, 1200],
  ]);
  assert.equal(occupiedActivityMinutes(daytime), 45);
  assert.equal(activityIntervals(events, day).length, 4);
});
