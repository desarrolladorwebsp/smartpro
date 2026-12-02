import Link from "next/link";
import { notFound } from "next/navigation";

import { AuthorizationDashboard } from "@/components/authorizations/AuthorizationDashboard";
import { listAgencyProfiles } from "@/lib/agencies/repository";
import { requireAdminSession } from "@/lib/auth";
import { getAuthorizationForStaff, listAuthorizationClients, listAuthorizationCopyOptions, listAuthorizations, readAuthorizationDocument } from "@/lib/authorizations/repository";

export default async function AuthorizationsPage({ searchParams }: {
  searchParams: Promise<{ cliente?: string; nuevo?: string; documento?: string }>;
}) {
  const session = await requireAdminSession();
  const params = await searchParams;
  const isNew = params.nuevo === "1";
  const [clients, profiles, copyOptions] = await Promise.all([
    listAuthorizationClients(session), listAgencyProfiles(), isNew ? listAuthorizationCopyOptions() : [],
  ]);
  const client = clients.find(({ key }) => key === params.cliente);
  if (params.cliente && !client) notFound();

  const records = await listAuthorizations(client ? [client.key] : clients.map(({ key }) => key));
  const record = records.find(({ id }) => id === params.documento);
  if (params.documento && !record) notFound();
  const selected = record ? await getAuthorizationForStaff(record.id, session) : null;

  return (
    <>
      {client && <Link href="/dashboard/autorizaciones" className="mb-4 inline-block text-sm font-semibold text-primary">Ver todas las autorizaciones</Link>}
      <AuthorizationDashboard key={`${client?.key ?? ""}:${params.nuevo ?? ""}:${record?.id ?? ""}`}
        clientKey={client?.key ?? ""} isNew={isNew} records={records} clients={clients} copyOptions={copyOptions}
        agencies={profiles.filter(({ id, active }) => active && ["smartpro", "smartstudio"].includes(id)).map(({ id, brandName }) => ({ id, name: brandName }))}
        selected={selected ? {
          id: selected.id,
          document: readAuthorizationDocument(selected),
          copyRecipients: Array.isArray(selected.copyRecipients)
            ? selected.copyRecipients.filter((email): email is string => typeof email === "string")
            : [],
        } : null} />
    </>
  );
}
