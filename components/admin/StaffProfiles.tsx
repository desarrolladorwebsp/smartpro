"use client";

import { createContext, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { Cake, Camera, Check, LockKeyhole, Pencil, Trash2, UserRound, X } from "lucide-react";
import type { directory, EditableProfile } from "@/lib/executives/profile";
import { getExecutiveRoleLabel } from "@/lib/executives/types";

type Directory = Awaited<ReturnType<typeof directory>>;
type Viewer = { id: string; name: string; role: "ADMIN" | "EXECUTIVE" };
const Context = createContext<Directory & { viewer: Viewer; open: (id: string) => void }>({
  photos: {}, birthdays: [], viewer: { id: "", name: "", role: "EXECUTIVE" }, open: () => {},
});

export const useStaffProfiles = () => useContext(Context);
const photoUrl = (id: string, v: string) => "/api/perfil/foto?" + new URLSearchParams({ id, v });
const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map(w => w[0]).join("").toUpperCase() || "?";

export function StaffAvatar({ id, name, className = "size-7", onlyPhoto = false }: {
  id?: string | null; name: string; className?: string; onlyPhoto?: boolean;
}) {
  const { photos } = useStaffProfiles();
  const version = id && photos[id];
  const [failed, setFailed] = useState("");
  const src = id && version && version !== failed ? photoUrl(id, version) : "";
  if (onlyPhoto && !src) return null;
  return <span aria-hidden="true" className={"inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-gradient-to-br from-primary to-magenta text-xs font-bold text-white " + className}>
    {src ? <Image src={src} alt="" width={80} height={80} unoptimized className="size-full object-cover"
      onError={() => setFailed(version || "")}/> : initials(name)}
  </span>;
}

export function StaffProfiles({ viewer, team, children }: { viewer: Viewer; team: Directory; children: ReactNode }) {
  const router = useRouter();
  const [target, setTarget] = useState("");
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(""), 3800);
    return () => window.clearTimeout(timer);
  }, [message]);
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel("smartpro-profile");
    channel.onmessage = () => router.refresh();
    return () => channel.close();
  }, [router]);
  function saved(own: boolean) {
    setTarget("");
    setMessage(own ? "Tu perfil se actualizó." : "Datos del ejecutivo actualizados.");
    router.refresh();
    if (typeof BroadcastChannel !== "undefined") {
      const channel = new BroadcastChannel("smartpro-profile");
      channel.postMessage("refresh");
      channel.close();
    }
  }
  return <Context.Provider value={{ ...team, viewer, open: setTarget }}>
    {children}
    {target && <ProfileDialog key={target} id={target} close={() => setTarget("")} saved={saved}/>}
    {message && <div role="status" className="fixed bottom-6 left-1/2 z-[110] flex -translate-x-1/2 items-center gap-2 rounded-2xl bg-navy px-5 py-3 text-sm font-semibold text-white shadow-xl">
      <Check size={17}/>{message}
    </div>}
  </Context.Provider>;
}

export function ProfileButton({ closeMenu }: { closeMenu: () => void }) {
  const { open, viewer } = useStaffProfiles();
  return <button type="button" aria-label="Mi perfil" title="Mi perfil" onClick={() => { closeMenu(); open(viewer.id); }}
    className="flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-1 py-2 text-left text-white hover:bg-white/10 focus-visible:outline-2">
    <StaffAvatar id={viewer.id} name={viewer.name} className="size-9"/>
    <span className="min-w-0 flex-1">
      <span className="block truncate text-sm font-semibold">{viewer.name}</span>
      <span className="block truncate text-[11px] text-white/70">{getExecutiveRoleLabel(viewer.role)} · Mi perfil</span>
    </span>
    <Pencil size={14} className="shrink-0 text-white/70"/>
  </button>;
}

const field = "mt-1.5 block min-h-11 w-full min-w-0 rounded-xl border border-border bg-white px-3 py-2 text-sm font-normal text-navy outline-none focus:border-primary focus:ring-2 focus:ring-primary/15";
const months = ["Enero","Febrero","Marzo","Abril","Mayo","Junio","Julio","Agosto","Septiembre","Octubre","Noviembre","Diciembre"];
const pad = (n: number) => String(n).padStart(2, "0");

