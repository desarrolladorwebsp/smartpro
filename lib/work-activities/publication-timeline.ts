import type { Publication } from "../tracking/publications";
import { placeActivityBlocks, type placeActivityTimeline } from "./calendar";

export type PublicationSlot = { start: number; rows: Publication[] };

export function publicationSlots(rows: Publication[], owner?: string) {
  const slots = new Map<number, PublicationSlot>();
  for (const row of rows) {
    if (owner && owner !== row.ownerId) continue;
    const [hour, minute] = row.time.split(":").map(Number);
    const start = hour * 60 + minute;
    const slot: PublicationSlot = slots.get(start) ?? { start, rows: [] };
    slot.rows.push(row);
    slots.set(start, slot);
  }
  return [...slots.values()].sort((a,b) => a.start - b.start);
}

// Only the visual layout is shared. A post has no duration in the schedule.
export function placePublicationMarkers(groups: ReturnType<typeof placeActivityTimeline>, slots: PublicationSlot[], hourHeight: number) {
  if (!slots.length) return { groups, markers: [] };
  // The narrow layout needs two lines (32px), plus a 2px gap.
  const markerMinutes = 34 * 60 / hourHeight;
  const cards = [
    ...groups,
    ...slots.map(slot => ({ start: slot.start, end: slot.start + markerMinutes, slot })),
  ].sort((a, b) => a.start - b.start);
  const layout = placeActivityBlocks(cards);
  return {
    groups: layout.flatMap(card => "blocks" in card ? [card] : []),
    markers: layout.flatMap(card => "slot" in card ? [card] : []),
  };
}
