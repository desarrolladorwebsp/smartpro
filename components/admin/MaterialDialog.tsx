"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Archive, ArchiveRestore, Link2, Pencil, Replace, Upload, X } from "lucide-react";
import { CLIENT_ATTACHMENT_FORMATS, CLIENT_ATTACHMENT_MAX_BYTES } from "@/lib/clients/attachments";
import type { Library, Material } from "@/lib/tracking/materials";
import type { PlanData } from "@/lib/tracking/plan";

export type MaterialEditor =
  | { kind: "create" | "category" }
  | { kind: "folder"; projectId: string }
  | { kind: "actions" | "version" | "edit" | "archive"; item: Material };
type Props = {
  editor: MaterialEditor; data: PlanData; library: Library; endpoint: string; project: string; area: string;
  change: (value: MaterialEditor | null) => void;
  saved: (message: string, target?: { project: string; area: string }) => void;
};
const titles = {
  category: "Administrar categorías", folder: "Configurar carpeta", actions: "Acciones del material",
  edit: "Editar material", create: "Agregar material", version: "Agregar versión", archive: "Archivar material",
};
const input = "mt-1 block h-10 w-full min-w-0 rounded-xl border border-border bg-white px-3 text-sm font-normal";
const label = "block min-w-0 text-sm font-semibold text-slate-700";
const action = "flex w-full cursor-pointer items-center gap-3 rounded-xl p-3 text-left font-semibold hover:bg-violet-50 hover:text-primary";
const mode = "flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg p-2 font-semibold aria-pressed:bg-white aria-pressed:text-primary aria-pressed:shadow-sm";

