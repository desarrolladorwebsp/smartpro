import { DashboardPageHeader } from "@/components/admin/DashboardPageHeader";
import Link from "next/link";
import { requireAdminRole } from "@/lib/auth";
import { analyticsDb, owners } from "@/lib/measurement/external/connections";
import { ConnectionManager } from "./ConnectionManager";
export const dynamic = "force-dynamic";
export default async function Page({ searchParams }: { searchParams: Promise<{ owner?: string }> }) {
  await requireAdminRole();
  const { owner } = await searchParams;
  const now = new Date().getTime();
  const [clients, connections] = await Promise.all([
    owners(),
    analyticsDb().analyticsConnection.findMany({
      where: owner ? { ownerKey: owner } : undefined,
      include: {
        site: true,
        apiClient: {
          select: {
            status: true,
            secretPreview: true,
            _count: {
              select: {
                requestLogs: { where: { status: { gte: 400 }, createdAt: { gte: new Date(now - 86400000) } } },
              },
            },
          },
        },
      },
      orderBy: { site: { createdAt: "desc" } },
    }),
  ]);
  const name = clients.find((c) => c.key === owner)?.label;
  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-10">
      <DashboardPageHeader icon="analitica" eyebrow="Conexiones" title="Analítica de sitios web" />
      <header>
        <Link
          href={owner ? "/dashboard/apis/analitica" : "/dashboard/apis"}
          className="text-sm font-semibold text-primary"
        >
          ← {owner ? "Todos los sitios" : "APIs"}
        </Link>
        <p className="mt-1 text-sm text-muted">{name || "Todos los clientes"} · Solo administradores</p>
      </header>
      <ConnectionManager
        key={owner || "all"}
        clients={owner ? clients.filter((c) => c.key === owner) : clients}
        owner={owner}
        sites={connections.map(({ siteId, site, goal, retentionMonths, lastEventAt, verifiedAt, apiClient }) => ({
          siteId,
          domain: site.domain,
          name: site.name,
          goal,
          retentionMonths,
          status: apiClient.status,
          rejections: apiClient._count.requestLogs,
          preview: apiClient.secretPreview,
          lastEvent: lastEventAt?.toISOString() ?? null,
          verified: verifiedAt?.toISOString() ?? null,
          stale: !!lastEventAt && now - lastEventAt.getTime() > 86400000,
        }))}
      />
    </div>
  );
}
