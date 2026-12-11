import assert from "node:assert/strict";
import test from "node:test";

import { calendarMinuteInChile } from "../calendar-slots";
import { nextClientZoomMeetings, type ClientZoomMeeting } from "./zoom-meetings";

const zoom = (clientKey: string, time: string, changes: Partial<ClientZoomMeeting> = {}): ClientZoomMeeting =>
  ({ clientKey, date: "2026-12-10", time, duration: 30, status: "confirmed", ...changes });

test("selecciona la primera reunión vigente y omite las realizadas, canceladas o vencidas", () => {
  const now = calendarMinuteInChile(new Date("2026-12-10T16:30:37Z"));
  const meetings = [
    zoom("business:a", "15:00"),
    zoom("business:a", "13:00"),
    zoom("business:a", "13:35", { status: "pending" }),
    zoom("business:a", "13:31", { status: "cancelled" }),
    zoom("business:a", "13:32", { status: "completed" }),
    zoom("person:b", "12:59"),
    zoom("person:c", "13:15"),
  ];

  const next = nextClientZoomMeetings(meetings, now);
  assert.equal(next.get("business:a")?.time, "13:35");
  assert.equal(next.has("person:b"), false);
  assert.equal(next.get("person:c")?.time, "13:15");
});

test("avanza a la siguiente reunión en el minuto de término, incluso al cruzar medianoche", () => {
  const first = zoom("business:a", "23:45");
  const second = zoom("business:a", "09:00", { date: "2026-12-11" });
  const beforeEnd = calendarMinuteInChile(new Date("2026-12-11T03:14:59Z"));
  const afterEnd = calendarMinuteInChile(new Date("2026-12-11T03:15:00Z"));

  assert.equal(nextClientZoomMeetings([second, first], beforeEnd).get("business:a"), first);
  assert.equal(nextClientZoomMeetings([second, first], afterEnd).get("business:a"), second);
  assert.equal(nextClientZoomMeetings([first], afterEnd).size, 0);
});
