import type { Metadata } from "next";
import { ProjectDeliveryReceipt } from "@/components/project-deliveries/ProjectDeliveryReceipt";

export const metadata: Metadata = {
  title: "Recepción de servicios",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function ProjectDeliveryPage() {
  return <ProjectDeliveryReceipt />;
}
