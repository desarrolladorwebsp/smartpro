import { purgeAnalyticsDetails } from "@/lib/measurement/external/retention";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function GET(request: Request) {
  const key = process.env.CRON_SECRET;
  if (!key || request.headers.get("authorization") !== "Bearer " + key) return new Response(null, { status: 401 });
  return Response.json({ removed: await purgeAnalyticsDetails() });
}
