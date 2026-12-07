"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";

import { DashboardPageHeader } from "./DashboardPageHeader";

export function ApiConnectionsHeader({ title, eyebrow, showBack = false }: { title: string; eyebrow: string; showBack?: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <DashboardPageHeader
      icon="apis"
      title={title}
      eyebrow={eyebrow}
      secondaryAction={showBack ? { label: "Volver", href: "/dashboard/apis", icon: "back", variant: "secondary" } : undefined}
      action={{
        label: pending ? "Comprobando..." : "Comprobar de nuevo",
        icon: "refresh",
        variant: "secondary",
        disabled: pending,
        onClick: () => startTransition(() => router.refresh()),
      }}
    />
  );
}
