import { readInternalTasks } from "@/lib/tracking/dashboard";
import { internalOptions } from "@/lib/tracking/repository";
import { ActivityCalendar } from "@/components/admin/ActivityCalendar";
import { requireAdminSession } from "@/lib/auth";
import { readCalendarNotificationTargets } from "@/lib/calendar-notification-targets";
import { calendarToday, parseCalendarDate } from "@/lib/calendar-slots";
import { listBusinesses } from "@/lib/clients/business-repository";
import { listCommercialClients, personName } from "@/lib/clients/commercial-clients";
import { listClients } from "@/lib/clients/repository";
import { prisma } from "@/lib/db";
import { listAssignableExecutives } from "@/lib/executives/repository";
import { listCollectionDues } from "@/lib/sales/collection-repository";
import { activityCalendarRange, calendarEventsWithConflicts } from "@/lib/work-activities/calendar";
import { listWorkActivityAgencies, listWorkActivityEvents, listWorkActivityTypes } from "@/lib/work-activities/repository";
import { zoomCalendarConfig } from "@/lib/zoom-calendar";
import { googleMeetCalendarConfig } from "@/lib/google-meet-calendar";

type CalendarSearch = Record<string, string | string[] | undefined>;

export default async function CalendarPage({ searchParams }: { searchParams: Promise<CalendarSearch> }) {
  const [session, { cliente, fecha, reunion, nuevaReunion, reuniones, publicaciones }] = await Promise.all([requireAdminSession(), searchParams]);
  const db = prisma;
  if (!db) throw new Error("Base de datos no disponible.");
  const today = calendarToday();
  const ownerEmail = session.email.toLowerCase();
  const [tasks, taskOptions, staff, agencies, records, businesses, types, reminders, dues, meetings] = await Promise.all([
    readInternalTasks(db, session),
    internalOptions(db, session),
    listAssignableExecutives(),
    listWorkActivityAgencies(),
    listClients(),
    listBusinesses(),
    listWorkActivityTypes(),
    db.calendarReminder.findMany({ where: { ownerEmail }, orderBy: [{ date: "asc" }, { time: "asc" }] }),
    listCollectionDues(session),
    db.calendarZoomMeeting.findMany({
      where: { ownerEmail, deletedAt: null, joinUrl: { not: null } },
      select: {
        id: true, title: true, date: true, time: true, duration: true, reason: true, joinUrl: true, clientKey: true, contactId: true,
        notificationTargets: true, clientInvitationEmail: true, clientInvitationStatus: true, clientInvitationFailure: true,
        agencies: { select: { agencyId: true } },
      },
    }),
  ]);

  const executives = staff.map(({ id, firstName, lastName }) => ({ id, name: [firstName, lastName].filter(Boolean).join(" ") }));
  const clients = listCommercialClients(records, businesses).map(({ id, name, serviceInterests, contacts }) => ({
    id, name, serviceInterests,
    contacts: contacts.map((contact) => ({ id: contact.id, name: personName(contact) || "Contacto sin nombre", email: contact.email })),
  }));
  const initialClient = clients.find(({ id }) => id === cliente)?.id ?? "";
  const calendarMeetings = meetings.flatMap(({ joinUrl, date, agencies: meetingAgencies, notificationTargets, clientInvitationEmail, ...meeting }) => joinUrl ? [{
    ...meeting, joinUrl, date: date.toISOString().slice(0, 10), agencyIds: meetingAgencies.map(({ agencyId }) => agencyId),
    notificationTargets: readCalendarNotificationTargets(notificationTargets, clientInvitationEmail),
  }] : []);
  const initialMeeting = calendarMeetings.find(({ id }) => id === reunion);
  const initialDate = initialMeeting?.date ?? parseCalendarDate(fecha)?.toISOString().slice(0, 10) ?? today;
  const { from, to } = activityCalendarRange(initialDate, "Semana");
  const events = await listWorkActivityEvents(parseCalendarDate(from)!, parseCalendarDate(to)!, session);

  return <ActivityCalendar key={JSON.stringify([initialDate, initialClient, initialMeeting?.id, nuevaReunion, reuniones, publicaciones])}
    tasks={tasks} taskOptions={taskOptions} today={today} initialDate={initialDate} initialClient={initialClient} initialMeeting={initialMeeting}
    openNewMeeting={nuevaReunion === "1"} executives={executives} agencies={agencies} clients={clients}
    initialTypes={types} initialEvents={calendarEventsWithConflicts(events, true)}
    zoomConfigured={Boolean(zoomCalendarConfig())} meetConfigured={Boolean(googleMeetCalendarConfig())} meetings={calendarMeetings} collectionDues={dues}
    showCollectionExecutive={session.role === "ADMIN"} executiveId={session.id} initiallyOnlyMyMeetings={reuniones === "mias"}
    reminders={reminders.map(({ id, date, time, note, clientKey, contactId, notificationTargets }) => ({
      id, date: date.toISOString().slice(0, 10), time, note, clientKey, contactId,
      notificationTargets: readCalendarNotificationTargets(notificationTargets),
    }))} />;
}