function ProfileDialog({ id, close, saved }: { id: string; close: () => void; saved: (own: boolean) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [profile, setProfile] = useState<EditableProfile>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<File>();
  const [remove, setRemove] = useState(false);
  const [preview, setPreview] = useState("");
  const [month, setMonth] = useState("");
  const [day, setDay] = useState("");
  const [share, setShare] = useState(false);
  const { viewer } = useStaffProfiles();
  const own = viewer.id === id;
  const maxDay = month ? new Date(Date.UTC(2000, Number(month), 0)).getUTCDate() : 31;

  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    const abort = new AbortController();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    async function load() {
      try {
        const response = await fetch("/api/perfil?id=" + encodeURIComponent(id), { signal: abort.signal, cache: "no-store" });
        const data = await response.json();
        if (abort.signal.aborted) return;
        if (!response.ok || data.own !== own) return setError(data.error || "Vuelve a iniciar sesión.");
        setProfile(data);
        setMonth(data.birthday?.slice(0, 2) ?? "");
        setDay(data.birthday?.slice(3) ?? "");
        setShare(!!data.shareBirthday);
      } catch {
        if (!abort.signal.aborted) setError("No se pudo cargar el perfil. Vuelve a abrirlo.");
      }
    }
    void load();
    return () => { abort.abort(); dialog.close(); document.body.style.overflow = previous; };
  }, [id, own]);

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  function choose(next?: File) {
    if (!next) return;
    if (next.size > 4_000_000 || !["image/jpeg", "image/png", "image/webp"].includes(next.type)) {
      setError("Elige una foto JPG, PNG o WebP de hasta 4 MB.");
      return;
    }
    setError(""); setFile(next); setPreview(URL.createObjectURL(next)); setRemove(false);
  }

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!profile || busy) return;
    if (own && (!!month !== !!day || Number(day) > maxDay)) return setError("Selecciona un día y un mes válidos.");
    const data = new FormData(e.currentTarget);
    data.set("id", id);
    data.set("version", String(profile.version));
    if (own) {
      data.set("birthday", month && day ? month + "-" + day : "");
      if (share && month && day) data.set("shareBirthday", "1");
      if (file) data.set("photo", file);
      else if (remove) data.set("removePhoto", "1");
    }
    setBusy(true); setError("");
    try {
      const res = await fetch("/api/perfil", { method: "POST", headers: { "X-SmartPro-Profile": "1" }, body: data });
      const result = await res.json();
      if (res.ok && result.ok) saved(own);
      else setError(result.error ?? "No se pudieron guardar los cambios.");
    } catch { setError("Revisa tu conexión y vuelve a intentarlo."); }
    finally { setBusy(false); }
  }

  const photo = file ? preview : profile?.photoVersion && !remove ? photoUrl(id, profile.photoVersion) : "";
  return <dialog ref={ref} aria-labelledby="profile-heading" onCancel={event => { event.preventDefault(); if (!busy) close(); }}
    className="m-auto w-[min(34rem,94vw)] max-w-none overflow-hidden rounded-3xl bg-white text-navy shadow-2xl backdrop:bg-navy/50 backdrop:backdrop-blur-xs">
    <form onSubmit={save} className="flex max-h-[90dvh] flex-col">
      <header className="flex shrink-0 items-center justify-between border-b border-border px-5 py-4">
        <div><p className="text-[10px] font-bold uppercase tracking-[0.22em] text-primary">SmartPro · Equipo</p>
          <h2 className="mt-1 text-2xl font-bold tracking-tight" id="profile-heading">{own ? "Mi perfil" : "Editar ejecutivo"}</h2>
        </div>
        <button type="button" aria-label="Cerrar perfil" disabled={busy} onClick={close} className="grid size-10 cursor-pointer place-items-center rounded-full hover:bg-slate-100"><X size={19}/></button>
      </header>
      <div className="min-h-0 overflow-y-auto overscroll-contain px-5 py-4 text-sm font-semibold">
        {!profile && !error && <p role="status">Cargando perfil…</p>}
        {profile && <fieldset disabled={busy} className="min-w-0 space-y-4">
          <div className="flex items-center gap-4">
            <div className="grid size-20 shrink-0 place-items-center overflow-hidden rounded-full bg-gradient-to-br from-primary to-magenta text-2xl font-bold text-white">
              {photo ? <Image src={photo} alt="Foto de perfil" width={80} height={80} unoptimized className="size-full object-cover"/> : initials(profile.firstName+" "+(profile.lastName??""))}
            </div>
            <div className="min-w-0 space-y-1.5">
              <p className="flex items-center gap-1.5 text-xs text-muted"><UserRound size={14}/>{getExecutiveRoleLabel(profile.role)}</p>
              {own ? <>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-violet-50 px-3 py-2 text-xs text-primary focus-within:outline-2">
                    <Camera size={16}/>{photo ? "Cambiar foto" : "Subir foto"}
                    <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={e => { choose(e.target.files?.[0]); e.target.value = ""; }}/>
                  </label>
                  {photo && <button type="button" className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-rose-700" onClick={() => { setFile(undefined); setPreview(""); setRemove(true); setError(""); }}><Trash2 size={14}/>Quitar foto</button>}
                </div>
                <p className="text-xs font-normal text-muted">JPG, PNG o WebP · Hasta 4 MB</p>
              </> : <p>Solo puedes editar sus datos básicos.</p>}
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label>Nombre<input name="firstName" autoComplete="given-name" className={field} required maxLength={100} defaultValue={profile.firstName}/></label>
            <label>Apellido<input name="lastName" autoComplete="family-name" className={field} maxLength={100} defaultValue={profile.lastName ?? ""}/></label>
          </div>
          <label className="block"><span className="flex items-center gap-1.5">Correo electrónico <LockKeyhole size={13} className="text-muted"/></span>
            <input className={field+" bg-slate-50! text-muted!"} value={profile.email} readOnly/></label>
          <label className="block">Teléfono / WhatsApp
            <input type="tel" name="phone" autoComplete="tel" defaultValue={profile.phone ?? ""} placeholder="+56 9 1234 5678" maxLength={32} className={field}/>
          </label>
          <p className="-mt-2 text-xs leading-5 font-normal text-muted">Los clientes podrán contactar a este número por WhatsApp desde los recordatorios de reuniones. Usa un número de trabajo.</p>
          {own && <div className="rounded-2xl border border-violet-100 bg-violet-50/50 p-3">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <p className="flex items-center gap-1.5"><Cake size={16} className="text-primary"/>Cumpleaños <span className="text-xs font-normal text-muted">(opcional)</span></p>
              {(month || day) && <button type="button" className="cursor-pointer text-xs text-primary" onClick={() => { setMonth(""); setDay(""); setShare(false); }}>Quitar fecha</button>}
            </div>
            <div className="grid grid-cols-[1fr_1.6fr] gap-3">
              <select aria-label="Día de cumpleaños" className={field} value={day} onChange={e => { setDay(e.target.value); if (!e.target.value) setShare(false); }}>
                <option value="">Día</option>{Array.from({length:maxDay},(_,i) => <option key={i} value={pad(i+1)}>{i+1}</option>)}
              </select>
              <select aria-label="Mes de cumpleaños" className={field} value={month} onChange={e => {
                const m=e.target.value; setMonth(m);
                if (!m) setShare(false);
                if (m && Number(day)>new Date(Date.UTC(2000,Number(m),0)).getUTCDate()) setDay("");
              }}>
                <option value="">Mes</option>{months.map((m,i) => <option key={m} value={pad(i+1)}>{m}</option>)}
              </select>
            </div>
            <label className="mt-3 flex items-center gap-2 text-xs font-medium"><input type="checkbox" className="size-4 accent-primary" checked={share} disabled={!day || !month} onChange={e=>setShare(e.target.checked)}/>Mostrar mi cumpleaños en el calendario del equipo</label>
          </div>}
        </fieldset>}
      </div>
      <footer className="shrink-0 border-t border-border px-5 py-3">
        {error && <p role="alert" className="mb-2 text-sm text-rose-700">{error}</p>}
        <div className="flex items-center justify-end gap-2 text-sm font-semibold">
          <button type="button" onClick={close} disabled={busy} className="min-h-11 cursor-pointer rounded-full px-4 hover:bg-slate-100">Cancelar</button>
          <button type="submit" disabled={busy || !profile} className="min-h-11 cursor-pointer rounded-full bg-gradient-to-r from-primary to-magenta px-5 text-white disabled:opacity-60">{busy ? "Guardando…" : "Guardar cambios"}</button>
        </div>
      </footer>
    </form>
  </dialog>;
}
