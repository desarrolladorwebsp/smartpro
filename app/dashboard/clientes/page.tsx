import { getPrismaClient } from "@/lib/db";
import { Suspense } from "react";
import { listAssignableExecutives } from "@/lib/executives/repository";
import { redirect } from "next/navigation";

import { calendarToday } from "@/lib/calendar-slots";
import { zoomCalendarConfig } from "@/lib/zoom-calendar";
import { googleMeetCalendarConfig } from "@/lib/google-meet-calendar";
import { requireAdminSession } from "@/lib/auth";
import { ClientsDashboard } from "@/components/admin/ClientsDashboard";
import { DashboardDataError } from "@/components/admin/DashboardDataError";
import { ClientsPageSkeleton } from "@/components/admin/dashboard-skeletons";
import { listBusinesses } from "@/lib/clients/business-repository";
import type { BusinessProfile } from "@/lib/clients/business";
import { listClients } from "@/lib/clients/repository";
import { reactivatePausedCrmClients } from "@/lib/clients/crm-archive-repository";
import { listCrmQuoteIndicators } from "@/lib/clients/quote-crm";
import type { ClientRecord } from "@/lib/clients/types";
import { listContactedClientsWithUnsentQuotes } from "@/lib/quotes/repository";
import { loadClientBoardPreferences } from "@/lib/clients/board-preferences-repository";
import { resolveClientBoardPreferences } from "@/lib/clients/board-preferences";
import { listWorkActivityAgencies } from "@/lib/work-activities/repository";
import { listClientZoomMeetings } from "@/lib/clients/zoom-meetings-repository";

export const dynamic = "force-dynamic";

export default function ClientsPage({ searchParams }: { searchParams: Promise<{ empresa?: string }> }) {
  return (
    <Suspense fallback={<ClientsPageSkeleton />}>
      <ClientsPageContent searchParams={searchParams} />
    </Suspense>
  );
}

async function ClientsPageContent({ searchParams }: { searchParams: Promise<{ empresa?: string }> }) {
  const session = await requireAdminSession();
  const now = new Date();

  let clients: ClientRecord[] = [];
  let businesses: BusinessProfile[] = [];
  let executives: Awaited<ReturnType<typeof listAssignableExecutives>> = [];
  let agencies: Awaited<ReturnType<typeof listWorkActivityAgencies>> = [];
  let zoomMeetings: Awaited<ReturnType<typeof listClientZoomMeetings>> = [];
  let quoteIndicators: Awaited<ReturnType<typeof listCrmQuoteIndicators>> = {};
  let contactedWithUnsentQuotes: string[] = [];
  let preferences = resolveClientBoardPreferences(null);
  let loadError = false;

  try {
    await reactivatePausedCrmClients();
    [clients, businesses, executives, quoteIndicators, contactedWithUnsentQuotes, preferences, agencies, zoomMeetings] = await Promise.all([
      listClients(), listBusinesses(), listAssignableExecutives(), listCrmQuoteIndicators(), listContactedClientsWithUnsentQuotes(),
      loadClientBoardPreferences(session.id).catch((error) => {
        console.error("[smartpro:clients:board-preferences]", error);
        return resolveClientBoardPreferences(null);
      }),
      listWorkActivityAgencies(),
      listClientZoomMeetings(session, now).catch((error) => {
        console.error("[smartpro:clients:zoom-meetings]", error);
        return [];
      }),
    ]);
  } catch (error) {
    console.error("[smartpro:dashboard:clientes] Error de conexión a la base de datos", error);
    loadError = true;
  }

  if (loadError) {
    return (
      <DashboardDataError
        icon="clientes"
        eyebrow="Gestión de clientes"
        title="Clientes"
      />
    );
  }

  const { empresa } = await searchParams;
  const businessId = businesses.find(({ id }) => id === empresa)?.id;
  if (businessId) redirect(`/dashboard/clientes/ficha/${encodeURIComponent(businessId)}`);
  const hasPaused = businesses.some((entry) => entry.crmArchiveState === "PAUSED") ||
    clients.some((entry) => !entry.businessId && entry.crmArchiveState === "PAUSED");
  return <ClientsDashboard
    key={session.id}
    userId={session.id}
    pendingWebReviews={session.role === "ADMIN" ? await getPrismaClient()?.contactReview.count({
      where: { state: "PENDING" },
    }).catch(() => undefined) : undefined}
    canManageSendpulseRules={session.role === "ADMIN"}
    initialPreferences={preferences}
    preferenceKey={`smartpro:crm:collapsed:${session.email.trim().toLowerCase()}`}
    hasPaused={hasPaused}
    calendarDate={calendarToday(now)}
    initialNow={now.getTime()}
    zoomMeetings={zoomMeetings}
    zoomConfigured={Boolean(zoomCalendarConfig())} meetConfigured={Boolean(googleMeetCalendarConfig())}
    agencies={agencies}
    initialClients={clients}
    initialBusinesses={businesses}
    quoteIndicators={quoteIndicators}
    contactedWithUnsentQuotes={contactedWithUnsentQuotes}
    assignable={executives.map(({ id, firstName, lastName, email }) => ({ id, firstName, lastName: lastName ?? "", email }))}
  />;
}
