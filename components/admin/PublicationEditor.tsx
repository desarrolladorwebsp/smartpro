"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { CalendarDays, X } from "lucide-react";
import { formats, networks, scheduleDates, statuses, type Publication, type PublicationOptions } from "@/lib/tracking/publications";
import type { Task } from "@/lib/tracking/plan";

export const field = "dashboard-field min-h-10 min-w-0 w-full rounded-xl px-3 text-sm font-normal";
export const secondary = "inline-flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-xl border border-border bg-white px-3 text-sm font-semibold hover:bg-violet-50";
export const primary = "inline-flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-bold text-white hover:brightness-110 disabled:opacity-50";

export function PublicationDialog({ title, close, children, side = false }: {
  title: string; close: () => void; children: ReactNode; side?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog ref={ref} aria-label={title} onCancel={event => { event.preventDefault(); close(); }}
    className={"fixed w-full overflow-y-auto bg-white text-foreground shadow-2xl backdrop:bg-slate-950/40 " +
      (side ? "inset-y-0 mr-0 ml-auto h-dvh max-h-dvh max-w-xl" : "inset-0 m-auto max-h-[92dvh] max-w-xl rounded-3xl")}>
    <header className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-border bg-white p-5">
      <div><p className="text-[10px] font-bold uppercase tracking-[.22em] text-primary">Redes sociales</p>
        <h2 className="text-xl font-bold tracking-tight">{title}</h2></div>
      <button type="button" aria-label="Cerrar publicaciones" className={secondary} onClick={close}><X size={16}/></button>
    </header>
    {children}
  </dialog>;
}

export type Draft = { row?: Publication; task?: Task; date: string; time?: string; executive?: string; client: string; project: string };
export type Choice = { id: string; name: string };
export function PublicationEditor({ draft, clients, save, close, busy, error }: {
  draft: Draft; clients?: Choice[]; save: (body: object) => void; close: () => void; busy: boolean; error: string;
}) {
  const { row, task } = draft;
  const [client, setClient] = useState(draft.client);
  const [project, setProject] = useState(draft.project);
  const [options, setOptions] = useState<PublicationOptions>();
  const [failed, setFailed] = useState(false);
  const [repeat, setRepeat] = useState(false);
  const [date, setDate] = useState(draft.date);
  const [until, setUntil] = useState("");
  const [weekdays, setWeekdays] = useState<number[]>([]);
  const [channels, setChannels] = useState<string[]>([row?.network ?? "Instagram"]);
  const [requestId] = useState(() => crypto.randomUUID());
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [status,setStatus] = useState<string>(row?.status ?? "PENDING");
  const dates = date && (!repeat || until) ? scheduleDates(date, repeat ? until : "", weekdays) : [];
  const count = channels.length * dates.length;

  useEffect(() => {
    if (!client) return;
    const controller = new AbortController();
    fetch("/api/publicaciones?options=1&client=" + encodeURIComponent(client), { signal: controller.signal })
      .then(async res => {
        if (!res.ok) throw new Error();
        const data: PublicationOptions = await res.json();
        if (!controller.signal.aborted) {
          setOptions(data);
          if (data.projects.length === 1) setProject(previous => previous || data.projects[0].id);
        }
      }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [client]);
  const campaign = options?.projects.find(p => p.id === project);
  const preferredOwner = task?.owners[0]?.id ?? draft.executive;
  const owner = row?.ownerId ?? options?.people.find(p => p.id === preferredOwner)?.id ?? options?.actor;
  return <PublicationDialog title={row ? "Editar publicación" : "Nueva publicación"} close={close}>
    <form onSubmit={event => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const common = { title: form.get("title"), format: form.get("format"), ownerId: form.get("ownerId"),
        date, time: form.get("time"), status, materialUrl: form.get("materialUrl"), publicUrl: form.get("publicUrl") };
      save(row ? { ...common, kind: "edit", id: row.id, version: row.version, network: channels[0] }
        : { ...common, kind: "create", requestId, clientKey: client, projectId: project, taskId: task?.id || form.get("taskId") || null,
            networks: channels, until: repeat ? until : "", weekdays });
    }}>
      <fieldset disabled={busy} className="grid min-w-0 grid-cols-2 gap-3 p-5 text-sm font-semibold [&_label]:min-w-0">
        {clients && !row && <label className="col-span-2">Cliente
          <select required className={field} value={client} onChange={e => {
            setClient(e.target.value); setProject(""); setOptions(undefined); setFailed(false);
          }}><option value="">Selecciona un cliente</option>{clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        </label>}
        {row || task ? <div className="col-span-2 rounded-xl bg-violet-50 px-3 py-2 text-primary">
          {clients?.find(c => c.id === client)?.name} {row?.campaign ?? campaign?.name}
          <p className="text-xs font-normal">{task?.title ?? row?.taskTitle}</p></div> :
          <><label className="col-span-2 sm:col-span-1">Campaña o proyecto
            <select className={field} required value={project} onChange={e => setProject(e.target.value)} disabled={!options || Boolean(draft.project)}>
              <option value="">Elige proyecto</option>{options?.projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select></label>
            <label className="col-span-2 sm:col-span-1">Tarea vinculada
              <select key={project} className={field} name="taskId" disabled={!campaign}><option value="">Sin tarea</option>
                {campaign?.tasks.map(t => <option key={t.id} value={t.id}>{t.title}</option>)}</select></label></>}
        {!row && options && !options.projects.length && <p className="col-span-2 text-amber-800">
          {options.admin ? "Crea un proyecto en la ficha del cliente, en Tareas → Proyecto → Crear proyecto." : "Necesitas una tarea asignada en un proyecto de este cliente."}</p>}
        {failed && <p className="col-span-2 text-red-700">No se pudo cargar el cliente.</p>}
        <label className="col-span-2">Título del contenido<input name="title" className={field} required maxLength={180} defaultValue={row?.title ?? task?.title} placeholder="Ej. Lanzamiento de verano"/></label>
        <fieldset className="col-span-2"><legend className="mb-1">Redes sociales</legend>
          <div className="flex flex-wrap gap-1.5">{networks.map(network => <button key={network} type="button"
            aria-pressed={channels.includes(network)} onClick={() => setChannels(row ? [network] : channels.includes(network)
              ? channels.filter(n => n !== network) : [...channels,network])}
            className="cursor-pointer rounded-full border border-border px-3 py-2 text-xs aria-pressed:border-primary aria-pressed:bg-violet-50 aria-pressed:text-primary">{network}</button>)}</div>
        </fieldset>
        <label>Formato<select className={field} name="format" defaultValue={row?.format}>{formats.map(f => <option key={f}>{f}</option>)}</select></label>
        <label>Responsable<select className={field} key={owner} name="ownerId" required defaultValue={owner}>
          {options?.people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <label>Fecha<input className={field} type="date" required value={date} onChange={e => setDate(e.target.value)}/></label>
        <label>Hora de Chile<input className={field} type="time" name="time" required defaultValue={row?.time ?? draft.time ?? "10:00"}/></label>
        {!row && <label className="col-span-2 flex items-center gap-2"><input type="checkbox" checked={repeat} onChange={e => setRepeat(e.target.checked)}/>Repetir semanalmente</label>}
        {repeat && <div className="col-span-2 space-y-2 rounded-xl bg-slate-50 p-3">
          <div className="flex flex-wrap gap-1">{["Lun","Mar","Mié","Jue","Vie","Sáb","Dom"].map((label,i) => {
            const n = (i+1)%7;
            return <button key={n} type="button" className="rounded-lg border border-border px-2 py-2 text-xs aria-pressed:bg-primary aria-pressed:text-white"
              aria-pressed={weekdays.includes(n)} onClick={() => setWeekdays(weekdays.includes(n) ? weekdays.filter(v => v!==n) : [...weekdays,n])}>{label}</button>;
          })}</div>
          <label>Hasta el día (incluido)<input type="date" min={date} className={field} required value={until} onChange={e => setUntil(e.target.value)}/></label>
          <p className="text-xs font-normal">{dates.length ? "Primera fecha " + dates[0].split("-").reverse().join("/") : "Selecciona días y fecha final dentro de un año."} · Máximo 200 publicaciones</p>
        </div>}
        <label className="col-span-2">Estado<select className={field} value={status} onChange={e => setStatus(e.target.value)}>
          {Object.entries(statuses).map(([id,label]) => <option key={id} value={id}>{label}</option>)}</select></label>
        <label className="col-span-2">Enlace al material (opcional)<input type="url" name="materialUrl" className={field} placeholder="https://" defaultValue={row?.materialUrl ?? task?.deliveryUrl ?? ""}/></label>
        <label className="col-span-2">Enlace público (opcional)<input type="url" name="publicUrl" className={field} placeholder="https://" defaultValue={row?.publicUrl ?? ""}/></label>
        <p className="col-span-2 text-xs font-normal text-muted">Planificación interna. La publicación en cada red es manual.{row ? " Solo se modifica esta fecha y red." : ""}</p>
      </fieldset>
      <footer className="sticky bottom-0 flex flex-wrap justify-end gap-2 border-t border-border bg-white p-4">
        {error && <p role="alert" className="w-full text-sm text-red-700">{error}</p>}
        {row && <button type="button" className="mr-auto text-sm font-semibold text-rose-700" disabled={busy}
          onClick={() => confirmDelete ? save({kind:"delete", id:row.id, version:row.version}) : setConfirmDelete(true)}>{confirmDelete ? "Confirmar retiro" : "Retirar"}</button>}
        <button className={secondary} type="button" onClick={close} disabled={busy}>Cancelar</button>
        <button className={primary} disabled={!options || busy || !count || count>200 || (!row && !campaign)}>
          <CalendarDays size={16}/>{busy ? "Guardando…" : row ? "Guardar cambios" : "Agendar " + count + (count===1 ? " publicación" : " publicaciones")}</button>
      </footer>
    </form>
  </PublicationDialog>;
}
