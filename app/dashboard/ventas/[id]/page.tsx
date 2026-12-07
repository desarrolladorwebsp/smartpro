import { notFound } from "next/navigation";

import { SaleDetail } from "@/components/admin/SaleDetail";
import { requireAdminSession } from "@/lib/auth";
import { getSaleCollection } from "@/lib/sales/collection-repository";
import { parseSaleDetailView } from "@/lib/sales/detail-view";
import { getSaleById } from "@/lib/sales/repository";

export const dynamic = "force-dynamic";

type SalePageProps = PageProps<"/dashboard/ventas/[id]">;

export default async function SalePage({ params, searchParams }: SalePageProps) {
  const [session, { id }, { abono, cobro, origen, vista }] = await Promise.all([requireAdminSession(), params, searchParams]);
  const [sale, collection] = await Promise.all([getSaleById(id), getSaleCollection(id, session)]);
  if (!sale) notFound();
  const paymentAvailable = collection?.canSchedule && sale.balanceDue > 0 && !sale.archivedAt && sale.status !== "CANCELLED";
  const openPaymentOnLoad = abono === "1" && Boolean(paymentAvailable);
  const openCollectionOnLoad = !openPaymentOnLoad && cobro === "1" && Boolean(paymentAvailable) && !collection?.mode;
  const fromCalendar = origen === "calendario";
  const defaultView = fromCalendar || abono === "1" || cobro === "1" ? "cobros" : "resumen";
  const initialView = openPaymentOnLoad || openCollectionOnLoad ? "cobros" : parseSaleDetailView(vista) ?? defaultView;
  return <SaleDetail key={id} initialSale={sale} initialView={initialView} collection={collection} openPaymentOnLoad={openPaymentOnLoad}
    canManageCollectionReminders={session.role === "ADMIN"}
    openCollectionOnLoad={openCollectionOnLoad} fromCalendar={fromCalendar} />;
}