export function MaterialDialog({ editor, data, library, endpoint, project, area, change, saved }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const busy = useRef(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const kind = editor.kind;
  const item = "item" in editor ? editor.item : undefined;
  const [projectId, setProject] = useState(editor.kind === "folder" ? editor.projectId : item?.projectId ?? project);
  const [taskId, setTask] = useState(item?.taskId ?? "");
  const [areaId, setArea] = useState(item?.areaId || area || "");
  const [categoryId, setCategory] = useState(item?.categoryId ?? "");
  const [upload, setUpload] = useState(Boolean(item?.fileName));
  const selected = library.categories.find(c => c.id === categoryId);
  const projectName = data.projects.find(p => p.id === projectId)?.name;
  const tasks = data.tasks.filter(t => t.projectId === projectId);
  const task = tasks.find(t => t.id === taskId);
  const effectiveArea = task?.areaId ?? areaId;
  const editing = kind === "create" || kind === "edit";
  const restoring = kind === "archive" && item?.archived;
  const title = restoring ? "Restaurar material" : titles[kind];
  const folder = projectId ? library.projects.find(p => p.id === projectId)?.folderUrl : library.folder;
  const retain = kind === "edit" && item?.fileName;
  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    return () => modal.close();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current || kind === "actions") return;
    const form = new FormData(event.currentTarget);
    const body = new FormData();
    const text = (key: string) => String(form.get(key) ?? "").trim();
    const file = form.get("file");
    if (file instanceof File && file.name) {
      if (!file.size || file.size > CLIENT_ATTACHMENT_MAX_BYTES) return setError("Selecciona un archivo de hasta 4 MB con contenido.");
      body.set("file", file);
    } else if (upload && (editing || kind === "version") && !retain) return setError("Selecciona un archivo.");
    body.set("command", JSON.stringify({
      kind, projectId, taskId, areaId: effectiveArea, categoryId, title: text("title"), url: text("url"),
      id: kind === "category" ? categoryId : item?.id, revision: item?.revision,
      archived: !item?.archived, name: text("name"), active: form.has("active"),
    }));
    busy.current = true;
    setSaving(true);
    setError("");
    try {
      const response = await fetch(endpoint, { method: "POST", headers: { "X-SmartPro-Material": "1" }, body });
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        setError(result?.error ?? "No se pudo guardar. Comprueba el tamaño y la conexión.");
        return;
      }
      const message = {
        create: "Material agregado.", edit: "Material actualizado.", version: "Versión actualizada.",
        folder: "Carpeta actualizada.", category: "Categorías actualizadas.",
        archive: restoring ? "Material restaurado." : "Material archivado.",
      }[kind];
      saved(message, editing ? { project: projectId, area: effectiveArea } : undefined);
    } catch {
      setError("No se pudo confirmar el cambio. Vuelve a abrir la pestaña antes de reintentar.");
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby="material-title" className="m-auto w-[calc(100%-1.5rem)] max-w-lg rounded-3xl bg-white text-foreground shadow-2xl backdrop:bg-slate-950/40"
      onCancel={e => { e.preventDefault(); if (!saving) change(null); }}>
      <form onSubmit={submit} className="flex max-h-[90dvh] flex-col text-sm">
        <div className="flex items-center justify-between gap-2 border-b border-border px-5 py-4">
          <h3 id="material-title" className="text-xl font-bold tracking-tight">{title}</h3>
          <button type="button" aria-label="Cerrar" className="cursor-pointer p-1 text-primary" disabled={saving} onClick={() => change(null)}><X size={20} /></button>
        </div>
        <div className="min-h-0 space-y-4 overflow-y-auto p-5">
          {item && !editing && <p className="break-words font-bold">{item.title} · V{item.version}</p>}
          {kind === "actions" && item && <div>
            {!item.archived && <>
              <button type="button" className={action} onClick={() => change({ kind: "edit", item })}><Pencil size={17} />Editar material</button>
              <button type="button" className={action} onClick={() => change({ kind: "version", item })}><Replace size={17} />Agregar versión</button>
            </>}
            <button type="button" className={action} onClick={() => change({ kind: "archive", item })}>
              {item.archived ? <><ArchiveRestore size={17} /> Restaurar material</> : <><Archive size={17} /> Archivar material</>}
            </button>
          </div>}
          {kind === "archive" && <p>{restoring ? "Volverá a la lista de materiales activos." : "Podrás encontrarlo y restaurarlo desde Archivados."}</p>}
          {kind === "folder" && <>
            <label className={label}>Carpeta de {projectName || "este cliente"}
              <input className={input} name="url" type="url" maxLength={2048} placeholder="https://" defaultValue={folder ?? ""} required={!folder} />
            </label>
            <p className="text-xs text-muted">Usa un enlace con acceso restringido al equipo.{folder && " Deja el campo vacío para quitar el acceso directo."}</p>
          </>}
          {kind === "category" && <>
            <p className="text-muted">Estos cambios se aplican a todos los clientes. Las categorías inactivas se conservan en los materiales existentes.</p>
            <label className={label}>Categoría a administrar
              <select className={input} value={categoryId} onChange={e => { setCategory(e.target.value); setError(""); }}>
                <option value="">＋ Nueva categoría</option>
                {library.categories.map(c => <option key={c.id} value={c.id}>{c.name}{!c.active && " (inactiva)"}</option>)}
              </select>
            </label>
            <div key={categoryId}>
              <label className={label}>Nombre de la categoría<input className={input} name="name" required maxLength={48} defaultValue={selected?.name} /></label>
              <label className="mt-3 flex items-center gap-2"><input type="checkbox" name="active" className="accent-primary" defaultChecked={selected?.active ?? true} />Activa</label>
            </div>
          </>}
          {editing && <>
            <label className={label}>Nombre del material<input className={input} name="title" required maxLength={180} defaultValue={item?.title} /></label>
            <label className={label}>Proyecto
              <select className={input} value={projectId} onChange={e => { setProject(e.target.value); setTask(""); }}>
                <option value="">General del cliente</option>
                {data.projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            {projectId && <label className={label}>Tarea (opcional)
              <select className={input} value={taskId} onChange={e => setTask(e.target.value)}>
                <option value="">General del proyecto</option>
                {taskId && !task && <option value={taskId}>Tarea del proyecto</option>}
                {tasks.map(t => <option key={t.id} value={t.id}>{t.title} · {t.due}</option>)}
              </select>
            </label>}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className={label}>Área
                <select className={input} value={effectiveArea} disabled={!!taskId} required onChange={e => setArea(e.target.value)}>
                  <option value="">Selecciona un área</option>
                  {data.areas.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
              </label>
              <label className={label}>Categoría
                <select className={input} value={categoryId} required onChange={e => setCategory(e.target.value)}>
                  <option value="">Selecciona una categoría</option>
                  {library.categories.filter(c => c.active || item?.categoryId === c.id).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
            </div>
          </>}
          {kind === "version" && item && <p className="rounded-xl bg-amber-50 p-3 text-amber-900">La versión V{item.version + 1} reemplazará la actual. SmartPro no conservará el enlace ni el archivo anterior.</p>}
          {(editing || kind === "version") && <>
            <div role="group" aria-label="Tipo de material" className="flex rounded-xl bg-soft-background p-1">
              <button type="button" className={mode} aria-pressed={!upload} onClick={() => setUpload(false)}><Link2 size={16} />Enlace externo</button>
              <button type="button" className={mode} aria-pressed={upload} onClick={() => setUpload(true)}><Upload size={16} />Archivo</button>
            </div>
            {upload ? <div>
              <label className={label}>Archivo PDF o imagen
                <input className="mt-2 block w-full cursor-pointer rounded-xl border border-dashed border-violet-300 bg-violet-50/50 p-3 text-xs file:mr-2 file:cursor-pointer file:font-semibold file:text-primary"
                  type="file" name="file" accept={Object.keys(CLIENT_ATTACHMENT_FORMATS).join(",")} required={!retain} />
              </label>
              <p className="mt-2 text-xs text-muted">PDF, JPG, PNG o WebP · máximo 4 MB</p>
              {retain && <p className="mt-1 break-words text-xs">Se conservará {retain} si no eliges otro archivo.</p>}
            </div> : <label className={label}>Enlace al archivo o carpeta
              <input className={input} name="url" type="url" required maxLength={2048} placeholder="https://" defaultValue={editing ? item?.url ?? "" : ""} />
            </label>}
          </>}
        </div>
        {kind !== "actions" && <div className="border-t border-border p-4">
          {error && <p role="alert" className="mb-2 text-sm text-red-700">{error}</p>}
          <div className="flex justify-end gap-4">
            <button type="button" className="cursor-pointer font-semibold text-primary" disabled={saving} onClick={() => change(null)}>Cancelar</button>
            <button type="submit" disabled={saving} className="cursor-pointer rounded-xl bg-primary px-4 py-2.5 font-bold text-white disabled:opacity-50">
              {saving ? "Guardando…" : kind === "archive" ? title : kind === "version" ? "Reemplazar versión" : kind === "create" ? "Agregar material" : "Guardar"}
            </button>
          </div>
        </div>}
      </form>
    </dialog>
  );
}
