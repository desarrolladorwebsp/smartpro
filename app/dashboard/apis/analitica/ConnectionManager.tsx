"use client";
import Link from "next/link";
import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { goals, retentionOptions } from "@/lib/measurement/external/contract";
import { saveConnection, type Result } from "./actions";

type Site = {
  siteId: string;
  domain: string;
  name: string;
  goal: string;
  retentionMonths: number;
  status: string;
  preview: string;
  lastEvent: string | null;
  verified: string | null;
  stale: boolean;
  rejections: number;
};
const field = "min-h-10 min-w-0 w-full rounded-xl border border-border bg-white px-3 text-sm text-foreground";
const button =
  "inline-flex min-h-10 items-center justify-center rounded-full border border-border bg-white px-4 text-sm font-semibold hover:border-primary disabled:opacity-50";
const panel = "rounded-2xl border border-border bg-white p-5 shadow-sm";
const date = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString("es-CL", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "America/Santiago",
      })
    : "Sin registro";
function Months({ value = 12 }) {
  return (
    <label className="grid min-w-0 gap-1 text-xs font-semibold">
      Conservar detalle
      <select className={field} name="months" defaultValue={value}>
        {retentionOptions.map((m) => (
          <option key={m} value={m}>
            {m} meses
          </option>
        ))}
      </select>
    </label>
  );
}

