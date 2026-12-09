import { getCurrentAdminSession } from "@/lib/auth";
import { activityNoteInput, createActivityNote, listActivityNotes } from "@/lib/work-activities/notes";
import { WorkActivityError } from "@/lib/work-activities/repository";

const headers = { "Cache-Control": "private, no-store" };
type Context = { params: Promise<{ id: string }> };

async function getActivityId({ params }: Context) {
  const { id } = await params;
  if (!id || id.length > 191) throw new WorkActivityError("Selecciona una actividad válida.");
  return id;
}

function notesError(error: unknown, fallback: string) {
  if (error instanceof WorkActivityError) return Response.json({ error: error.message }, { status: error.status, headers });
  console.error("[smartpro:actividades:notas]", error);
  return Response.json({ error: fallback }, { status: 500, headers });
}

export async function GET(_request: Request, context: Context) {
  if (!await getCurrentAdminSession()) return Response.json({ error: "Inicia sesión para consultar las notas." }, { status: 401, headers });
  try {
    const id = await getActivityId(context);
    return Response.json({ notes: await listActivityNotes(id) }, { headers });
  } catch (error) {
    return notesError(error, "No se pudieron cargar las notas.");
  }
}

export async function POST(request: Request, context: Context) {
  const session = await getCurrentAdminSession();
  if (!session) return Response.json({ error: "Inicia sesión para agregar una nota." }, { status: 401, headers });
  const input = activityNoteInput.safeParse(await request.json().catch(() => null));
  if (!input.success) return Response.json({ error: "Escribe una nota de hasta 2.000 caracteres." }, { status: 400, headers });
  try {
    const id = await getActivityId(context);
    const note = await createActivityNote(id, session.id, input.data);
    return Response.json({ note }, { status: 201, headers });
  } catch (error) {
    return notesError(error, "No se pudo guardar la nota.");
  }
}
