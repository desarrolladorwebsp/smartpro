"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Plus, Trash2, X } from "lucide-react";
import { CLIENT_ATTACHMENT_FORMATS, CLIENT_ATTACHMENT_MAX_BYTES } from "@/lib/clients/attachments";
import { clockRange, meetingStates, modalities, noteFields, type Brief, type BriefLibrary, type Commitment, type MeetingTask, type Minutes } from "@/lib/tracking/briefings";
import type { Person, PlanData } from "@/lib/tracking/plan";

type Props = {
  originId?:string; item?: Brief; convert?: string; zoomId?: string; data: PlanData; library: BriefLibrary; endpoint: string;
  project: string; area: string; close: () => void; saved: (item: Brief) => void;
};
const input = "mt-1 block h-10 w-full min-w-0 rounded-xl border border-border bg-white px-3 text-sm font-normal text-foreground disabled:bg-slate-100";
const label = "block min-w-0 text-xs font-semibold text-slate-700";
const link = "inline-flex cursor-pointer items-center gap-1.5 rounded-lg py-1.5 text-sm font-semibold text-primary hover:underline";
const group = "space-y-3 rounded-2xl border border-border bg-slate-50/60 p-3";
const heading = "flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4 text-base font-bold";
const mode = "flex-1 cursor-pointer rounded-lg px-2 py-2 font-semibold aria-pressed:bg-white aria-pressed:text-primary aria-pressed:shadow-sm";
function Choices({ name, options, value, change }: {
  name: string; options: Person[]; value: string[]; change: (v: string[]) => void;
}) {
  return <fieldset className="min-w-0">
    <legend className={label}>{name}</legend>
    <div className="mt-1.5 flex max-h-36 flex-wrap gap-1.5 overflow-auto">
      {options.map(p => <label key={p.id} className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-border px-2.5 py-1.5 text-xs wrap-anywhere has-checked:border-violet-300 has-checked:bg-violet-50 has-checked:text-primary">
        <input type="checkbox" className="accent-primary" checked={value.includes(p.id)}
          onChange={e => change(e.target.checked ? [...value,p.id] : value.filter(k => k !== p.id))} />{p.name}
      </label>)}
      {!options.length && <span className="text-xs text-muted">Sin opciones disponibles.</span>}
    </div>
  </fieldset>;
}

function emptyBrief(data: PlanData, project: string, area: string): Brief {
  return {
    id: crypto.randomUUID(), revision: -1, title: "", date: data.today, time: "10:00", duration: 45,
    projectId: project, areaId: area, meetingId: "", zoomVersion: "", status: "scheduled", modality: "Presencial",
    staffIds: [], files: [], materialIds: [], taskIds: [], author: "", editable: true,
    minutes: { contacts: [], guests: "", objective: "", summary: "", agreements: "", requirements: "", pending: "", recording: "", commitments: [] },
  };
}
function newTask(b: Brief, people: Person[], id = ""): MeetingTask {
  const c = b.minutes.commitments.find(x => x.id === id);
  return { title: c?.action ?? "", commitmentId: id, due: c?.due ?? b.date, hours: "", areaId: b.areaId, projectId: b.projectId,
    owners: people.filter(p => p.name === c?.owner).map(p => p.id) };
}

