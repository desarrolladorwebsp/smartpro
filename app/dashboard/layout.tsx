import { Suspense } from "react";
import type { Metadata } from "next";

import { DashboardHeaderShell } from "@/components/admin/DashboardPageHeader";
import { DashboardSidebar, DashboardSidebarFallback } from "@/components/admin/DashboardSidebar";
import { StaffProfiles } from "@/components/admin/StaffProfiles";
import { directory } from "@/lib/executives/profile";
import { prisma } from "@/lib/db";
import { requireAdminSession } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Dashboard",
  robots: {
    index: false,
    follow: false,
  },
};

async function AuthenticatedPanel({ children }: { children: React.ReactNode }) {
  const session = await requireAdminSession();
  const [user, team] = await Promise.all([
    prisma!.user.findUniqueOrThrow({ where: { id: session.id }, select: { firstName: true, lastName: true } }),
    directory(prisma!),
  ]);
  const name = [user.firstName, user.lastName].filter(Boolean).join(" ") || session.email;
  return <StaffProfiles viewer={{ id: session.id, name, role: session.role }} team={team}>
    <DashboardHeaderShell sidebar={<DashboardSidebar role={session.role} />}>{children}</DashboardHeaderShell>
  </StaffProfiles>;
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="bg-[linear-gradient(180deg,_#f7f7fb_0%,_#eef0fb_100%)] text-foreground">
      <Suspense fallback={<DashboardSidebarFallback />}>
        <AuthenticatedPanel>{children}</AuthenticatedPanel>
      </Suspense>
    </div>
  );
}
