import { redirect } from "next/navigation";

import { AgencySettings } from "@/components/admin/AgencySettings";
import { requireAdminSession } from "@/lib/auth";
import { listAgencyProfiles } from "@/lib/agencies/repository";

export const dynamic = "force-dynamic";

export default async function AgenciesPage() {
  const session = await requireAdminSession();
  if (session.role !== "ADMIN") redirect("/dashboard");

  const agencies = await listAgencyProfiles();
  return <AgencySettings initialAgencies={agencies} />;
}
