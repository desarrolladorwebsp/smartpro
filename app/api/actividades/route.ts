import { getCurrentAdminSession } from "@/lib/auth";
import { parseCalendarDate } from "@/lib/calendar-slots";
import { activityConflicts, parseActivityTime } from "@/lib/work-activities/calendar";
import {
  activityArchive, activityWrite, listArchivedWorkActivities, listWorkActivityEvents,
  saveWorkActivity, setWorkActivityArchive, WorkActivityError,
} from "@/lib/work-activities/repository";

const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  if (!await getCurrentAdminSession()) return Response.json({ error: "Inicia sesión para consultar Actividades." }, { status: 401, headers });
  const params = new URL(request.url).searchParams;
  const checking = params.has("start");
  const start = checking ? parseActivityTime(params.get("start") ?? "") : parseCalendarDate(params.get("from"));
  const end = checking ? parseActivityTime(params.get("end") ?? "") : parseCalendarDate(params.get("to"));
  if (!start || !end || end <= start || (!checking && end.getTime() - start.getTime() > 42 * 86_400_000)) {
    return Response.json({ error: "Selecciona un periodo válido." }, { status: 400, headers });
  }
  try {
    if (!checking && params.get("archived") === "1") {
      return Response.json({ events: await listArchivedWorkActivities(start, end) }, { headers });
    }
    const events = await listWorkActivityEvents(start, end, checking || params.get("meetings") === "1");
    if (checking) return Response.json({
      conflicts: activityConflicts(events, params.get("start")!, params.get("end")!, params.getAll("assignee"), params.get("editing") ?? undefined),
    }, { headers });
    return Response.json({ events }, { headers });
  } catch (error) {
    console.error("[smartpro:actividades:list]", error);
    return Response.json({ error: "No se pudo cargar la agenda." }, { status: 500, headers });
  }
}

export async function PATCH(request: Request) {
  if (!await getCurrentAdminSession()) return Response.json({ error: "Inicia sesión para editar Actividades." }, { status: 401, headers });
  const input = activityArchive.safeParse(await request.json().catch(() => null));
  if (!input.success) return Response.json({ error: "Selecciona una actividad válida." }, { status: 400, headers });
  try {
    await setWorkActivityArchive(input.data);
    return Response.json({ ok: true }, { headers });
  } catch (error) {
    if (error instanceof WorkActivityError) return Response.json({ error: error.message }, { status: error.status, headers });
    console.error("[smartpro:actividades:archive]", error);
    return Response.json({ error: "No se pudo actualizar la papelera." }, { status: 500, headers });
  }
}

export async function POST(request: Request) {
  if (!await getCurrentAdminSession()) return Response.json({ error: "Inicia sesión para editar Actividades." }, { status: 401, headers });
  const input = activityWrite.safeParse(await request.json().catch(() => null));
  if (!input.success) return Response.json({ error: "Revisa el título, las fechas y las personas asignadas." }, { status: 400, headers });
  try {
    return Response.json(await saveWorkActivity(input.data), { headers });
  } catch (error) {
    if (error instanceof WorkActivityError) return Response.json({ error: error.message }, { status: error.status, headers });
    console.error("[smartpro:actividades:save]", error);
    return Response.json({ error: "No se pudieron guardar los cambios." }, { status: 500, headers });
  }
}
