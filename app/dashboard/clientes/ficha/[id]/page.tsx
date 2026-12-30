import { ExternalLink, Mail, Phone } from "lucide-react";
import { GeneralNotes } from "@/components/admin/GeneralNotes";
import { panel, heading, ResultCount, PersonIdentity, StatusBadge } from "@/components/admin/TrackingUI";
import { prisma } from "@/lib/db";
import { ClientTracking } from "@/components/admin/ClientTracking";
import { ClientTabs } from "@/components/admin/TrackingPanel";
import { ClientCrmHistory } from "@/components/admin/ClientCrmHistory";
import { ClientAttachments } from "@/components/admin/ClientAttachments";
import { ClientAuthorizations } from "@/components/authorizations/ClientAuthorizations";
import Link from "next/link";
import { ContactButton, DeleteClientButton, EditClientButton } from "@/components/admin/ClientAccountForms";
import { ClientCreationDate } from "@/components/admin/ClientCreationDate";
import { ClientSendpulseConversation } from "@/components/admin/ClientSendpulseConversation";
import { notFound } from "next/navigation";
import { requireAdminSession } from "@/lib/auth";
import { CLIENT_ACQUISITION_ORIGINS } from "@/lib/clients/acquisition-origin";
import { getBusiness } from "@/lib/clients/business-repository";
import { commercialClientId, personName } from "@/lib/clients/commercial-clients";
import { crmArchiveLabel } from "@/lib/clients/crm-archive";
import { listClientNotes, listClients } from "@/lib/clients/repository";
import { CRM_STAGES, getAssignedExecutiveName, getClientStatusLabel } from "@/lib/clients/types";
import { ClientCommercial } from "@/components/admin/ClientCommercial";
import { listSendpulseConversationOptions } from "@/lib/sendpulse/conversation-access";

export const dynamic = "force-dynamic";

function websiteUrl(value: string) {
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : "https://" + value);
    if (!/^[a-z][\w+.-]*:(?!\/\/)/i.test(value) && url.hostname && !url.username && !url.password) return url.href;
  } catch { /* Keep malformed legacy addresses as plain text. */ }
}

