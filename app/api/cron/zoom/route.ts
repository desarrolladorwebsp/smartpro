import { dispatchZoomReminders } from "@/lib/zoom-reminders";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== "Bearer " + secret) {
    return Response.json({ error: "No autorizado" }, { status: 401 });
  }
  const counts = await dispatchZoomReminders();
  return Response.json(counts, { status: counts.failed ? 503 : 200 });
}
