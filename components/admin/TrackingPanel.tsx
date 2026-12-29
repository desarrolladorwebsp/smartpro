"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { createPortal } from "react-dom";
import { Folder, Settings2 } from "lucide-react";
import { AreaCards } from "./AreaCards";
import { Briefings } from "./Briefings";
import { WorkMaterials } from "./WorkMaterials";
import { filterTracking } from "@/lib/clients/tracking";
import { duration, type PlanData, type SavePlan } from "@/lib/tracking/plan";
import { ActionHistory } from "./ActionHistory";
import { TeamWorkload } from "./TeamWorkload";
import { ClientPublications } from "./Publications";
import { WorkPlan } from "./WorkPlan";
import { PlanDialog } from "./WorkPlanDialog";
import { DashboardPageHeader } from "./DashboardPageHeader";
import { clientDetailHeader } from "./dashboard-header-routes";

const ActiveTab = createContext("");
const tabs = [
  { key: "", name: "General" },
  { key: "seguimiento", name: "Tareas" },
  { key: "publicaciones", name: "Publicaciones" },
  { key: "materiales", name: "Material" },
  { key: "briefings", name: "Briefings" },
  { key: "carga", name: "Equipo" },
  { key: "historial", name: "Historial" },
];
const ProjectFilterSlot = createContext<HTMLDivElement | null>(null);

export function ClientTabs({ title, trailing, tracking, children, extraTabs = [] }: {
  title: string;
  trailing?: ReactNode;
  tracking: ReactNode;
  extraTabs?: { key: string; name: string; content: ReactNode }[];
  children: ReactNode;
}) {
  const tab = useSearchParams().get("pestana");
  const extra = extraTabs.find(t => t.key === tab);
  const trackingTab = tabs.find(t => t.key === tab)?.key ?? "";
  const active = extra?.key ?? trackingTab;
  function activate(key: string) {
    const url = new URL(window.location.href);
    if (key) url.searchParams.set("pestana", key);
    else url.searchParams.delete("pestana");
    window.history.replaceState(null, "", url);
  }
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  return (
    <div className="min-w-0 space-y-5">
      <DashboardPageHeader {...clientDetailHeader} title={title || clientDetailHeader.title} trailing={trailing} />
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 rounded-2xl border border-border bg-white px-4 shadow-sm sm:px-5">
        <div className="grid w-full min-w-0 grid-cols-2 gap-x-3 text-sm sm:flex sm:w-auto sm:flex-wrap md:gap-x-5 xl:gap-x-7 xl:text-base" role="group" aria-label="Secciones del cliente">
          {[...tabs, ...extraTabs].map(({ key, name }) => (
            <button key={key} type="button" aria-pressed={active === key} onClick={() => activate(key)}
              className="cursor-pointer border-b-[3px] border-transparent py-3 font-medium hover:text-primary aria-pressed:border-primary aria-pressed:font-bold aria-pressed:text-primary">
              {name}
            </button>
          ))}
        </div>
        {!!trackingTab && <div ref={setSlot} className="mb-2 w-full min-w-0 sm:mb-0 sm:w-auto" />}
      </div>
      <div hidden={!!active} className="space-y-5">{children}</div>
      {extra?.content}
      <ProjectFilterSlot.Provider value={slot}>
        <ActiveTab.Provider value={trackingTab}>
          <div hidden={!trackingTab}>{tracking}</div>
        </ActiveTab.Provider>
      </ProjectFilterSlot.Provider>
    </div>
  );
}

type Props = { clientKey: string; data: PlanData; savePlan: SavePlan; renameArea: (id: string, name: string) => Promise<string | null> };

