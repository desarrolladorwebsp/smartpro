import { useEffect, useId, useRef, useState, type FormEvent, type RefObject } from "react";

import { activityNoteMaxLength, type ActivityNote } from "@/lib/work-activities/calendar";

const noteDate = new Intl.DateTimeFormat("es-CL", {
  dateStyle: "medium", timeStyle: "short", timeZone: "America/Santiago",
});
type NoteHistory = { status: "loading" | "ready" | "error"; notes: ActivityNote[] };

export function ActivityNotes({ activityId, sectionId, compose, inputRef, onFinish }: {
  activityId: string;
  sectionId: string;
  compose: boolean;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  onFinish: () => void;
}) {
  const endpoint = `/api/actividades/${encodeURIComponent(activityId)}/notas`;
  const headingId = useId();
  const inputId = useId();
  const submission = useRef<{ content: string; requestId: string } | null>(null);
  const [history, setHistory] = useState<NoteHistory>({ status: "loading", notes: [] });
  const [reload, setReload] = useState(0);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    const controller = new AbortController();

    async function loadNotes() {
      try {
        const response = await fetch(endpoint, { signal: controller.signal, cache: "no-store" });
        if (!response.ok) throw new Error();
        const { notes } = await response.json() as { notes: ActivityNote[] };
        if (controller.signal.aborted) return;
        const loadedIds = new Set(notes.map(({ id }) => id));
        setHistory((current) => ({
          status: "ready", notes: [...current.notes.filter(({ id }) => !loadedIds.has(id)), ...notes],
        }));
      } catch {
        if (!controller.signal.aborted) setHistory((current) => ({ ...current, status: "error" }));
      }
    }

    void loadNotes();
    return () => controller.abort();
  }, [endpoint, reload]);

  useEffect(() => {
    if (compose) inputRef.current?.focus();
  }, [compose, inputRef]);

  async function saveNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const content = draft.trim();
    if (!content || content.length > activityNoteMaxLength || saving) return;
    if (submission.current?.content !== content) submission.current = { content, requestId: crypto.randomUUID() };
    setSaving(true);
    setError("");
    setSaved(false);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(submission.current),
      });
      const data = await response.json().catch(() => null) as { note?: ActivityNote; error?: string } | null;
      if (!response.ok || !data?.note) throw new Error(data?.error || "No se pudo guardar la nota.");
      const note = data.note;
      setHistory((current) => ({ ...current, notes: [note, ...current.notes.filter(({ id }) => id !== note.id)] }));
      submission.current = null;
      setDraft("");
      setSaved(true);
      onFinish();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo guardar la nota.");
    } finally {
      setSaving(false);
    }
  }

  return <section id={sectionId} aria-labelledby={headingId} className="space-y-3 border-t border-border px-4 py-4 sm:px-5">
    <div className="flex items-center gap-2">
      <h3 id={headingId} className="text-sm font-bold">Notas</h3>
      {history.notes.length > 0 && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs tabular-nums text-muted">{history.notes.length}</span>}
    </div>
    {compose && <form onSubmit={saveNote} className="space-y-2.5 rounded-xl border border-border bg-slate-50/75 p-3">
      <label htmlFor={inputId} className="block text-sm font-semibold">Nueva nota</label>
      <textarea id={inputId} ref={inputRef} value={draft} onChange={(event) => setDraft(event.target.value)}
        maxLength={activityNoteMaxLength} rows={3} required disabled={saving} aria-describedby={`${inputId}-count`}
        className="dashboard-field block min-h-20 w-full resize-y bg-white py-2.5 text-sm" />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span id={`${inputId}-count`} className="text-xs tabular-nums text-muted">{draft.length} / {activityNoteMaxLength}</span>
        <div className="ml-auto flex flex-wrap justify-end gap-2">
          <button type="button" disabled={saving} onClick={() => { setDraft(""); setError(""); setSaved(false); onFinish(); }}
            className="min-h-10 rounded-xl px-3 text-sm font-semibold text-muted hover:bg-slate-100 disabled:opacity-60">Cancelar nota</button>
          <button type="submit" disabled={saving || !draft.trim()}
            className="min-h-10 rounded-xl bg-primary px-4 text-sm font-semibold text-white hover:bg-primary/90 disabled:opacity-50">
            {saving ? "Guardando…" : "Guardar nota"}
          </button>
        </div>
      </div>
      {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
    </form>}
    {saved && !compose && <p role="status" className="sr-only">Nota guardada.</p>}
    {history.status === "loading" && <p role="status" className="text-sm text-muted">Cargando notas…</p>}
    {history.status === "error" && <div role="alert" className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
      <p>No se pudieron cargar las notas.</p>
      <button type="button" className="rounded-md px-1.5 py-1 font-semibold text-primary hover:bg-primary/5"
        onClick={() => { setHistory((current) => ({ ...current, status: "loading" })); setReload((current) => current + 1); }}>Reintentar</button>
    </div>}
    {history.status === "ready" && history.notes.length === 0 && <p className="text-sm text-muted">Todavía no hay notas para esta actividad.</p>}
    {history.notes.length > 0 && <ol className="divide-y divide-border overflow-hidden rounded-xl border border-border">
      {history.notes.map((note) => <li key={note.id} className="space-y-1.5 px-3 py-2.5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
          <p className="min-w-0 wrap-anywhere text-sm font-semibold">{note.authorName}</p>
          <time className="text-xs text-muted" dateTime={note.createdAt}>{noteDate.format(new Date(note.createdAt))}</time>
        </div>
        <p className="whitespace-pre-wrap wrap-anywhere text-sm leading-relaxed">{note.content}</p>
      </li>)}
    </ol>}
  </section>;
}
