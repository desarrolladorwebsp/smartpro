"use client";

import { Pencil, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import type { ClientNoteRecord } from "@/lib/clients/repository";
import { DashboardFormFooter, DashboardFormModal, dashboardFieldClassName, dashboardTextareaClassName } from "./dashboard-form";
import { heading, panel, primary } from "./TrackingUI";
import { ClientCreationDate } from "./ClientCreationDate";

export function GeneralNotes({ accountId, notes, email }: {
  accountId: string;
  notes: (ClientNoteRecord & { contact?: string })[];
  email: string;
}) {
  const router = useRouter();
  const [editor, setEditor] = useState<ClientNoteRecord | "new" | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const saving = useRef(false);
  const current = editor === "new" ? null : editor;
  function close() {
    if (saving.current) return;
    setEditor(null);
    setError("");
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current) return;
    const form = new FormData(event.currentTarget);
    const content = String(form.get("content") ?? "").trim();
    if (!content) return setError("Escribe el contenido de la nota.");
    saving.current = true;
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/clientes/" + encodeURIComponent(accountId) + "/notas", {
        method: current ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ noteId: current?.id, title: form.get("title"), content }),
      });
      const result = await response.json();
      if (!response.ok) return setError(result.error || "No se pudo guardar la nota.");
      setEditor(null);
      router.refresh();
    } catch {
      setError("No se pudo guardar la nota. Revisa la conexión.");
    } finally {
      saving.current = false;
      setPending(false);
    }
  }
  return <section id="notas" className={panel + " p-4"}>
    <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
      <h2 className={heading}>Notas</h2>
      <button type="button" className="flex h-9 cursor-pointer items-center gap-1 text-sm font-semibold text-primary" onClick={() => setEditor("new")}><Plus size={16}/>Nueva nota</button>
    </header>
    {!notes.length && <p className="pt-4 text-sm text-muted">Sin notas registradas.</p>}
    <ul className="max-h-64 divide-y divide-border overflow-y-auto">
      {notes.map(note => <li key={note.id} className="space-y-1.5 py-3 text-sm wrap-anywhere">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-bold">{note.title || "Nota rápida"}</h3>
          {note.executiveEmail.toLowerCase() === email.toLowerCase() &&
            <button type="button" aria-label={"Editar nota " + (note.title || "rápida")} className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-primary hover:bg-violet-50" onClick={() => setEditor(note)}><Pencil size={16}/></button>}
        </div>
        {note.clientId && <Link className="text-primary" href={"/dashboard/clientes/" + note.clientId}>{note.contact || "Nota de contacto"}</Link>}
        <p className="whitespace-pre-wrap text-slate-700">{note.content}</p>
        <p className="text-[13px] text-muted">{note.executiveEmail} · <ClientCreationDate createdAt={note.createdAt} showTime /></p>
      </li>)}
    </ul>
    {editor && <DashboardFormModal title={current ? "Editar nota" : "Nueva nota"} eyebrow="Clientes" onClose={close}>
      <form className="min-h-0 overflow-y-auto" onSubmit={save}>
        <div className="space-y-4 p-4 text-sm font-medium">
          <label className="block">Título<input autoFocus name="title" defaultValue={current?.title} className={dashboardFieldClassName + " mt-1 w-full"} /></label>
          <label className="block">Contenido<textarea required rows={5} name="content" defaultValue={current?.content} className={dashboardTextareaClassName + " mt-1 w-full"}/></label>
        </div>
        <DashboardFormFooter error={error}>
          <div className="flex justify-end gap-3">
            <button type="button" className="cursor-pointer text-sm" disabled={pending} onClick={close}>Cancelar</button>
            <button className={primary} disabled={pending}>{pending ? "Guardando…" : "Guardar nota"}</button>
          </div>
        </DashboardFormFooter>
      </form>
    </DashboardFormModal>}
  </section>;
}
