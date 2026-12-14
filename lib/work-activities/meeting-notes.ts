import type { Prisma } from "@prisma/client";
import type { z } from "zod";

import { prisma } from "../db";
import type { activityNoteInput } from "./notes";
import { activityNoteAuthorName, WorkActivityError } from "./repository";

const noteSelect = { id: true, content: true, authorName: true, createdAt: true } as const satisfies Prisma.CalendarZoomMeetingNoteSelect;
type MeetingNoteViewer = { id: string; email: string; role: "ADMIN" | "EXECUTIVE" };

function db() {
  if (!prisma) throw new Error("Base de datos no disponible.");
  return prisma;
}

export async function listMeetingNotes(meetingId: string, viewer: MeetingNoteViewer) {
  const meeting = await db().calendarZoomMeeting.findUnique({
    where: { id: meetingId, ...(viewer.role !== "ADMIN" && { ownerEmail: viewer.email.toLowerCase() }) },
    select: { notes: { select: noteSelect, orderBy: [{ createdAt: "desc" }, { id: "desc" }] } },
  });
  if (!meeting) throw new WorkActivityError("La reunión no está disponible.", 404);
  return meeting.notes;
}

export async function createMeetingNote(meetingId: string, viewer: MeetingNoteViewer, input: z.infer<typeof activityNoteInput>) {
  return db().$transaction(async (tx) => {
    const ownerEmail = viewer.email.toLowerCase();
    const [meeting] = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM CalendarZoomMeeting
      WHERE id = ${meetingId} AND deletedAt IS NULL AND (ownerEmail = ${ownerEmail} OR ${viewer.role === "ADMIN"})
      FOR UPDATE
    `;
    if (!meeting) throw new WorkActivityError("La reunión no está disponible.", 404);

    const key = { meetingId, authorId: viewer.id, requestId: input.requestId };
    const prior = await tx.calendarZoomMeetingNote.findUnique({
      where: { meetingId_authorId_requestId: key },
      select: noteSelect,
    });
    if (prior) {
      if (prior.content !== input.content) throw new WorkActivityError("Usa una nueva solicitud para guardar otra nota.", 409);
      return prior;
    }

    const authorName = await activityNoteAuthorName(tx, viewer.id);
    return tx.calendarZoomMeetingNote.create({ data: { ...key, content: input.content, authorName }, select: noteSelect });
  });
}
