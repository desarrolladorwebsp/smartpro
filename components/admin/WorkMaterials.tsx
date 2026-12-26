"use client";

import { FilterBar, FilterSelect, PersonIdentity, panel, tableHead } from "./TrackingUI";

import { useEffect, useState } from "react";
import {
  Archive, ChevronLeft, ChevronRight, Ellipsis, ExternalLink, FileText, Folder, ImageIcon,
  Link2, Pencil, Settings2,
} from "lucide-react";
import { materialEndpoint, type Library, type Material } from "@/lib/tracking/materials";
import type { PlanData } from "@/lib/tracking/plan";
import { AreaCards, areaDots } from "./AreaCards";
import { MaterialDialog, type MaterialEditor } from "./MaterialDialog";

type Props = {
  clientKey: string; data: PlanData; area: string; project: string;
  onArea: (value: string) => void; onProject: (value: string) => void;
};
const tool = "inline-flex size-9 cursor-pointer items-center justify-center rounded-lg text-primary hover:bg-violet-100 disabled:opacity-30";
const colors: Record<string, string> = {
  delivery: "bg-blue-50 text-blue-800", editable: "bg-emerald-50 text-emerald-800",
  client: "bg-indigo-50 text-indigo-800", reference: "bg-violet-100 text-violet-800",
  script: "bg-amber-50 text-amber-800",
};
const date = new Intl.DateTimeFormat("es-CL", { day: "numeric", month: "short", year: "numeric", timeZone: "America/Santiago" });
const normalize = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

function MaterialIcon({ item }: { item: Material }) {
  if (item.mimeType === "application/pdf") return <FileText size={21} className="text-rose-600" />;
  if (item.fileName) return <ImageIcon size={21} className="text-teal-600" />;
  return <Link2 size={21} className="text-blue-600" />;
}