function Feedback({ result }: { result: Result }) {
  const [visible, setVisible] = useState(true);
  if (!result.message) return null;
  return (
    <div
      role="status"
      className={
        "mt-4 rounded-xl p-4 text-sm " +
        (result.error ? "bg-rose-50 text-rose-800" : "bg-emerald-50 text-emerald-900")
      }
    >
      <p>{result.message}</p>
      {result.secretKey && visible && (
        <>
          <p className="mt-1">
            Copia la clave una sola vez en el entorno del servidor. No la compartas con la IA.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <input
              type="password"
              autoComplete="off"
              aria-label="Clave secreta"
              className="min-w-0 flex-1"
              readOnly
              value={result.secretKey}
              onFocus={(e) => e.target.select()}
            />
            <button
              type="button"
              className={button}
              onClick={async () => {
                await navigator.clipboard.writeText(result.secretKey!);
                setVisible(false);
              }}
            >
              Copiar y ocultar
            </button>
            <button type="button" onClick={() => setVisible(false)}>
              Ocultar
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function SiteCard({ site }: { site: Site }) {
  const [result, action, pending] = useActionState(saveConnection, {});
  const active = site.status === "ACTIVE",
    revoked = site.status === "REVOKED";
  const status = revoked
    ? "Revocada"
    : !active
      ? "Pausada"
      : site.stale
        ? "Sin actividad en 24 h"
        : site.lastEvent
          ? "Recibiendo datos"
          : site.verified
            ? "Verificada · sin eventos"
            : "Pendiente de verificar";
  return (
    <article className={panel}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="break-all text-lg font-bold">{site.domain}</h3>
          <p className="text-sm text-muted">
            {site.name} · {goals[site.goal as keyof typeof goals]}
          </p>
        </div>
        <span
          className={
            "rounded-full px-3 py-1 text-xs font-semibold " +
            (!active
              ? "bg-slate-100"
              : site.stale || !site.lastEvent
                ? "bg-amber-50 text-amber-800"
                : "bg-emerald-50 text-emerald-800")
          }
        >
          {status}
        </span>
      </div>
      {site.rejections > 0 && (
        <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          Solicitudes rechazadas en las últimas 24 h · {site.rejections}. Revisa el dominio, el formato y el límite
          de envío.
        </p>
      )}
      <dl className="my-4 grid gap-3 text-sm sm:grid-cols-3">
        {[
          ["Último evento", date(site.lastEvent)],
          ["Última verificación", date(site.verified)],
          ["Solo envío de datos", site.preview],
        ].map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-muted">{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap gap-2">
        <Link className={button + " text-primary"} href={"/dashboard/analitica?site=" + site.siteId}>
          Ver informe
        </Link>
        <a className={button} download href={"/dashboard/apis/analitica/kit?site=" + site.siteId}>
          Descargar kit ZIP
        </a>
      </div>
      <details className="mt-4 border-t border-border pt-3">
        <summary className="cursor-pointer text-sm font-semibold">Credencial y conservación</summary>
        <form action={action} className="mt-4">
          <input type="hidden" name="site" value={site.siteId} />
          <fieldset disabled={pending} className="flex min-w-0 flex-wrap items-end gap-2">
            <Months value={site.retentionMonths} />
            <button
              className={button}
              name="action"
              value="retention"
              onClick={(e) => {
                if (!confirm("El detalle anterior al nuevo plazo se eliminará en la próxima limpieza. ¿Guardar?"))
                  e.preventDefault();
              }}
            >
              Guardar plazo
            </button>
            {!revoked && (
              <button className={button} name="action" value={active ? "pause" : "resume"}>
                {active ? "Pausar" : "Reanudar"}
              </button>
            )}
            <button
              className={button}
              name="action"
              value="renew"
              onClick={(e) => {
                if (!confirm("¿Activar una clave nueva e invalidar la anterior?")) e.preventDefault();
              }}
            >
              Renovar clave
            </button>
            {!revoked && (
              <button
                className={button + " text-rose-700"}
                name="action"
                value="revoke"
                onClick={(e) => {
                  if (!confirm("¿Revocar esta clave de forma permanente?")) e.preventDefault();
                }}
              >
                Revocar
              </button>
            )}
          </fieldset>
          <Feedback key={result.secretKey?.slice(-8)} result={result} />
        </form>
      </details>
    </article>
  );
}

export function ConnectionManager({
  clients,
  owner,
  sites,
}: {
  clients: { key: string; label: string }[];
  owner?: string;
  sites: Site[];
}) {
  const [result, action, pending] = useActionState(saveConnection, {});
  const router = useRouter();
  return (
    <>
      <form className={panel} action={action}>
        <h2 className="mb-4 font-bold">Conectar sitio web</h2>
        <fieldset disabled={pending} className="grid min-w-0 grid-cols-1 items-end gap-3 md:grid-cols-2">
          <label className="grid min-w-0 gap-1 text-xs font-semibold">
            Cliente
            <select className={field} name="owner" required defaultValue={owner || ""}>
              <option value="">Selecciona un cliente</option>
              {clients.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          <label className="grid min-w-0 gap-1 text-xs font-semibold">
            Dominio
            <input className={field} name="domain" placeholder="www.ejemplo.cl" required maxLength={160} />
          </label>
          <label className="grid min-w-0 gap-1 text-xs font-semibold">
            Objetivo
            <select className={field} name="goal">
              {Object.entries(goals).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <Months />
        </fieldset>
        <p className="my-4 text-xs text-muted">
          Los totales por día se conservan sin identificadores. La clave solo permite enviar métricas de este
          sitio.
        </p>
        <button
          name="action"
          value="create"
          disabled={pending}
          className="rounded-full bg-primary px-5 py-3 text-sm font-bold text-white disabled:opacity-50"
        >
          {pending ? "Conectando…" : "Generar credencial"}
        </button>
        <Feedback key={result.secretKey?.slice(-8)} result={result} />
      </form>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xl font-bold">Sitios ({sites.length})</h2>
        <button className={button} onClick={() => router.refresh()}>
          Actualizar estado
        </button>
      </div>
      {!sites.length && (
        <p className="text-sm text-muted">
          Aún no hay sitios conectados. Al generar una credencial podrás descargar el kit y verificar la
          instalación.
        </p>
      )}
      {sites.map((site) => (
        <SiteCard key={site.siteId} site={site} />
      ))}
    </>
  );
}
