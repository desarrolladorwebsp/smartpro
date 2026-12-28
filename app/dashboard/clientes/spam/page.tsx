import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { Inbox } from "lucide-react";
import { requireAdminRole } from "@/lib/auth";
import { getPrismaClient } from "@/lib/db";
import { reviewContact } from "@/lib/contact/register";
import { Decision } from "./Decision";

const path = "/dashboard/clientes/spam";

async function decide(data: FormData) {
  "use server";
  const session = await requireAdminRole();
  const id = String(data.get("id"));
  const state = data.get("state");
  const action = data.get("decision");
  if (!/^web-[a-f0-9]{64}$/.test(id) ||
      (state !== "SPAM" && state !== "PENDING") ||
      (action !== "release" && !(action === "spam" && state === "PENDING"))) {
    redirect(path + "?resultado=error");
  }
  let result: string;
  try {
    result = await reviewContact(id, state, session.email, action === "release");
  } catch {
    redirect(path + "?resultado=error");
  }
  revalidatePath("/dashboard/clientes");
  revalidatePath(path);
  redirect(path + "?resultado=" + result + (state === "SPAM" ? "&ver=spam" : ""));
}

const notices = new Map([
  ["saved", "Consulta incorporada al CRM."], ["duplicate", "La consulta ya estaba en el CRM."],
  ["spam", "Movida a spam. Puedes recuperarla durante 30 días."],
  ["conflict", "Esta consulta ya fue revisada. Actualizamos la lista."],
  ["error", "No pudimos confirmar el cambio. Revisa la lista e inténtalo de nuevo."],
]);

export default async function ReviewPage({ searchParams }: {
  searchParams: Promise<{ ver?: string; pagina?: string; resultado?: string }>;
}) {
  await requireAdminRole();
  const db = getPrismaClient();
  if (!db) throw new Error("Bandeja no disponible");
  const params = await searchParams;
  const spam = params.ver === "spam";
  const state = spam ? "SPAM" : "PENDING";
  const page = Math.max(1, Math.min(100000, parseInt(params.pagina || "1", 10) || 1));
  const href = (n: number) => path + "?pagina=" + n + (spam ? "&ver=spam" : "");
  const [pending, marked, rows] = await Promise.all([
    db.contactReview.count({ where: { state: "PENDING" } }),
    db.contactReview.count({ where: { state: "SPAM" } }),
    db.contactReview.findMany({ where: { state }, orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      take: 20, skip: (page - 1) * 20 }),
  ]);
  const notice = notices.get(params.resultado ?? "");
  const total = spam ? marked : pending;
  return <div className="mx-auto w-full max-w-5xl space-y-5 pb-10">
    <p className="text-sm text-muted">Revisa las consultas antes de asignarlas al equipo. Al recuperarlas se guardan en el CRM sin enviar una conversión a Meta.</p>
    <nav className="flex gap-2 border-b border-border" aria-label="Estado de las consultas">
      {[[path, "Pendientes", pending], [path + "?ver=spam", "Spam", marked]].map(([url, title, count], index) =>
        <Link key={url} href={String(url)} aria-current={spam === Boolean(index) ? "page" : undefined}
          className="border-b-2 border-transparent px-3 py-3 text-sm font-semibold text-muted aria-[current=page]:border-primary aria-[current=page]:text-primary">
          {title} · {count}
        </Link>)}
    </nav>
    {notice && <p role="status" className="rounded-xl bg-primary/10 p-3 text-sm font-medium">{notice}</p>}
    {spam && <p className="text-sm text-muted">Los mensajes marcados como spam se eliminan después de 30 días.</p>}
    {!rows.length && <div className="rounded-2xl border border-border bg-white p-12 text-center text-muted">
      <Inbox className="mx-auto mb-3" />No hay consultas en esta página.
    </div>}
    {rows.map(row => <article key={row.id} className="space-y-3 rounded-2xl border border-border bg-white p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="rounded-lg bg-amber-50 px-2 py-1 font-semibold text-amber-900">{row.reason}</span>
        <time className="text-muted">{row.createdAt.toLocaleString("es-CL", { timeZone: "America/Santiago", dateStyle: "medium", timeStyle: "short" })}</time>
      </div>
      <div className="break-words">
        <h2 className="font-semibold">{row.name}{row.company && " · " + row.company}</h2>
        <p className="text-sm text-muted">{row.email} · {row.phone}</p>
      </div>
      <p className="whitespace-pre-wrap break-words rounded-xl bg-slate-50 p-3 text-sm">{row.message}</p>
      <form action={decide}>
        <input type="hidden" name="id" value={row.id}/>
        <input type="hidden" name="state" value={state}/>
        <Decision spam={spam}/>
      </form>
    </article>)}
    <nav className="flex justify-between text-sm font-semibold text-primary" aria-label="Paginación">
      {page > 1 && <Link href={href(page - 1)}>Anterior</Link>}
      {page * 20 < total && <Link className="ml-auto" href={href(page + 1)}>Siguiente</Link>}
    </nav>
  </div>;
}
