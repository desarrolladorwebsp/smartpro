import assert from "node:assert/strict";
import test from "node:test";
import type { Publication } from "../tracking/publications";
import { activityIntervals, calendarEventsWithConflicts, occupiedActivityMinutes, placeActivityTimeline, type ActivityEvent } from "./calendar";
import { placePublicationMarkers, publicationSlots } from "./publication-timeline";

const date = "2026-12-29";
function post(time: string, network = "Instagram", ownerId = "a"): Publication {
  return { id: network + time, clientKey: "demo", projectId: "project", campaign: "Demo", ownerId, ownerName: "Demo",
    date, time, network, title: "Prueba", format: "Reel", status: "PENDING", version: 0, taskId: null, taskTitle: null,
    materialUrl: null, publicUrl: null };
}

test("las redes coincidentes se agrupan solo por minuto y respetan al ejecutivo en Día", () => {
  const rows = [post("20:00"), post("10:00"), post("10:00", "TikTok", "b"), post("10:15")];
  const slots = publicationSlots(rows);
  assert.deepEqual(slots.map(s => [s.start, s.rows.length]), [[600,2], [615,1], [1200,1]]);
  assert.deepEqual(publicationSlots(rows, "b").map(s => s.start), [600]);
  const { markers } = placePublicationMarkers([], slots, 68);
  assert.deepEqual(markers.map(m => [m.start,m.column,m.columns]), [[600,0,2],[615,1,2],[1200,0,1]]);
});

for (const kind of ["meeting", "activity"] as const) {
  test(`una publicación simultánea a ${kind} tiene su propio espacio y no ocupa minutos`, () => {
    const event: ActivityEvent = { id:"e", title:"Demo", kind, start:date+"T10:00", end:date+"T11:00", assigneeIds:["a"] };
    const intervals = activityIntervals(calendarEventsWithConflicts([event],true), date);
    const layout = placePublicationMarkers(placeActivityTimeline(intervals,1),
      publicationSlots([post("10:00"),post("10:30"),post("11:00")]),80);
    assert.deepEqual(layout.groups.map(g => [g.column,g.columns,g.blocks.length]), [[0,2,1]]);
    assert.deepEqual(layout.markers.map(m => [m.start,m.column,m.columns]), [[600,1,2],[630,1,2],[660,0,1]]);
    assert.equal(layout.groups[0].blocks[0].event.conflicts?.length ?? 0,0);
    assert.equal(occupiedActivityMinutes(intervals),60);
  });
}
