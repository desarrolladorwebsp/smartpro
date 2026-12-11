import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type RefObject } from "react";

import { canAdjustActivitySchedule, type ActivityEvent } from "@/lib/work-activities/calendar";
import { activityScheduleRange, type ActivityScheduleAction, type ActivityScheduleProposal } from "@/lib/work-activities/schedule-gesture";

export type { ActivityScheduleProposal } from "@/lib/work-activities/schedule-gesture";

const columnSelector = "[data-activity-schedule-column][data-activity-schedule-day]";
const dragThreshold = 5;
const edgeDistance = 36;
const maxScrollPerFrame = 14;

function scrollStep(position: number, start: number, end: number) {
  if (position < start || position > end) return 0;
  if (position - start < edgeDistance) return -Math.ceil((1 - (position - start) / edgeDistance) * maxScrollPerFrame);
  if (end - position < edgeDistance) return Math.ceil((1 - (end - position) / edgeDistance) * maxScrollPerFrame);
  return 0;
}

type Cursor = { x: number; y: number };

type GestureOptions = {
  scroller: RefObject<HTMLDivElement | null>;
  view: "Día" | "Semana";
  startHour: number;
  endHour: number;
  hourHeight: number;
  onPropose: (proposal: ActivityScheduleProposal) => void;
};

