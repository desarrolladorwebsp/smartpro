import { Prisma } from "@prisma/client";
import { z } from "zod";

import { prisma } from "../db";
import { activityNoteMaxLength, type ActivityNote } from "./calendar";
import { activityNoteAuthorName, lockActiveWorkActivity, WorkActivityError } from "./repository";

export const activityNoteInput = z.object({
  content: z.string().trim().min(1).max(activityNoteMaxLength),
  requestId: z.uuid(),
});

const noteSelect = { id: true, content: true, authorName: true, createdAt: true } as const satisfies Prisma.WorkActivityNoteSelect;

function db() {
  if (!prisma) throw new Error("Base de datos no disponible.");
  return prisma;
}

function asNote(note: Prisma.WorkActivityNoteGetPayload<{ select: typeof noteSelect }>): ActivityNote {
  return { ...note, createdAt: note.createdAt.toISOString() };
}

export async function listActivityNotes(activityId: string) {
  const activity = await db().workActivity.findUnique({
    where: { id: activityId, deletedAt: null },
    select: { notes: { select: noteSelect, orderBy: [{ createdAt: "desc" }, { id: "desc" }] } },
  });
  if (!activity) throw new WorkActivityError("La actividad ya no está disponible.", 404);
  return activity.notes.map(asNote);
}

export async function createActivityNote(activityId: string, authorId: string, input: z.infer<typeof activityNoteInput>) {
  return db().$transaction(async (tx) => {
    // Serialize note creation with both retries and moves to the activity trash.
    await lockActiveWorkActivity(tx, activityId);

    const key = { activityId, authorId, requestId: input.requestId };
    const prior = await tx.workActivityNote.findUnique({
      where: { activityId_authorId_requestId: key },
      select: noteSelect,
    });
    if (prior) {
      if (prior.content !== input.content) throw new WorkActivityError("Usa una nueva solicitud para guardar otra nota.", 409);
      return asNote(prior);
    }

    const authorName = await activityNoteAuthorName(tx, authorId);
    const note = await tx.workActivityNote.create({
      data: { ...key, content: input.content, authorName },
      select: noteSelect,
    });
    return asNote(note);
  });
}
