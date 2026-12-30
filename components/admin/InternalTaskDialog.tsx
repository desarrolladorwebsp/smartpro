"use client";

import { StaffAvatar } from "./StaffProfiles";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { loadInternalHistory, saveDashboardTask } from "@/app/dashboard/(overview)/task-actions";
import { INTERNAL_PROJECT, INTERNAL_SCOPE, isOpen } from "@/lib/tracking/plan";
import type { TaskOverview } from "@/lib/tracking/dashboard";
import { PlanDialog, type Editor } from "./WorkPlanDialog";

export type InternalSlot = { date: string; time?: string; executive?: string };
type History = NonNullable<Awaited<ReturnType<typeof loadInternalHistory>>>;

// Revalidate other open views without transmitting task data across tabs.
export function useInternalUpdates() {
  const router = useRouter();
  const ref = useRef<BroadcastChannel | null>(null);
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel("smartpro-internal-tasks");
    ref.current = channel;
    channel.onmessage = () => router.refresh();
    return () => { channel.close(); ref.current = null; };
  }, [router]);
  return () => ref.current?.postMessage("updated");
}

function InternalHistory({ id }: { id: string }) {
  const [events, setEvents] = useState<History>();
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  async function load() {
    if (events || loading) return;
    setLoading(true);
    setFailed(false);
    try {
      const result = await loadInternalHistory(id);
      if (result) setEvents(result);
      else setFailed(true);
    } catch { setFailed(true); }
    finally { setLoading(false); }
  }
  return <details onToggle={e => { if (e.currentTarget.open) void load(); }} className="rounded-xl border border-border p-3 text-sm">
    <summary className="cursor-pointer font-semibold text-primary">Historial de la tarea</summary>
    {loading && <p role="status">Cargando historial…</p>}
    {failed && <button type="button" className="text-primary" onClick={load}>No se pudo cargar. Reintentar</button>}
    {events?.map(e => <div key={e.id} className="mt-2 border-t border-border pt-2 text-xs wrap-anywhere">
      <p className="font-semibold">{e.summary}</p>
      <p className="text-muted"><StaffAvatar id={e.actorId} name={e.author} onlyPhoto className="mr-1 size-5 align-middle"/>{e.author} · {e.createdAt.toLocaleString("es-CL", { timeZone: "America/Santiago" })}</p>
      {e.body && <p className="whitespace-pre-wrap">{e.body}</p>}
      {e.changes.map(c => <p key={c.field}>{c.field} · {c.before} → {c.after}</p>)}
    </div>)}
  </details>;
}

export function InternalTaskDialog({ initial, options, today, slot, onClose, onSaved }: {
  initial: Editor; options: TaskOverview["options"]; today: string; slot?: InternalSlot;
  onClose: () => void; onSaved: (message: string, due?: string) => void;
}) {
  const [editor, setEditor] = useState(initial);
  const task = "task" in editor ? editor.task : null;
  const owner = options.admin ? options.people.find(p => p.id === slot?.executive)?.id : options.actorId;
  const action = "rounded-lg bg-violet-50 px-3 py-2 text-xs font-semibold text-primary cursor-pointer";
  return <PlanDialog key={editor.kind} editor={editor}
    internal={{ date: slot?.date, time: slot?.time, owner, selfOnly: !options.admin }}
    context={task ? ["Interna", task.due, task.dueTime, task.owners.map(p => p.name).join(", ")].filter(Boolean).join(" · ")
      : "Sin cliente · El vencimiento se mostrará en el calendario sin reservar tiempo."}
    data={{ ...options, today, projects: [], clientKey: INTERNAL_SCOPE }}
    area={task?.areaId ?? ""} project={INTERNAL_PROJECT} savePlan={input => saveDashboardTask(INTERNAL_SCOPE, input)}
    onClose={onClose} onSaved={(message, _, due) => onSaved(message, due)}>
    {task && editor.kind === "state" && <div className="flex flex-wrap gap-2">
      {options.admin && <button type="button" className={action} onClick={() => setEditor({ kind: "edit", task })}>Editar tarea</button>}
      {isOpen(task.status) && <>
        <button type="button" className={action} onClick={() => setEditor({ kind: "log", task })}>Registrar horas</button>
        <button type="button" className={action} onClick={() => setEditor({ kind: "note", task })}>Agregar anotación</button>
      </>}
      {options.admin && <button type="button" className={action + " text-rose-700!"} onClick={() => setEditor({ kind: "trash", task })}>Mover a la papelera</button>}
    </div>}
    {task && (editor.kind === "state" || editor.kind === "restore") && <InternalHistory id={task.id}/>}
  </PlanDialog>;
}