export default async function BusinessDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requireAdminSession();
  const { id } = await params;
  const business = await getBusiness(id);
  if (!business || business.deletedAt) notFound();
  const [contacts, notes, sendpulseOptions, owner] = await Promise.all([
    listClients({ businessId: id }),
    listClientNotes("", id),
    listSendpulseConversationOptions(id, session),
    business.responsibleId ? prisma?.user.findUnique({
      where: { id: business.responsibleId }, select: { firstName: true, lastName: true, email: true },
    }) : null,
  ]);
  const contactById = new Map(contacts.map((contact) => [contact.id, personName(contact)]));
  const assignees = new Map(contacts.flatMap(({ assignedExecutive: person }) =>
    person ? [[person.id, getAssignedExecutiveName(person)] as const] : []));
  const executives = [...assignees.values()];
  const clientKey = commercialClientId("", id);
  const executive = owner ? [owner.firstName, owner.lastName].filter(Boolean).join(" ") || owner.email : executives.join(", ");
  const stage = crmArchiveLabel(business.crmArchiveState) ?? CRM_STAGES.find(({ id }) => id === business.crmStage)?.label;
  const site = business.website?.trim();
  const href = site && websiteUrl(site);
  const icon = "grid size-9 place-items-center rounded-lg text-primary hover:bg-violet-50";
  const fields = [
    ["RUT", business.rut],
    ["Sitio web", href ? <a key="site" href={href} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">{site} <ExternalLink className="inline" size={14}/></a> : site],
    ["Dirección", business.address],
    [owner ? "Ejecutivo asignado" : "Ejecutivos de contacto", owner ? <PersonIdentity key="owner" userId={business.responsibleId} size="large" name={executive}/>
      : executives.length > 0 && <div key="owners" className="space-y-1">{[...assignees].map(([userId,name]) => <PersonIdentity key={userId} userId={userId}
        size="large" name={name}/>)}</div>],
    ["Origen", business.origin && CLIENT_ACQUISITION_ORIGINS[business.origin]],
    ["Cliente desde", <ClientCreationDate key="created" createdAt={business.createdAt}/>],
  ] as const;
  const extraTabs = (["cotizaciones", "ventas"] as const).map(section => ({
    key: section, name: section === "ventas" ? "Ventas" : "Cotizaciones",
    content: <ClientCommercial key={section} section={section} clientKey={clientKey} businessId={id} />,
  }));
  return (
    <main className="space-y-5">
      <ClientTabs title={business.name} extraTabs={extraTabs} tracking={<ClientTracking clientKey={commercialClientId("", id)} session={session} />}>
      <div className="@container min-w-0 space-y-4">
        <section className={panel + " px-4"}>
          <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border py-4">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className={heading}>Datos generales</h2>
              <StatusBadge label={getClientStatusLabel(business.status)}/>
              {stage && <span className="text-[13px] text-muted first-letter:uppercase">Etapa · {stage}</span>}
            </div>
            <div className="flex flex-wrap gap-2">
              <EditClientButton account={{ ...business, rut: business.rut ?? "" }} />
              <DeleteClientButton id={business.id} kind="business" name={business.name} />
            </div>
          </header>
          <dl className="grid gap-x-5 gap-y-4 py-4 @md:grid-cols-2 @3xl:grid-cols-3">
            {fields.map(([label, value]) => <div key={label} className="min-w-0 space-y-1">
              <dt className="text-[13px] text-muted">{label}</dt>
              <dd className="text-sm font-semibold wrap-anywhere">{value || "Sin registrar"}</dd>
            </div>)}
          </dl>
          {owner && executives.some(name => name !== executive) && <p className="pb-3 text-sm text-muted">Ejecutivos de contacto · {executives.join(", ")}</p>}
          {business.notes && <p className="border-t border-border py-3 text-sm whitespace-pre-wrap wrap-anywhere">{business.notes}</p>}
        </section>
        <div className="grid gap-4 @3xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          <section className={panel + " p-4"}>
            <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
              <h2 className={heading}>Contactos <ResultCount count={contacts.length}/></h2>
              <ContactButton accountId={id}/>
            </header>
            {!contacts.length && <p className="pt-4 text-sm text-muted">Sin contactos asociados.</p>}
            <ul className="max-h-64 divide-y divide-border overflow-y-auto">
              {contacts.map(contact => {
                const name = personName(contact) || "Contacto sin nombre";
                return <li key={contact.id} className="flex flex-wrap items-center gap-2 py-3 text-sm">
                  <PersonIdentity name={name} size="large" className="min-w-32 flex-1" subtitle={<>
                    {contact.jobTitle}
                    {(!contact.contactFirstName || !contact.contactLastName || !contact.phone) && <span className="block text-xs text-amber-800">Completa los datos del contacto para cotizar o registrar una venta nueva.</span>}
                  </>}>
                    <Link className="font-bold hover:text-primary" href={`/dashboard/clientes/${contact.id}`}>{name}</Link>
                  </PersonIdentity>
                  <div className="ml-auto flex items-center">
                    {contact.email && <a href={"mailto:" + contact.email} title={contact.email} aria-label={"Enviar correo a " + name} className={icon}><Mail size={17}/></a>}
                    {contact.phone && <a href={"tel:" + contact.phone.replace(/[^+0-9]/g, "")} title={contact.phone} aria-label={"Llamar a " + name} className={icon}><Phone size={16}/></a>}
                    <ContactButton accountId={id} contact={contact}/>
                  </div>
                </li>;
              })}
            </ul>
          </section>
          <GeneralNotes accountId={id} email={session.email} notes={notes.map(note => ({ ...note, contact: note.clientId ? contactById.get(note.clientId) : undefined }))}/>
        </div>
        <div className={panel + " divide-y divide-border"}>
          <ClientAttachments key={id} clientKey={commercialClientId("", id)} collapsible/>
        </div>
        <ClientSendpulseConversation key={id} accountId={id} options={sendpulseOptions} />
        <ClientAuthorizations clientKey={commercialClientId("", id)} session={session} />
        <ClientCrmHistory accountId={id} />
      </div>
      </ClientTabs>
    </main>
  );
}