export function useActivityScheduleGesture({
  scroller, view, startHour, endHour, hourHeight, onPropose,
}: GestureOptions) {
  const [preview, setPreview] = useState<ActivityScheduleProposal | null>(null);
  const pending = useRef<(() => void) | null>(null);
  const blockedClick = useRef(0);

  useEffect(() => () => pending.current?.(), []);

  function begin(pointer: ReactPointerEvent<HTMLElement>, event: ActivityEvent, columnKey: string, action: ActivityScheduleAction) {
    if (!pointer.isPrimary || pointer.button !== 0 || pointer.pointerType === "touch" ||
      !canAdjustActivitySchedule(event) || pending.current) return;

    const calendar = scroller.current;
    if (!calendar) return;
    const viewport = calendar;

    const columns = [...viewport.querySelectorAll<HTMLElement>(columnSelector)];
    const initialColumn = columns.find((column) => column.dataset.activityScheduleColumn === columnKey);
    const initialDay = initialColumn?.dataset.activityScheduleDay;
    const firstColumn = columns[0];
    if (!initialColumn || !initialDay || !firstColumn) return;
    const sourceColumn = initialColumn;
    const sourceDay = initialDay;

    const trigger = pointer.currentTarget;
    const pointerId = pointer.pointerId;
    const origin: Cursor = { x: pointer.clientX, y: pointer.clientY };
    let cursor = origin;
    const anchorY = origin.y - sourceColumn.getBoundingClientRect().top;
    const scheduleHeight = (endHour - startHour) * hourHeight;
    const canChangeDay = view === "Semana" && action === "move";
    let active = false;
    let canceled = false;
    let frame = 0;
    let shown: ActivityScheduleProposal | null = null;
    blockedClick.current = 0;

    function geometry() {
      const bounds = viewport.getBoundingClientRect();
      const first = firstColumn.getBoundingClientRect();
      return {
        left: Math.max(0, first.left + viewport.scrollLeft),
        right: Math.min(window.innerWidth, bounds.left + viewport.clientLeft + viewport.clientWidth),
        top: Math.max(0, first.top + viewport.scrollTop),
        bottom: Math.min(window.innerHeight, bounds.top + viewport.clientTop + viewport.clientHeight),
      };
    }

    function calculate(): ActivityScheduleProposal | null {
      const { left, right, top, bottom } = geometry();
      if (cursor.x < left || cursor.x >= right || cursor.y < top || cursor.y >= bottom) return null;
      const destination = canChangeDay ? columns.find((column) => {
        const bounds = column.getBoundingClientRect();
        return cursor.x >= bounds.left && cursor.x < bounds.right;
      }) : sourceColumn;
      if (!destination) return null;

      const rowY = cursor.y - destination.getBoundingClientRect().top;
      if (rowY < 0 || rowY > scheduleHeight) return null;
      const day = destination.dataset.activityScheduleDay;
      const targetKey = destination.dataset.activityScheduleColumn;
      if (!day || !targetKey) return null;

      const range = activityScheduleRange({
        event, action, sourceDay, targetDay: day, verticalMinutes: (rowY - anchorY) * 60 / hourHeight,
        visibleMinutes: { start: startHour * 60, end: endHour * 60 },
      });
      return range ? { event, action, columnKey: targetKey, ...range } : null;
    }

    function showProposal() {
      const candidate = calculate();
      if (candidate?.start === shown?.start && candidate?.end === shown?.end && candidate?.columnKey === shown?.columnKey) return;
      shown = candidate;
      setPreview(candidate);
    }

    function scrollNearEdge() {
      frame = 0;
      const { left, right, top, bottom } = geometry();
      if (cursor.x < left || cursor.x >= right || cursor.y < top || cursor.y >= bottom) return;
      const x = canChangeDay ? scrollStep(cursor.x, left, right) : 0;
      const y = scrollStep(cursor.y, top, bottom);
      const scrollLeft = viewport.scrollLeft;
      const scrollTop = viewport.scrollTop;
      if (x) viewport.scrollLeft += x;
      if (y) viewport.scrollTop += y;
      if (scrollLeft !== viewport.scrollLeft || scrollTop !== viewport.scrollTop) {
        showProposal();
        frame = requestAnimationFrame(scrollNearEdge);
      }
    }

    function move(moveEvent: PointerEvent) {
      if (moveEvent.pointerId !== pointerId || canceled) return;
      cursor = { x: moveEvent.clientX, y: moveEvent.clientY };
      if (Math.hypot(cursor.x - origin.x, cursor.y - origin.y) >= dragThreshold) active = true;
      if (!active) return;
      if (moveEvent.cancelable) moveEvent.preventDefault();
      showProposal();
      if (!frame) frame = requestAnimationFrame(scrollNearEdge);
    }

    function refreshOnScroll() {
      if (active && !canceled) showProposal();
    }

    function dispose() {
      pending.current = null;
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", interrupted);
      window.removeEventListener("blur", cancel);
      window.removeEventListener("keydown", handleEscape);
      trigger.removeEventListener("lostpointercapture", interrupted);
      viewport.removeEventListener("scroll", refreshOnScroll);
      if (trigger.hasPointerCapture(pointerId)) trigger.releasePointerCapture(pointerId);
    }

    function cancel() {
      if (active || canceled) blockedClick.current = performance.now() + 400;
      dispose();
      setPreview(null);
    }

    function interrupted(interruption: PointerEvent) {
      if (interruption.pointerId === pointerId) cancel();
    }

    function handleEscape(key: KeyboardEvent) {
      if (key.key !== "Escape") return;
      key.preventDefault();
      canceled = true;
      cancelAnimationFrame(frame);
      setPreview(null);
    }

    function up(upEvent: PointerEvent) {
      if (upEvent.pointerId !== pointerId) return;
      cursor = { x: upEvent.clientX, y: upEvent.clientY };
      if (Math.hypot(cursor.x - origin.x, cursor.y - origin.y) >= dragThreshold) active = true;
      const proposal = active && !canceled ? calculate() : null;
      cancel();
      if (proposal) onPropose(proposal);
    }

    pending.current = dispose;
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", interrupted);
    window.addEventListener("blur", cancel);
    window.addEventListener("keydown", handleEscape);
    trigger.addEventListener("lostpointercapture", interrupted);
    viewport.addEventListener("scroll", refreshOnScroll, { passive: true });
    try {
      trigger.setPointerCapture(pointerId);
    } catch {
      dispose();
    }
  }

  function consumeClick(click?: ReactMouseEvent) {
    if (click?.detail === 0 || blockedClick.current < performance.now()) return false;
    blockedClick.current = 0;
    return true;
  }

  return { begin, consumeClick, preview };
}