export function WorkMaterials({ clientKey, data, project, area, onProject, onArea }: Props) {
  const endpoint = materialEndpoint(clientKey);
  const [library, setLibrary] = useState<Library>();
  const [revision, reload] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editor, setEditor] = useState<MaterialEditor | null>(null);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [archived, setArchived] = useState(false);
  const [pagination, setPagination] = useState({ project, page: 0 });
  const page = pagination.project === project ? pagination.page : 0;
  const setPage = (page: number) => setPagination({ project, page });
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(endpoint, { signal: controller.signal, cache: "no-store" });
        const body = await response.json();
        if (!response.ok) setError(body.error || "No se pudo consultar el material.");
        else setLibrary(body);
      } catch {
        if (!controller.signal.aborted) setError("No se pudo conectar con la biblioteca de materiales.");
      }
    }
    load();
    return () => controller.abort();
  }, [endpoint, revision]);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 3500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  function refresh() { setError(""); setLibrary(undefined); reload(n => n + 1); }
  if (error) return <div role="alert" className="rounded-2xl bg-white p-5 text-sm">{error}
    <button type="button" className="ml-3 cursor-pointer font-semibold text-primary" onClick={refresh}>Reintentar</button>
  </div>;
  if (!library) return <p role="status" className="rounded-2xl bg-white p-5 text-sm">Cargando materiales…</p>;

  const projectNames = new Map(data.projects.map(p => [p.id, p.name]));
  const taskNames = new Map(data.tasks.map(t => [t.id, t.title]));
  const areaNames = new Map(data.areas.map(a => [a.id, a.name]));
  const categoryNames = new Map(library.categories.map(c => [c.id, c.name]));
  const projectFolder = library.projects.find(p => p.id === project)?.folderUrl;
  const context = (item: Material) => [
    item.projectId ? projectNames.get(item.projectId) : "General del cliente",
    item.taskId ? taskNames.get(item.taskId) ?? "Tarea del proyecto" : "",
  ].filter(Boolean).join(" · ");
  const items = library.items.filter(m => m.archived === archived && (!project || m.projectId === project));
  const cards = [{ id: "", name: "Todas las áreas" }, ...data.areas].map(a => ({
    ...a, count: a.id ? items.filter(m => m.areaId === a.id).length : items.length,
  }));
  const term = normalize(query);
  const filtered = items.filter(m => (!area || area === m.areaId) && (!category || category === m.categoryId)
    && (!term || normalize([m.title, m.fileName, context(m), m.author, m.url, categoryNames.get(m.categoryId)].join(" ")).includes(term)));
  const pages = Math.max(1, Math.ceil(filtered.length / 10));
  const current = Math.min(page, pages - 1);
  const start = current * 10;
  function clear() { setQuery(""); setCategory(""); setPage(0); }
  function folderLink(id: string, url?: string | null) {
    const name = id ? "Carpeta del proyecto" : "Carpeta del cliente";
    if (!url && !data.admin) return null;
    return <div className="flex h-10 shrink-0 items-center rounded-xl border border-border bg-white px-1 text-[13px] font-semibold text-primary">
      {url ? <a className="flex items-center gap-1.5 px-2 hover:underline" href={url} target="_blank" rel="noopener noreferrer"><Folder size={16} />{name}</a>
        : <button type="button" className="flex h-full cursor-pointer items-center gap-1.5 px-2" onClick={() => setEditor({ kind: "folder", projectId: id })}><Folder size={16} />{name}</button>}
      {data.admin && url && <button type="button" className={tool} aria-label={"Editar " + name.toLowerCase()} onClick={() => setEditor({ kind: "folder", projectId: id })}><Pencil size={14} /></button>}
    </div>;
  }
  async function copy(href: string) {
    try {
      await navigator.clipboard.writeText(new URL(href, window.location.origin).href);
      setNotice("Enlace copiado.");
    } catch { setNotice("Copia el enlace desde el nombre del material con el menú del navegador."); }
  }

  return <>
    <AreaCards cards={cards} materials area={area} onSelect={value => { onArea(value); setPage(0); }} />
    <section aria-label="Material de trabajo" className={panel}>
      <FilterBar title="Material de trabajo" count={filtered.length}
        placeholder="Buscar material" query={query} onSearch={value => { setQuery(value); setPage(0); }}
        action={{ label: "Agregar material", onClick: () => setEditor({ kind: "create" }) }}>
          <FilterSelect label="Filtrar por categoría" className="order-2 max-w-full flex-1 @5xl:order-none @5xl:max-w-40" value={category} onChange={value => { setCategory(value); setPage(0); }}>
            <option value="">Categoría</option>
            {library.categories.filter(c => c.active || c.id === category || items.some(m => m.categoryId === c.id)).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </FilterSelect>
          <div className="order-3 flex flex-wrap items-center gap-2 @5xl:order-none">
            {folderLink("", library.folder)}
            {project && folderLink(project, projectFolder)}
          </div>
      </FilterBar>
      {notice && <p role="status" className="px-4 pb-2 text-sm text-primary">{notice}</p>}
      {archived && <div className="bg-amber-50 px-4 py-2 text-sm font-semibold text-amber-900">Materiales archivados</div>}
      <table className="block w-full text-left text-sm @4xl:table">
        <thead className={tableHead + " hidden border-y border-border  @4xl:table-header-group"}>
          <tr className="whitespace-nowrap [&>th]:px-2 [&>th]:py-3">
            <th className="pl-4!">Material</th><th>Área</th><th>Categoría</th><th>Versión</th><th>Agregado por</th>
            <th aria-sort="descending">Actualizado ↓</th><th className="text-center">Acciones</th>
          </tr>
        </thead>
        <tbody className="block divide-y divide-border @4xl:table-row-group">
          {filtered.slice(start, start + 10).map(m => {
            const href = m.url ?? endpoint + "?file=" + encodeURIComponent(m.id);
            const details = m.fileName ? m.fileName + " · " + Math.ceil((m.size ?? 0) / 1024) + " KB" : new URL(m.url!).hostname;
            return <tr key={m.id} className="flex flex-wrap items-center gap-3 p-4 hover:bg-violet-50/40 @4xl:table-row @4xl:[&>td]:px-2 @4xl:[&>td]:py-3">
              <td className="w-full min-w-0 @4xl:w-[30%] @4xl:max-w-72 @4xl:pl-4!">
                <div className="flex items-center gap-3">
                  <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-slate-50"><MaterialIcon item={m} /></span>
                  <div className="min-w-0 [overflow-wrap:anywhere]">
                    <a href={href} target="_blank" rel="noopener noreferrer" title={details} className="text-sm font-bold hover:text-primary hover:underline">{m.title}</a>
                    <p className="text-xs text-muted">{context(m)}</p>
                  </div>
                </div>
              </td>
              <td className="max-w-40 [overflow-wrap:anywhere]"><span className={"mr-1.5 inline-block size-2 rounded-full " + areaDots[m.areaId]} />{areaNames.get(m.areaId)}</td>
              <td className="max-w-48"><span className={"inline-block rounded-lg px-2 py-1 text-xs font-semibold [overflow-wrap:anywhere] " + (colors[m.categoryId] || "bg-slate-100 text-slate-700")}>{categoryNames.get(m.categoryId)}</span></td>
              <td><span className="rounded-md bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-700">V{m.version}</span></td>
              <td className="max-w-44 [overflow-wrap:anywhere]"><PersonIdentity name={m.author}/></td>
              <td className="text-xs whitespace-nowrap text-muted">{date.format(new Date(m.updatedAt))}</td>
              <td className="ml-auto"><div className="flex items-center justify-center">
                <a className={tool} href={href} aria-label={"Abrir " + m.title} title="Abrir" target="_blank" rel="noopener noreferrer"><ExternalLink size={17} /></a>
                <button type="button" className={tool} aria-label={"Copiar enlace de " + m.title} title="Copiar enlace" onClick={() => copy(href)}><Link2 size={18} /></button>
                {m.editable && <button type="button" className={tool} aria-label={"Acciones de " + m.title} title="Acciones" onClick={() => setEditor({ kind: "actions", item: m })}><Ellipsis size={19} /></button>}
              </div></td>
            </tr>;
          })}
        </tbody>
      </table>
      {!filtered.length && <div className="border-t border-border p-8 text-center text-sm text-muted">
        {archived ? "No hay materiales archivados para esta selección." : "No hay materiales para esta selección."}
        {(term || category || area || project) && <button type="button" className="ml-2 cursor-pointer font-semibold text-primary" onClick={() => { clear(); onArea(""); onProject(""); }}>Limpiar filtros</button>}
      </div>}
      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-2 text-xs text-muted">
        <span>{filtered.length ? start + 1 + "–" + Math.min(start + 10, filtered.length) + " de " : ""}{filtered.length} {filtered.length === 1 ? "material" : "materiales"}</span>
        <div className="flex flex-wrap items-center gap-3 font-semibold text-primary">
          {data.admin && <button className="flex cursor-pointer items-center gap-1" type="button" onClick={() => setEditor({ kind: "category" })}><Settings2 size={15} />Administrar categorías</button>}
          <button type="button" aria-pressed={archived} className="flex cursor-pointer items-center gap-1" onClick={() => { clear(); setArchived(!archived); }}><Archive size={15} />{archived ? "Ver activos" : "Archivados"}</button>
          <div className="flex items-center gap-1">
            <button type="button" className={tool} disabled={!current} aria-label="Página anterior" onClick={() => setPage(current - 1)}><ChevronLeft size={17} /></button>
            {current + 1} / {pages}
            <button type="button" className={tool} disabled={current + 1 >= pages} aria-label="Página siguiente" onClick={() => setPage(current + 1)}><ChevronRight size={17} /></button>
          </div>
        </div>
      </footer>
    </section>
    {editor && <MaterialDialog key={editor.kind} editor={editor} change={setEditor} data={data} library={library} project={project} area={area} endpoint={endpoint}
      saved={(message, target) => {
        setEditor(null);
        if (target) {
          clear();
          setArchived(false);
          if (project && target.project !== project) onProject(target.project);
          if (area && target.area !== area) onArea(target.area);
        }
        refresh();
        setNotice(message);
      }} />}
  </>;
}
