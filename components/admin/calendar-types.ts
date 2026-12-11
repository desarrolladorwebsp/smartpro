import type { CalendarInvitationDelivery } from "@prisma/client";
import type { CalendarNotificationTargets } from "@/lib/calendar-notification-targets";
import type { ClientServiceInterest } from "@/lib/clients/service-interests";

export const CALENDAR_MEETING_REASON_MAX_LENGTH = 1_000;

export type CalendarClient = {
  id: string;
  name: string;
  serviceInterests?: ClientServiceInterest[];
  contacts: { id: string; name: string; email: string }[];
};

export type CalendarParticipant = { id: string; name: string };

export type CalendarLink = { clientKey: string | null; contactId: string | null };
type CalendarRecipients = { notificationTargets?: CalendarNotificationTargets };
export type CalendarReminder = CalendarLink & CalendarRecipients & { id: string; date: string; time: string | null; note: string };
export type CalendarZoomMeeting = CalendarLink & CalendarRecipients & {
  id: string;
  date: string;
  time: string;
  title: string;
  reason?: string | null;
  duration: number;
  joinUrl: string;
  agencyIds?: string[];
  readOnly?: boolean;
  clientInvitationStatus?: CalendarInvitationDelivery | null;
  clientInvitationFailure?: string | null;
};

export type CalendarActivity = CalendarReminder | CalendarZoomMeeting;
