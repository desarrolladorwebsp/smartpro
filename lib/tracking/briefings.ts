import { activityStatusLabels, type ActivityStatus } from "../work-activities/calendar";
import type { DraftTask, Person } from "./plan";

export const modalities = ["Zoom", "Google Meet", "Presencial", "Llamada", "WhatsApp"] as const;
export const meetingStates = {
  scheduled: "Programada", ...activityStatusLabels, held: "Realizada", rescheduled: "Reprogramada",
};
export type MeetingState = keyof typeof meetingStates;
export function asCalendarStatus(status: MeetingState): ActivityStatus {
  if (status === "scheduled" || status === "rescheduled") return "pending";
  return status === "held" ? "completed" : status;
}
export const noteFields = {
  objective: "Objetivo", summary: "Resumen", agreements: "Acuerdos",
  requirements: "Requerimientos", pending: "Materiales pendientes",
};
export type Commitment = { id: string; action: string; owner: string; due: string; done: boolean; taskId: string };
export type Minutes = Record<keyof typeof noteFields, string> & {
  contacts: string[]; guests: string; recording: string; commitments: Commitment[];
};
export type ZoomChoice = {
  id: string; title: string; date: string; time: string; duration: number; status: ActivityStatus; modality?: "Zoom" | "Google Meet";
  contactId: string | null; participants: string[]; notes: string; version: string;
};
export type Brief = {
  id: string; revision: number; projectId: string; areaId: string; meetingId: string;
  title: string; date: string; time: string; duration: number; modality: typeof modalities[number];
  status: MeetingState; staffIds: string[]; minutes: Minutes; taskIds: string[]; materialIds: string[];
  files: Person[]; editable: boolean; zoomVersion: string; author: string;
};
export type BriefLibrary = {
  briefs: Brief[]; zoom: ZoomChoice[]; contacts: Person[]; staff: Person[];
  materials: (Person & { projectId: string; url: string })[];
};
export type MeetingTask = DraftTask & { projectId: string; commitmentId: string };
export const briefEndpoint = (key: string) => "/api/clients/" + encodeURIComponent(key) + "/briefings";
export function briefHref(key: string, id: string) {
  const [kind, account] = key.split(":");
  return "/dashboard/clientes/" + (kind === "business" ? "ficha/" : "") + encodeURIComponent(account)
    + "?pestana=briefings&briefing=" + encodeURIComponent(id);
}
export function clockRange(date: string, time: string, duration: number) {
  const start = date + "T" + time;
  return { start, end: new Date(Date.parse(start + "Z") + duration * 60000).toISOString().slice(0,16) };
}