export function BriefingDialog({ item, data, project, area, endpoint, library, close, saved, convert, zoomId, originId }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const taskSection = useRef<HTMLDivElement>(null);
  const busy = useRef(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [conflict, warn] = useState("");
  const [manual, setManual] = useState(() => item ?? emptyBrief(data,project,area));
  function zoomParticipants(id: string) {
    const z = library.zoom.find(x => x.id === id);
    return {
      staffIds: library.staff.filter(p => z?.participants.includes(p.id)).map(p => p.id),
      contacts: library.contacts.filter(c => c.id === z?.contactId).map(c => c.id),
    };
  }
  const [zoom, setZoom] = useState(zoomId ?? "");
  const [attendees, setAttendees] = useState(() => zoomParticipants(zoomId ?? ""));
  const source = library.zoom.find(z => z.id === zoom);
  const b: Brief = source ? { ...manual, staffIds: attendees.staffIds,
    minutes: { ...manual.minutes, contacts: attendees.contacts }, title: source.title, time: source.time, date: source.date,
    duration: source.duration, meetingId: source.id, modality: source.modality ?? "Zoom", status: source.status, zoomVersion: source.version } : manual;
  const [tasks, setTasks] = useState<MeetingTask[]>(() => convert === undefined ? [] : [newTask(b,library.staff,convert)]);
  const [confirmed, confirm] = useState(false);
  const m = b.minutes;
  const locked = !!b.meetingId;
  const available = data.tasks.filter(t => !b.projectId || t.projectId === b.projectId || b.taskIds.includes(t.id));
  const materials = library.materials.filter(f => !f.projectId || f.projectId === b.projectId || b.materialIds.includes(f.id));
  const incompatible = (b.projectId && available.some(t => t.projectId !== b.projectId && b.taskIds.includes(t.id)))
    || materials.some(f => f.projectId && f.projectId !== b.projectId && b.materialIds.includes(f.id));
  function update(patch: Partial<Brief>) { setManual(old => ({ ...old, ...patch })); }
  function notes(patch: Partial<Minutes>) { update({ minutes: { ...manual.minutes, ...patch } }); }
  function updateCommitment(i: number, patch: Partial<Commitment>) {
    notes({ commitments: m.commitments.map((c,index) => i === index ? { ...c, ...patch } : c) });
  }
  function updateTask(i: number, patch: Partial<MeetingTask>) {
    confirm(false);
    setTasks(prev => prev.map((t,index) => index === i ? { ...t, ...patch } : t));
  }
  function addTask(commitmentId = "") {
    confirm(false);
    setTasks([...tasks, newTask(b,library.staff,commitmentId)]);
    requestAnimationFrame(() => taskSection.current?.lastElementChild?.scrollIntoView({ block: "nearest" }));
  }
  function selectZoom(id: string) {
    if (id === zoom) return;
    setZoom(id);
    setAttendees(zoomParticipants(id));
  }

  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    if (convert !== undefined) taskSection.current?.scrollIntoView({ block: "start" });
    return () => modal.close();
  }, [convert]);
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      if (locked || !b.time || !b.date || !b.duration || b.status === "cancelled" || !Number.isFinite(Date.parse(b.date+"T"+b.time+"Z"))) return warn("");
      const params = new URLSearchParams({ ...clockRange(b.date,b.time,b.duration), editing: b.id, editingKind: "meeting" });
      if (!b.staffIds.length) params.set("organizer", "1");
      for (const id of b.staffIds) params.append("assignee",id);
      try {
        const res = await fetch("/api/actividades?" + params, { signal: controller.signal });
        if (!res.ok) throw new Error();
        const { conflicts } = await res.json();
        warn(conflicts.length ? "Hay un cruce de horario en Calendario. Puedes guardar igualmente." : "");
      } catch {
        if (!controller.signal.aborted) warn("No se pudieron consultar los cruces de horario.");
      }
    }, 300);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [locked, b.id, b.date, b.duration, b.time, b.status, b.staffIds]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy.current) return;
    if (zoom && !source) return setError("Selecciona una reunión disponible.");
    if (tasks.length && (!confirmed || tasks.some(t => !t.owners.length))) return setError("Elige responsables y confirma la creación de las tareas.");
    const form = new FormData(e.currentTarget);
    const files = form.getAll("files").filter((f): f is File => f instanceof File && !!f.name);
    if (files.length > 10 || files.reduce((n,f) => n + f.size,0) > CLIENT_ATTACHMENT_MAX_BYTES) return setError("Adjunta hasta 10 archivos y 4 MB por envío.");
    const body = new FormData();
    body.set("brief", JSON.stringify({ ...b, originId, newTasks: tasks, confirmTasks: confirmed }));
    files.forEach(f => body.append("files",f));
    busy.current = true;
    setSaving(true);
    setError("");
    try {
      const response = await fetch(endpoint, { method: "POST", headers: { "X-SmartPro-Briefing": "1" }, body });
      const result = await response.json();
      if (!response.ok) return setError(result.error);
      saved(b);
    } catch { setError("No se pudo confirmar el cambio. Actualiza la ficha antes de reintentar."); }
    finally { busy.current = false; setSaving(false); }
  }

  return <dialog ref={dialog} aria-labelledby="brief-title" className="m-auto w-[calc(100%-1.5rem)] max-w-3xl rounded-3xl bg-white text-foreground shadow-2xl backdrop:bg-slate-950/40"
    onCancel={e => { e.preventDefault(); if (!saving) close(); }}>
    <form onSubmit={submit} className="flex max-h-[92dvh] flex-col text-sm">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-4">
        <h3 id="brief-title" className="text-xl font-bold tracking-tight">{item ? "Editar reunión" : "Registrar reunión"}</h3>
        <button type="button" className={link + " ml-auto"} onClick={() => taskSection.current?.scrollIntoView()}>Tareas ({tasks.length + b.taskIds.length})</button>
        <button type="button" aria-label="Cerrar" disabled={saving} className="cursor-pointer p-1 text-primary" onClick={close}><X size={20} /></button>
      </header>
      <div className="min-h-0 space-y-4 overflow-y-auto p-5">
        {!item && <div className="flex rounded-xl bg-soft-background p-1">
          <button type="button" aria-pressed={!zoom} className={mode} onClick={() => selectZoom("")}>Registro manual</button>
          <button type="button" aria-pressed={!!zoom} className={mode} onClick={() => selectZoom(zoom || library.zoom[0]?.id || "none")}>Vincular Calendario ({library.zoom.length})</button>
        </div>}
        {zoom && (library.zoom.length ? <label className={label}>Reunión de Calendario
          <select className={input} required value={zoom} onChange={e => selectZoom(e.target.value)}>
            {library.zoom.map(z => <option key={z.id} value={z.id}>{z.date} · {z.time} · {z.title}</option>)}
          </select></label> : <p>No hay reuniones disponibles para vincular con este cliente.</p>)}
        <label className={label}>Título de la reunión<input className={input} required maxLength={180} value={b.title} disabled={locked} onChange={e => update({ title: e.target.value })} /></label>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <label className={label}>Fecha<input className={input} type="date" required value={b.date} disabled={locked} onChange={e => update({ date: e.target.value })} /></label>
          <label className={label}>Hora de Chile<input className={input} type="time" required value={b.time} disabled={locked} onChange={e => update({ time: e.target.value })} /></label>
          <label className={label}>Duración (min)<input className={input} type="number" min={1} max={1440} required value={b.duration || ""} disabled={locked} onChange={e => update({ duration: Number(e.target.value) })} /></label>
          <label className={label}>Modalidad<select className={input} value={b.modality} disabled={locked} onChange={e => update({ modality: e.target.value as Brief["modality"] })}>
            {modalities.map(v => <option key={v}>{v}</option>)}</select></label>
          <label className={label}>Estado<select className={input} disabled={locked} value={b.status} onChange={e => update({ status: e.target.value as Brief["status"] })}>
            {Object.entries(meetingStates).map(([k,v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label className={label}>Área<select className={input} required value={b.areaId} onChange={e => update({ areaId: e.target.value })}>
            <option value="">Selecciona un área</option>{data.areas.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
        </div>
        {locked ? <p className="text-xs text-muted">El horario y el estado se actualizan desde <a className="text-primary underline" href={"/dashboard/calendario?fecha="+b.date+"&evento="+encodeURIComponent(b.meetingId)} target="_blank" rel="noopener noreferrer">Calendario</a>.</p>
          : <p className="text-xs text-muted">Se guardará en Calendario sin enviar invitaciones ni crear una sala externa.</p>}
        {conflict && <p role="status" className="rounded-lg bg-amber-50 p-2 text-amber-900">{conflict}</p>}
        <label className={label}>Proyecto<select className={input} disabled={!!originId && !!project} value={b.projectId} onChange={e => {
          const id = e.target.value;
          update({ projectId: id });
          if (id) setTasks(tasks.map(t => ({ ...t, projectId: id })));
          confirm(false);
        }}><option value="">General del cliente</option>{data.projects.map(p => <option value={p.id} key={p.id}>{p.name}</option>)}</select></label>
        {incompatible && <p role="alert" className="text-sm text-amber-900">Hay tareas o materiales de otro proyecto. Desmárcalos o vuelve al proyecto anterior antes de guardar.</p>}
        <h4 className={heading}>Participantes</h4>
        <Choices name="Equipo SmartPro" options={library.staff} value={b.staffIds} change={staffIds => source ? setAttendees({ ...attendees, staffIds }) : update({ staffIds })} />
        <Choices name="Contactos del cliente" options={library.contacts} value={m.contacts} change={contacts => source ? setAttendees({ ...attendees, contacts }) : notes({ contacts })} />
        <label className={label}>Invitados externos<input className={input} maxLength={1500} placeholder="Nombres separados por comas" value={m.guests} onChange={e => notes({ guests: e.target.value })} /></label>
        <h4 className={heading}>Minuta</h4>
        {source?.notes && <button type="button" className={link} onClick={() => notes({ summary: [m.summary,source.notes].filter(Boolean).join("\n") })}>Incorporar notas del calendario al resumen</button>}
        <div className="grid gap-3 sm:grid-cols-2">
          {(Object.keys(noteFields) as (keyof typeof noteFields)[]).map(k => <label className={label + (k === "objective" ? " sm:col-span-2" : "")} key={k}>{noteFields[k]}
            <textarea className={input + " h-20! py-2"} maxLength={12000} placeholder={k === "agreements" ? "Un acuerdo por línea" : ""} value={m[k]} onChange={e => notes({ [k]: e.target.value })} />
          </label>)}
        </div>
        <h4 className={heading}>Compromisos<button type="button" className={link} onClick={() => notes({ commitments: [...m.commitments,{ id: crypto.randomUUID(), action:"", owner:"", due:b.date, done:false, taskId:"" }] })}><Plus size={15} />Agregar compromiso</button></h4>
        <datalist id="brief-owners">{[...library.staff,...library.contacts].map(p => <option key={p.id} value={p.name} />)}</datalist>
        {m.commitments.map((c,i) => <div className={group} key={c.id}>
          <label className={label}>Acción<input className={input} maxLength={180} required value={c.action} onChange={e => updateCommitment(i,{ action:e.target.value })} /></label>
          <div className="grid gap-2 sm:grid-cols-3">
            <label className={label}>Responsable<input className={input} required maxLength={160} list="brief-owners" value={c.owner} onChange={e => updateCommitment(i,{ owner:e.target.value })} /></label>
            <label className={label}>Fecha límite<input type="date" className={input} required value={c.due} onChange={e => updateCommitment(i,{ due:e.target.value })} /></label>
            <label className="flex items-center gap-2"><input type="checkbox" className="accent-primary" checked={c.done} onChange={e => updateCommitment(i,{ done:e.target.checked })} />Cumplido</label>
          </div>
          <div className="flex justify-between">
            {data.admin && !c.done && !c.taskId && !tasks.some(t => t.commitmentId === c.id) && <button type="button" className={link} onClick={() => addTask(c.id)}>Convertir en tarea</button>}
            {c.taskId && <span className="text-xs text-muted">Tarea vinculada</span>}
            <button type="button" aria-label={"Quitar compromiso " + (i + 1)} className={link + " ml-auto"} onClick={() => {
              notes({ commitments: m.commitments.filter(x => x.id !== c.id) });
              setTasks(tasks.filter(t => t.commitmentId !== c.id));
              confirm(false);
            }}><Trash2 size={16} /></button>
          </div>
        </div>)}
        <div ref={taskSection} className="space-y-3">
          <h4 className={heading}>Tareas relacionadas{data.admin && <button className={link} type="button" onClick={() => addTask()}><Plus size={15} />Nueva tarea</button>}</h4>
          <Choices name="Vincular tareas existentes" options={available.map(t => ({ id:t.id, name:t.title + " · " + t.due }))} value={b.taskIds} change={taskIds => update({ taskIds })} />
          {tasks.map((t,i) => <div key={i} className={group}>
            <div className="flex justify-between"><strong>{t.commitmentId ? "Tarea del compromiso" : "Nueva tarea"} {i+1}</strong>
              <button type="button" aria-label={"Quitar tarea " + (i+1)} className={link} onClick={() => { setTasks(tasks.filter((_,j) => j!==i)); confirm(false); }}><Trash2 size={16} /></button>
            </div>
            <label className={label}>Tarea o entregable<input required maxLength={180} className={input} value={t.title} onChange={e => updateTask(i,{ title:e.target.value })} /></label>
            {!b.projectId && <label className={label}>Proyecto de la tarea<select required className={input} value={t.projectId} onChange={e => updateTask(i,{ projectId:e.target.value })}>
              <option value="">Selecciona un proyecto</option>{data.projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select></label>}
            <div className="grid gap-2 sm:grid-cols-3">
              <label className={label}>Área de la tarea<select required className={input} value={t.areaId} onChange={e => updateTask(i,{ areaId:e.target.value })}>
                <option value="">Selecciona un área</option>{data.areas.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select></label>
              <label className={label}>Vencimiento<input required type="date" className={input} value={t.due} onChange={e => updateTask(i,{ due:e.target.value })} /></label>
              <label className={label}>Horas estimadas<input required inputMode="decimal" pattern="[0-9]{1,5}([.,][0-9]{1,2})?" className={input} value={t.hours} onChange={e => updateTask(i,{ hours:e.target.value })} /></label>
            </div>
            <Choices name="Responsables" options={library.staff} value={t.owners} change={owners => updateTask(i,{ owners })} />
          </div>)}
        </div>
        <h4 className={heading}>Material y grabación</h4>
        <Choices name="Vincular material de trabajo" options={materials} value={b.materialIds} change={materialIds => update({ materialIds })} />
        <label className={label}>Enlace de grabación<input type="url" className={input} value={m.recording} maxLength={2048} placeholder="https://" onChange={e => notes({ recording:e.target.value })} /></label>
        {b.files.map(f => <p key={f.id} className="text-xs text-muted">{f.name}</p>)}
        <label className={label}>Adjuntar documentos · PDF, JPG, PNG o WebP · hasta 4 MB en total
          <input type="file" name="files" multiple accept={Object.keys(CLIENT_ATTACHMENT_FORMATS).join(",")} className="mt-2 block w-full rounded-xl border border-dashed border-violet-300 bg-violet-50 p-3 file:mr-2 file:cursor-pointer file:text-primary" />
        </label>
      </div>
      <footer className="space-y-2 border-t border-border p-4">
        {!!tasks.length && <label className="flex items-center gap-2 font-semibold"><input className="accent-primary" required type="checkbox" checked={confirmed} onChange={e => confirm(e.target.checked)} />Confirmo crear {tasks.length} {tasks.length === 1 ? "tarea" : "tareas"} en el plan de trabajo</label>}
        {error && <p role="alert" className="text-red-700">{error}</p>}
        <div className="flex justify-end gap-4">
          <button type="button" disabled={saving} className={link} onClick={close}>Cancelar</button>
          <button type="submit" disabled={saving || !!incompatible || !!zoom && !source} className="cursor-pointer rounded-xl bg-primary px-4 py-2.5 font-bold text-white disabled:opacity-50">{saving ? "Guardando…" : "Guardar reunión"}</button>
        </div>
      </footer>
    </form>
  </dialog>;
}
