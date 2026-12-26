import { getCurrentAdminSession } from "@/lib/auth";
import { parseCalendarDate } from "@/lib/calendar-slots";
import { activityConflicts, calendarEventsWithConflicts, parseActivityTime } from "@/lib/work-activities/calendar";
import {
  activityArchive, activityConfirm, activityReschedule, activityStatusUpdate, activityWrite, confirmWorkActivity,
  listWorkActivityEvents, rescheduleWorkActivity, saveWorkActivity, setWorkActivityArchive, setWorkActivityStatus, WorkActivityError,
} from "@/lib/work-activities/repository";

const headers = { "Cache-Control": "private, no-store" };
const activityPatches = {
  reschedule: { schema: activityReschedule, error: "No se pudo cambiar el horario." },
  confirm: { schema: activityConfirm, error: "No se pudo confirmar la actividad." },
  status: { schema: activityStatusUpdate, error: "No se pudo guardar el estado de la actividad." },
  archive: { schema: activityArchive, error: "No se pudo actualizar la papelera." },
};

export async function GET(request: Request) {
  const session = await getCurrentAdminSession();
  if (!session) return Response.json({ error: "Inicia sesión para consultar la agenda." }, { status: 401, headers });
  const params = new URL(request.url).searchParams;
  const checking = params.has("start");
  const start = checking ? parseActivityTime(params.get("start") ?? "") : parseCalendarDate(params.get("from"));
  const end = checking ? parseActivityTime(params.get("end") ?? "") : parseCalendarDate(params.get("to"));
  if (!start || !end || end <= start || (!checking && end.getTime() - start.getTime() > 42 * 86_400_000)) {
    return Response.json({ error: "Selecciona un periodo válido." }, { status: 400, headers });
  }
  try {
    if (!checking && params.get("archived") === "1") {
      return Response.json({ events: await listWorkActivityEvents(start, end, session, true) }, { headers });
    }
    const events = await listWorkActivityEvents(start, end, session);
    if (checking) return Response.json({
      conflicts: activityConflicts(events, params.get("start")!, params.get("end")!,
        [...new Set([...params.getAll("assignee"), ...(params.get("organizer") === "1" ? [session.id] : [])])],
        params.get("editing") ?? undefined, params.get("editingKind") === "meeting" ? "meeting" : "activity"),
    }, { headers });
    return Response.json({ events: calendarEventsWithConflicts(events, params.get("meetings") !== "0") }, { headers });
  } catch (error) {
    console.error("[smartpro:actividades:list]", error);
    return Response.json({ error: "No se pudo cargar la agenda." }, { status: 500, headers });
  }
}

export async function PATCH(request: Request) {
  const session = await getCurrentAdminSession();
  if (!session) return Response.json({ error: "Inicia sesión para editar Actividades." }, { status: 401, headers });
  const body = await request.json().catch(() => null);
  const action: unknown = body?.action ?? "archive";
  if (action !== "reschedule" && action !== "confirm" && action !== "status" && action !== "archive") {
    return Response.json({ error: "Selecciona una acción válida." }, { status: 400, headers });
  }
  const patch = activityPatches[action];
  const input = patch.schema.safeParse(body);
  if (!input.success) return Response.json({ error: "Selecciona una actividad válida." }, { status: 400, headers });
  try {
    if ("action" in input.data) {
      switch (input.data.action) {
        case "reschedule": return Response.json({ event: await rescheduleWorkActivity(input.data, session.id) }, { headers });
        case "confirm": return Response.json({ event: await confirmWorkActivity(input.data,session.id) }, { headers });
        case "status": return Response.json({ event: await setWorkActivityStatus(input.data,session.id) }, { headers });
      }
    }
    await setWorkActivityArchive(input.data, session.email);
    return Response.json({ ok: true }, { headers });
  } catch (error) {
    if (error instanceof WorkActivityError) return Response.json({ error: error.message }, { status: error.status, headers });
    console.error(`[smartpro:actividades:${action}]`, error);
    return Response.json({ error: patch.error }, { status: 500, headers });
  }
}

export async function POST(request: Request) {
  const session = await getCurrentAdminSession();
  if (!session) return Response.json({ error: "Inicia sesión para editar Actividades." }, { status: 401, headers });
  const input = activityWrite.safeParse(await request.json().catch(() => null));
  if (!input.success) return Response.json({ error: "Revisa los campos, las fechas y las asignaciones de la actividad." }, { status: 400, headers });
  try {
    return Response.json(await saveWorkActivity(input.data, session.id), { headers });
  } catch (error) {
    if (error instanceof WorkActivityError) return Response.json({ error: error.message }, { status: error.status, headers });
    console.error("[smartpro:actividades:save]", error);
    return Response.json({ error: "No se pudieron guardar los cambios." }, { status: 500, headers });
  }
}
