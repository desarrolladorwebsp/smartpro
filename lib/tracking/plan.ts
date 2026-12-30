import type { TrackingState } from "@prisma/client";
import type { TrackingData } from "../clients/tracking";

// Reserved workspace key, outside the person: and business: client namespaces.
export const INTERNAL_SCOPE = "internal:team";
export const INTERNAL_PROJECT = "internal-tasks";
export const states = {
  PENDING: "Pendiente", ACTIVE: "En curso", REVIEW: "En revisión",
  WAITING: "Esperando al cliente", DONE: "Completada", CANCELLED: "Cancelada",
} satisfies Record<TrackingState, string>;
export type State = keyof typeof states;
export type Person = { id: string; name: string };
export type DraftTask = {
  title: string; areaId: string; due: string; dueTime?: string; hours: string; owners: string[];
};
export type Task = {
  id: string; projectId: string; title: string; areaId: string; due: string; dueTime?: string | null;
  status: State; owners: Person[]; version: number; deliveryUrl: string;
  estimatedMinutes: number; loggedMinutes: number; delivered: string;
  entryCount: number;
};
export type TaskEntry = { id: string; date: string; minutes: number; description: string; actorId?: string; author: string };
export type PlanData = TrackingData & { clientKey: string; tasks: Task[]; trash: (Task & { deletedAt: string })[]; people: Person[]; today: string };
export type Mutation =
  | { kind: "project"; name: string }
  | { kind: "create"; originId?: string; projectId: string; rows: DraftTask[]; months: number }
  | { kind: "trash" | "restore"; id: string; version: number }
  | { kind: "edit"; id: string; version: number; projectId: string; row: DraftTask }
  | { kind: "log"; id: string; version: number; date: string; hours: string; description: string }
  | { kind: "note"; id: string; version: number; description: string }
  | { kind: "state"; id: string; version: number; status: State; deliveryUrl: string };
export type SavePlan = (input: Mutation) => Promise<{ error?: string; projectId?: string }>;

const hours = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 2 });
export function duration(minutes: number) {
  return hours.format(minutes / 60) + " h";
}
export function asMinutes(value: string) {
  return Math.round(Number(value.replace(",", ".")) * 60);
}
export function isOpen(state: State) {
  return state !== "DONE" && state !== "CANCELLED";
}
export function chileDate(date: Date) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Santiago" }).format(date);
}
export function monthDue(first: string, offset: number) {
  const [year, month, day] = first.split("-").map(Number);
  const end = new Date(Date.UTC(year, month + offset, 0));
  end.setUTCDate(Math.min(day, end.getUTCDate()));
  return end.toISOString().slice(0, 10);
}
