import { Suspense } from "react";
import type { Prisma } from "@prisma/client";
import { DashboardCalendar } from "@/components/admin/DashboardCalendar";
import { listBusinesses } from "@/lib/clients/business-repository";
import { listClients } from "@/lib/clients/repository";
import { listCommercialClients, personName } from "@/lib/clients/commercial-clients";
import { zoomCalendarConfig } from "@/lib/zoom-calendar";
import { googleMeetCalendarConfig } from "@/lib/google-meet-calendar";
import { prisma } from "@/lib/db";
import { requireAdminSession } from "@/lib/auth";
import { calendarToday, parseCalendarDate } from "@/lib/calendar-slots";
import { listAssignableExecutives } from "@/lib/executives/repository";
import { readCalendarNotificationTargets } from "@/lib/calendar-notification-targets";
import { listCollectionDues } from "@/lib/sales/collection-repository";
import { listWorkActivityAgencies } from "@/lib/work-activities/repository";

type CalendarPageProps = { searchParams: Promise<{
  cliente?: string | string[]; reuniones?: string | string[];
  fecha?: string | string[]; reunion?: string | string[]; nuevaReunion?: string | string[];
}> };

async function CalendarContent({ searchParams }: CalendarPageProps) {
  const session = await requireAdminSession();
  const db = prisma;
  if (!db) throw new Error("Base de datos no disponible.");
  const { cliente, reuniones, fecha, reunion, nuevaReunion } = await searchParams;
  const ownerEmail = session.email.toLowerCase();
  const meetingScope = session.role === "ADMIN" ? (reuniones === "todas" ? "all" : "mine") : undefined;
  const executivesRequest = listAssignableExecutives();
  const zoomMeetingsRequest = async () => {
    const participantId = meetingScope === "mine"
      ? (await executivesRequest).find(({ email }) => email.toLowerCase() === ownerEmail)?.id
      : undefined;
    const where: Prisma.CalendarZoomMeetingWhereInput = { deletedAt: null, joinUrl: { not: null } };
    if (participantId) {
      where.OR = [{ ownerEmail }, { notificationTargets: { path: "$.participantIds", array_contains: [participantId] } }];
    } else if (meetingScope !== "all") {
      where.ownerEmail = ownerEmail;
    }
    return db.calendarZoomMeeting.findMany({
      where,
      orderBy: [{ date: "asc" }, { time: "asc" }],
      select: {
        id: true, ownerEmail: true, date: true, time: true, title: true, reason: true, duration: true, joinUrl: true, clientKey: true, contactId: true,
        clientInvitationStatus: true, clientInvitationFailure: true, clientInvitationEmail: true, notificationTargets: true,
        agencies: { select: { agencyId: true } },
      },
    });
  };
  const [records, businesses, reminders, zoomMeetings, executives, collectionDues, agencies] = await Promise.all([
    listClients(),
    listBusinesses(),
    db.calendarReminder.findMany({
      where: { ownerEmail },
      orderBy: [{ date: "asc" }, { createdAt: "asc" }],
      select: { id: true, date: true, time: true, note: true, clientKey: true, contactId: true, notificationTargets: true },
    }),
    zoomMeetingsRequest(),
    executivesRequest,
    listCollectionDues(session),
    listWorkActivityAgencies(),
  ]);
  const participants = executives.map(({ id, firstName, lastName }) => ({
    id, name: [firstName, lastName].filter(Boolean).join(" "),
  }));
  const clients = listCommercialClients(records, businesses).map(({ id, name, contacts, serviceInterests }) => ({
    id, name, serviceInterests,
    contacts: contacts.map((contact) => ({ id: contact.id, name: personName(contact) || "Contacto sin nombre", email: contact.email })),
  }));
  const initialClientKey = clients.find((client) => client.id === cliente)?.id ?? "";
  const meetingToEdit = typeof reunion === "string" ? zoomMeetings.find(({ id, ownerEmail: organizer }) =>
    id === reunion && organizer.toLowerCase() === ownerEmail) : undefined;
  const requestedDate = parseCalendarDate(fecha)?.toISOString().slice(0, 10);
  const initialDate = meetingToEdit?.date.toISOString().slice(0, 10) ?? requestedDate;
  const openNewMeeting = nuevaReunion === "1";
  return <DashboardCalendar key={JSON.stringify([initialClientKey, initialDate, meetingToEdit?.id, openNewMeeting])}
    initialClientKey={initialClientKey} initialToday={calendarToday()} initialDate={initialDate}
    initialMeetingId={meetingToEdit?.id} openNewMeeting={openNewMeeting} zoomConfigured={Boolean(zoomCalendarConfig())} meetConfigured={Boolean(googleMeetCalendarConfig())} clients={clients} participants={participants}
    meetingScope={meetingScope} agencies={agencies}
    collectionDues={initialClientKey ? collectionDues.filter(({ clientKey }) => clientKey === initialClientKey) : collectionDues}
    initialMeetings={zoomMeetings.flatMap(({ ownerEmail: organizer, clientInvitationEmail, notificationTargets, clientInvitationFailure, agencies: meetingAgencies, ...meeting }) => {
      if (!meeting.joinUrl) return [];
      const isOwner = organizer.toLowerCase() === ownerEmail;
      return [{ ...meeting, joinUrl: meeting.joinUrl, date: meeting.date.toISOString().slice(0, 10), readOnly: !isOwner,
        agencyIds: meetingAgencies.map(({ agencyId }) => agencyId),
        clientInvitationFailure: isOwner ? clientInvitationFailure : undefined,
        notificationTargets: isOwner ? readCalendarNotificationTargets(notificationTargets, clientInvitationEmail) : undefined }];
    })}
    initialReminders={reminders.map((reminder) => ({ ...reminder, date: reminder.date.toISOString().slice(0, 10),
      notificationTargets: readCalendarNotificationTargets(reminder.notificationTargets) }))} />;
}

export default function CalendarPage({ searchParams }: CalendarPageProps) {
  return (
    <div className="min-w-0 space-y-5">
      <Suspense fallback={<p role="status" className="text-sm text-muted">Cargando calendario…</p>}>
        <CalendarContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
