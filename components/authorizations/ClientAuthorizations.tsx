import { Download, Plus } from "lucide-react";
import Link from "next/link";

import type { getCurrentAdminSession } from "@/lib/auth";
import { authorizationStatusLabels } from "@/lib/authorizations/document";
import { listAuthorizations } from "@/lib/authorizations/repository";
import { getClientAttachmentAccess } from "@/lib/clients/attachment-repository";

import { ManualAuthorizationActions } from "./ManualAuthorizationActions";

export async function ClientAuthorizations({ clientKey, session }: {
  clientKey: string;
  session: NonNullable<Awaited<ReturnType<typeof getCurrentAdminSession>>>;
}) {
  if (!await getClientAttachmentAccess(clientKey, session)) return null;
  const records = await listAuthorizations([clientKey]);
  const href = `/dashboard/autorizaciones?cliente=${encodeURIComponent(clientKey)}`;
  return (
    <section id="autorizaciones" className="scroll-mt-24 space-y-3 rounded-2xl border border-border bg-white p-5" aria-labelledby="autorizaciones-titulo">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="autorizaciones-titulo" className="font-semibold">Autorizaciones</h2>
        <Link className="inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-primary" href={`${href}&nuevo=1`}>
          <Plus size={16} aria-hidden="true" /> Nueva autorización
        </Link>
      </div>
      {records.length === 0 && <p className="text-sm text-muted">Sin autorizaciones registradas.</p>}
      <ul className="divide-y divide-border">
        {records.map(({ id, project, agency, status, manual }) => (
          <li key={id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
            <Link href={`${href}&documento=${id}`} className="hover:text-primary">
              <span className="block font-semibold">{project}</span>
              <span className="text-muted">{agency} · {authorizationStatusLabels[status]}</span>
            </Link>
            {status === "signed" && <a href={`/api/autorizaciones/${id}/pdf`} download={manual || undefined}
              className="inline-flex min-h-10 items-center gap-2 font-semibold text-primary">
              <Download size={16} aria-hidden="true" /> Descargar PDF firmado
            </a>}
            {manual && status !== "signed" && status !== "canceled" && <div className="w-full">
              <ManualAuthorizationActions id={id} awaitingEmailSignature={status === "client" || status === "agency"} />
            </div>}
          </li>
        ))}
      </ul>
    </section>
  );
}
