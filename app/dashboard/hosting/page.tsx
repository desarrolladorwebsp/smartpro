import { HostingDashboard } from "@/components/admin/HostingDashboard";
import { requireAdminSession } from "@/lib/auth";
import { calendarToday } from "@/lib/calendar-slots";
import { listHostingOverview } from "@/lib/hosting/repository";

export default async function HostingPage({ searchParams }: { searchParams: Promise<{ hosting?: string | string[] }> }) {
  const session = await requireAdminSession();
  const [overview, { hosting }] = await Promise.all([listHostingOverview(session), searchParams]);
  const selectedHostingId = overview.hostings.find(({ id }) => id === hosting)?.id ?? null;

  return <HostingDashboard key={selectedHostingId ?? "hosting"} today={calendarToday()} selectedHostingId={selectedHostingId} {...overview} />;
}