export function TrackingPanel({ clientKey, data, renameArea, savePlan }: Props) {
  const router = useRouter();
  const requested = useSearchParams().get("proyecto");
  const project = data.projects.find(p => p.id === requested)?.id ?? "";
  // A history-only replacement during a save can restore the pre-mutation task list.
  function showSavedProject(id: string) {
    if (id === requested) return;
    const url = new URL(window.location.href);
    url.searchParams.set("proyecto", id);
    router.replace(url.pathname + url.search + url.hash, { scroll: false });
  }
  function setProject(id: string) {
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("proyecto", id);
    else url.searchParams.delete("proyecto");
    window.history.replaceState(null, "", url);
  }
  const [creatingProject, setCreatingProject] = useState(false);
  const [area, setArea] = useState("");
  const tab = useContext(ActiveTab);
  const publications = tab === "publicaciones";
  const materials = tab === "materiales";
  const history = tab === "historial";
  const workload = tab === "carga";
  const briefings = tab === "briefings";
  const slot = useContext(ProjectFilterSlot);
  const [areas, setAreas] = useState(data.areas);
  const [editing, setEditing] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const cards = filterTracking({ ...data, areas }, project);
  const selected = cards.find(card => card.id === area) ?? cards[0];
  const control = "flex h-10 min-w-0 items-center gap-2 rounded-xl border border-border bg-white px-3 text-sm font-semibold shadow-sm";
  return (
    <section aria-label={history ? "Historial de acciones" : workload ? "Carga del equipo" : briefings ? "Reuniones del cliente" : materials ? "Materiales del cliente" : "Seguimiento del cliente"} className="@container space-y-4">
      {slot && createPortal(
        <label className={control}>
          <Folder size={18} className="shrink-0" />
          <select aria-label="Proyecto" className="min-w-0 flex-1 cursor-pointer truncate bg-transparent sm:max-w-56" value={project} onChange={event => event.target.value === "+project" ? setCreatingProject(true) : setProject(event.target.value)}>
            <option value="">Todos los proyectos</option>
            {data.projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            {data.admin && !materials && !briefings && !workload && !history && <option value="+project">＋ Crear proyecto</option>}
          </select>
        </label>,
        slot,
      )}
      {materials && <WorkMaterials clientKey={clientKey} data={{ ...data, areas }} area={area} project={project}
        onArea={setArea} onProject={setProject} />}
      {briefings && <Briefings clientKey={clientKey} data={{ ...data, areas }} area={area} project={project}
        onArea={setArea} onProject={setProject} />}
      {workload && <TeamWorkload data={{ ...data, areas }} clientKey={clientKey} project={project} area={area}
        onArea={setArea} savePlan={savePlan} />}
      {history && <ActionHistory data={{ ...data, areas }} clientKey={clientKey} project={project} onProject={setProject} savePlan={savePlan} />}
      {publications && <ClientPublications client={clientKey} project={project} today={data.today} compact={false}/>}
      {publications && creatingProject && <PlanDialog editor={{ kind: "project" }} data={data} area={area}
        project={project} savePlan={savePlan} onClose={() => setCreatingProject(false)}
        onSaved={(_, id) => { setCreatingProject(false); if (id) showSavedProject(id); }} />}
      <div hidden={materials || briefings || workload || history || publications} className="space-y-4">
        <AreaCards cards={cards} area={area} onSelect={setArea} />
        {tab === "seguimiento" && <ClientPublications client={clientKey} project={project} today={data.today} compact>
          {(create, rows) => <WorkPlan publications={rows} onPublication={create} data={{ ...data, areas }} area={area} project={project} savePlan={savePlan}
          creatingProject={creatingProject} closeProject={() => setCreatingProject(false)}
          onProject={id => { showSavedProject(id); setArea(""); }} />}
        </ClientPublications>}
        {data.admin && editing && (
          <form className="space-y-3 rounded-2xl border border-border bg-white p-5 text-sm" onSubmit={async event => {
            event.preventDefault();
            const name = String(new FormData(event.currentTarget).get("name")).trim();
            setSaving(true);
            try {
              const message = await renameArea(editing, name);
              if (message) return setError(message);
              setAreas(areas.map(item => item.id === editing ? { ...item, name } : item));
              setEditing("");
            } catch { setError("No se pudo guardar el cambio."); }
            finally { setSaving(false); }
          }}>
            <p className="font-semibold">Editar nombre del área para todos los clientes</p>
            <fieldset disabled={saving} className="flex flex-col gap-3 @2xl:flex-row">
              <select aria-label="Área a editar" value={editing} className={control} onChange={event => { setEditing(event.target.value); setError(""); }}>
                {areas.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
              <input key={editing} aria-label="Nuevo nombre" className={control + " @2xl:flex-1"} name="name" required maxLength={40} defaultValue={areas.find(item => item.id === editing)?.name} />
              <button className="cursor-pointer rounded-xl bg-primary px-4 py-2 font-semibold text-white" type="submit">{saving ? "Guardando…" : "Guardar"}</button>
              <button className="cursor-pointer px-2" type="button" onClick={() => setEditing("")}>Cancelar</button>
            </fieldset>
            {error && <p role="alert" className="text-red-700">{error}</p>}
          </form>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-sm text-muted">
          <p role="status"><strong>{selected.name}</strong> · {selected.count} {selected.count === 1 ? "pendiente" : "pendientes"} · {duration(selected.minutes)}</p>
          {data.admin && <button type="button" aria-expanded={!!editing} className="flex cursor-pointer items-center gap-2 font-semibold text-primary" onClick={() => { setEditing(editing ? "" : area || areas[0]?.id || ""); setError(""); }}>
            <Settings2 size={16} /> Administrar áreas
          </button>}
        </div>
      </div>
    </section>
  );
}
