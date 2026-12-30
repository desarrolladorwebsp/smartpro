import { Suspense } from "react";
import { redirect } from "next/navigation";

import { ApiConnectionsList, type ApiConnectionItem } from "@/components/admin/ApiConnectionsView";
import { DashboardDataError } from "@/components/admin/DashboardDataError";
import { ApiConnectionsPageSkeleton } from "@/components/admin/dashboard-skeletons";
import { requireAdminSession } from "@/lib/auth";
import { listApiClients } from "@/lib/api/v1/repository";
import { inspectApiConnection } from "@/lib/api/v1/site-health";

export const dynamic = "force-dynamic";

export default function ApisPage() {
  return (
    <Suspense fallback={<ApiConnectionsPageSkeleton />}>
      <ApisPageContent />
    </Suspense>
  );
}

async function ApisPageContent() {
  const session = await requireAdminSession();

  if (session.role !== "ADMIN") {
    redirect("/dashboard");
  }

  let items: ApiConnectionItem[];
  try {
    const clients = await listApiClients();
    items = await Promise.all(
      clients.filter(client => !client.scopes.includes("analytics:write")).map(async (client) => ({
        client,
        report: await inspectApiConnection(client),
      })),
    );
  } catch (error) {
    console.error("[smartpro:dashboard:apis]", error);

    return <DashboardDataError icon="apis" eyebrow="Conexiones" title="APIs" />;
  }

  return <ApiConnectionsList items={items} />;
}
