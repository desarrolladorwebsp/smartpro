import { ActivityCalendar } from "@/components/admin/ActivityCalendar";
import { requireAdminSession } from "@/lib/auth";
import { calendarToday, parseCalendarDate } from "@/lib/calendar-slots";
import { listBusinesses } from "@/lib/clients/business-repository";
import { listCommercialClients } from "@/lib/clients/commercial-clients";
import { listClients } from "@/lib/clients/repository";
import { listAssignableExecutives } from "@/lib/executives/repository";
import { activityCalendarRange, calendarEventsWithConflicts } from "@/lib/work-activities/calendar";
import { listWorkActivityAgencies, listWorkActivityEvents, listWorkActivityTypes } from "@/lib/work-activities/repository";

export default async function ActivitiesPage() {
  const session = await requireAdminSession();
  const today = calendarToday();
  const { from, to } = activityCalendarRange(today, "Semana");
  const [staff, agencies, records, businesses, types, events] = await Promise.all([
    listAssignableExecutives(), listWorkActivityAgencies(), listClients(), listBusinesses(), listWorkActivityTypes(),
    listWorkActivityEvents(parseCalendarDate(from)!, parseCalendarDate(to)!, session),
  ]);
  const executives = staff.map(({ id, firstName, lastName }) => ({ id, name: [firstName, lastName].filter(Boolean).join(" ") }));
  const clients = listCommercialClients(records, businesses).map(({ id, name }) => ({ id, name }));
  return <ActivityCalendar today={today} executives={executives} agencies={agencies} clients={clients} initialTypes={types} initialEvents={calendarEventsWithConflicts(events, true)} />;
}
