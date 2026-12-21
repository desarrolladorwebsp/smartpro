import assert from "node:assert/strict";
import test from "node:test";
import { chileStart, summarizeLeads } from "./metrics";

const period = { year: 2026, month: 1 };
const now = new Date("2026-01-21T18:00:00Z");
function lead(iso: string, quoted = 0, converted = 0, pending = 1) {
  return { capturedAt: new Date(iso), pending, quoted, converted };
}

test("mes chileno, cambio de año y comparación hasta el mismo día", () => {
  const report = summarizeLeads(period, [
    lead("2025-12-10T12:00Z"), lead("2026-01-01T02:59Z"),
    lead("2026-01-01T03:00Z"), lead("2026-01-02T04:00Z", 1, 1),
    lead("2026-01-03T04:00Z", 1), lead("2026-01-04T04:00Z", 0, 0, 0),
    lead("2026-01-22T04:00Z"),
  ], now);
  assert.deepEqual(report.months.map(m => m.count), [0,0,0,0,2,4]);
  assert.deepEqual([report.pending, report.quoted, report.converted, report.conversion], [1,2,1,0.25]);
  assert.equal(report.growth, 3);
  assert.equal(report.days, 21);
  assert.equal(chileStart("2026-01-01").toISOString(), "2026-01-01T03:00:00.000Z");
  assert.equal(chileStart("2026-07-01").toISOString(), "2026-07-01T04:00:00.000Z");
});

test("mes vacío sin porcentajes artificiales y comparación de meses cerrados", () => {
  const empty = summarizeLeads(period, [], now);
  assert.equal(empty.conversion, null);
  assert.equal(empty.growth, null);
  const closed = summarizeLeads(period, [lead("2025-12-31T12:00Z")], new Date("2026-02-01T08:00Z"));
  assert.equal(closed.growth, -1);
  assert.equal(closed.days, null);
});
