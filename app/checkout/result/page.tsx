import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { receiptCookie, receiptOrder } from "@/lib/measurement/receipt";
import type { Metadata } from "next";

import CheckoutResultClient from "@/components/checkout/CheckoutResultClient";

export const metadata: Metadata = {
  title: "Resultado del pago",
  robots: {
    index: false,
    follow: false,
  },
};

export default async function CheckoutResultPage({ searchParams }: PageProps<"/checkout/result">) {
  const { orderId, status, web } = await searchParams;
  const id = receiptOrder((await cookies()).get(receiptCookie)?.value);
  if (id && orderId === id && typeof status === "string" && /^(approved|pending|cancelled|failed)$/.test(status)) {
    redirect("/checkout/result?status=" + status + "&web=1");
  }
  return <CheckoutResultClient checkoutId={web === "1" ? id : undefined} />;
}
