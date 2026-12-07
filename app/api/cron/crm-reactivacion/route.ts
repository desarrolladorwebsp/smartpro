import { reactivatePausedCrmClients } from "@/lib/clients/crm-archive-repository";
import { sendProjectDeliveryReminders } from "@/lib/project-deliveries/dispatch";
import { dispatchSaleCollectionReminders } from "@/lib/sales/collection-reminder-delivery";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "No autorizado." }, { status: 401 });
  }
  const [crm, reminders, deliveryReminders] = await Promise.allSettled([
    reactivatePausedCrmClients(),
    dispatchSaleCollectionReminders(),
    sendProjectDeliveryReminders(),
  ]);
  if (reminders.status === "rejected") console.error("[smartpro:collection-reminders] Falló la revisión de cuotas.");
  if (deliveryReminders.status === "rejected") console.error("[smartpro:entregas] Falló la revisión de recordatorios.");
  if (crm.status === "rejected") throw crm.reason;
  return Response.json({
    reactivated: crm.value,
    collectionReminders: reminders.status === "fulfilled" ? reminders.value : { error: true },
    projectDeliveryReminders: deliveryReminders.status === "fulfilled" ? deliveryReminders.value : { error: true },
  });
}
