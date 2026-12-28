import { meetingLinkLabel } from "./meeting-platform";
import type { CalendarLink, CalendarActivity } from "@/components/admin/calendar-types";
import type { PrismaClient } from "@prisma/client";
import { getAppUrl } from "./app-url";
import { parseCommercialClientId } from "./clients/commercial-clients";
import { listAssignableExecutives } from "./executives/repository";
import { renderCorporateEmail } from "./email/template";
import { sendEmail, type SendEmailInput } from "./email/resend";
import { buildZoomInvitationEmail } from "./email/zoom-invitation";

export type NotificationStatus = "sent" | "failed";
export type ActivityNotices = { client?: NotificationStatus; internal?: NotificationStatus };
export type NotificationPlan = Awaited<ReturnType<typeof planCalendarNotifications>>;

const meetingCopy = "contacto@smartpro.cl";
const dateFormat = new Intl.DateTimeFormat("es-CL", { dateStyle: "full", timeZone: "UTC" });
const validEmail = /^[^\s@,<>;]+@[^\s@,<>;]+\.[^\s@,<>;]+$/;

export class CalendarInputError extends Error {}

export async function planCalendarNotifications(
  db: PrismaClient,
  form: FormData,
  link: CalendarLink,
  zoom: boolean,
  savedEmail = "",
) {
  const wantsClient = form.get("sendInvitation") === "on";
  const wantsParticipants = form.get("notifyParticipants") === "on";
  const participantIds = [...new Set(form.getAll("participantIds"))];
  if (participantIds.length > 49 || participantIds.some((id) => typeof id !== "string" || !id || id.length > 191)) {
    throw new CalendarInputError("Revisa los participantes seleccionados.");
  }
  const ids = (participantIds as string[]).sort();
  const participants = ids.length ? (await listAssignableExecutives()).filter(({ id }) => ids.includes(id)) : [];
  if (participants.length !== ids.length) {
    throw new CalendarInputError("Algún participante ya no está disponible. Revisa la selección.");
  }
  const linked = link.clientKey && parseCommercialClientId(link.clientKey);
  const contactId = link.contactId || (linked && linked.kind === "person" ? linked.id : null);
  const useContactEmail = !savedEmail && !wantsClient;
  const contact = contactId && (useContactEmail || (zoom && wantsParticipants))
    ? await db.client.findUnique({ where: { id: contactId, deletedAt: null }, select: { email: true } }) : null;
  const contactEmail = contact?.email?.trim().toLowerCase() ?? "";
  const recipient = form.get("invitationEmail");
  const defaultClientEmail = useContactEmail ? contactEmail : savedEmail;
  const clientEmail = (wantsClient && typeof recipient === "string" ? recipient : defaultClientEmail).trim().toLowerCase();
  const clientEmails = new Set([clientEmail, contactEmail, savedEmail.trim().toLowerCase()]);
  if (wantsClient && (clientEmail.length > 254 || !validEmail.test(clientEmail))) {
    throw new CalendarInputError("Escribe un correo válido para el cliente.");
  }
  const executiveEmails = wantsParticipants ? participants.map(({ email }) => email.trim().toLowerCase()).filter(Boolean) : [];
  const copy = wantsParticipants && zoom ? meetingCopy : "";
  if (wantsParticipants && !copy && executiveEmails.length === 0) {
    throw new CalendarInputError("Selecciona al menos un participante para notificar.");
  }
  return { targets: { clientEmail, participantIds: ids }, recipient: wantsClient ? clientEmail : "", copy, executiveEmails, clientEmails };
}

async function sendCalendarEmail(input: SendEmailInput): Promise<NotificationStatus> {
  try {
    return (await sendEmail(input)).delivered ? "sent" : "failed";
  } catch {
    return "failed";
  }
}

export async function sendInternalCalendarEmails(
  plan: NotificationPlan,
  buildEmail: (reason?: string) => Omit<SendEmailInput, "to" | "bcc">,
  reason?: string | null,
) {
  const internal = new Set([...(plan.copy ? [plan.copy] : []), ...plan.executiveEmails]);
  const clientAlsoInternal = internal.delete(plan.recipient);
  // Generic copies and addresses associated with the recipient only receive shared details.
  const executives = reason ? [...internal].filter((email) => email !== plan.copy && !plan.clientEmails.has(email)) : [];
  for (const email of executives) internal.delete(email);

  async function deliver(recipients: string[], internalReason?: string) {
    const [to, ...bcc] = recipients;
    if (!to) return undefined;
    try {
      return await sendCalendarEmail({ ...buildEmail(internalReason), to, bcc: bcc.length ? bcc : undefined });
    } catch {
      return "failed" as const;
    }
  }

  const [generalStatus, executiveStatus] = await Promise.all([deliver([...internal]), deliver(executives, reason ?? undefined)]);
  const status: NotificationStatus | undefined = generalStatus === "failed" || executiveStatus === "failed"
    ? "failed" : generalStatus ?? executiveStatus;
  return { status, clientAlsoInternal };
}

function buildActivityEmail(
  activity: CalendarActivity, change: "created" | "updated" | "deleted", internal: boolean, reason?: string,
) {
  if ("joinUrl" in activity && change === "updated") return buildZoomInvitationEmail(activity, getAppUrl(), true, reason);
  const label = "joinUrl" in activity ? "Reunión de " + meetingLinkLabel(activity.joinUrl) : "Recordatorio";
  const status = change === "deleted" ? ("joinUrl" in activity ? "cancelada" : "cancelado") :
    change === "updated" ? "actualizado" : "agendado";
  const title = `${label} ${status}`;
  const details = [{ label: "Fecha", value: dateFormat.format(new Date(activity.date + "T00:00:00Z")) }];
  if (activity.time) details.push({ label: "Hora de Chile", value: activity.time });
  if ("joinUrl" in activity && reason) details.push({ label: "Motivo interno", value: reason });
  const subject = `${title} · SmartPro`;
  return {
    subject,
    ...renderCorporateEmail({
      appUrl: getAppUrl(), title: subject, heading: title, greeting: "Hola,", details,
      highlight: "joinUrl" in activity ? { label: "Reunión", value: activity.title }
        : internal ? { label: "Nota", value: activity.note } : undefined,
      intro: change === "deleted"
        ? "La actividad quedó cancelada. Si la guardaste en tu calendario personal, puedes quitarla allí."
        : "Te compartimos los datos de la actividad.",
    }),
  };
}

export async function notifyCalendarActivity(
  activity: CalendarActivity,
  change: "created" | "updated" | "deleted",
  plan: NotificationPlan,
  options: { notifyClient?: boolean } = {},
): Promise<ActivityNotices> {
  async function deliverClient() {
    if (!plan.recipient || options.notifyClient === false) return undefined;
    try {
      return await sendCalendarEmail({ ...buildActivityEmail(activity, change, false), to: plan.recipient });
    } catch {
      return "failed" as const;
    }
  }
  const [clientStatus, internal] = await Promise.all([
    deliverClient(),
    sendInternalCalendarEmails(plan, (reason) => buildActivityEmail(activity, change, true, reason),
      "joinUrl" in activity ? activity.reason : undefined),
  ]);
  return { client: clientStatus, internal: internal.status ?? (internal.clientAlsoInternal ? clientStatus : undefined) };
}
