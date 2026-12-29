import { test } from "node:test";
import assert from "node:assert/strict";
import { scheduleDates, timing } from "./publications";
import { calendarMinuteInChile } from "../calendar-slots";

test("semana de lunes, miércoles y viernes con fin incluido y cambio de año", () => {
  assert.deepEqual(scheduleDates("2026-12-28","2027-01-01",[1,3,5]),["2026-12-28","2026-12-30","2027-01-01"]);
  assert.deepEqual(scheduleDates("2026-12-28","",[]),["2026-12-28"]);
  assert.deepEqual(scheduleDates("2026-12-28","2026-12-27",[1]),[]);
  assert.deepEqual(scheduleDates("2026-12-28","2030-12-27",[1]),[]);
  assert.deepEqual(scheduleDates("2026-12-28","2026-12-30",[]),[]);
});
test("Chile: el aviso anticipado y el atraso respetan el estado y la hora local", () => {
  const post = {date:"2026-12-28",time:"10:00",status:"CREATED"} as const;
  const now = calendarMinuteInChile(new Date("2026-12-28T12:30:00Z"));
  assert.equal(timing(post,now-60000),"");
  assert.equal(timing(post,now),"Por publicar");
  assert.equal(timing(post,now+31*60000),"Atrasada");
  assert.equal(timing({...post,status:"PUBLISHED"},now+31*60000),"");
});
