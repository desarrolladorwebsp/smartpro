import type { AuthorizationDocument } from "@/lib/authorizations/document";

export function AuthorizationDocumentView({ document, manual = false }: { document: AuthorizationDocument; manual?: boolean }) {
  const { agency } = document;
  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <p className="text-sm font-bold text-primary">{agency.brandName}</p>
        <h2 className="text-2xl font-bold tracking-tight">{document.title}</h2>
        <p className="text-sm text-muted">{[agency.legalName, `RUT ${agency.rut}`, agency.address].filter(Boolean).join(" · ")}</p>
        <p className="break-words text-sm text-muted">{[agency.phone, agency.email, agency.website].filter(Boolean).join(" · ")}</p>
      </div>
      <dl className="grid gap-3 rounded-xl bg-slate-50 p-4 text-sm sm:grid-cols-2">
        <div><dt className="font-semibold">Cliente</dt><dd>{document.clientName}{document.clientRut && ` · RUT ${document.clientRut}`}</dd></div>
        <div><dt className="font-semibold">Proyecto</dt><dd>{document.project}</dd></div>
        <div className="sm:col-span-2"><dt className="font-semibold">Material autorizado</dt><dd className="whitespace-pre-wrap break-words">{document.material}</dd></div>
      </dl>
      <div className="space-y-3 break-words text-sm leading-6">
        {document.terms.map((term) => <p key={term}>{term}</p>)}
      </div>
      <p className="border-t border-border pt-3 text-sm text-muted">
        {manual ? `Firma del cliente · ${document.clientSigner}` : `Firmantes · ${document.clientSigner} y ${document.agencySigner}`}
      </p>
    </div>
  );
}
