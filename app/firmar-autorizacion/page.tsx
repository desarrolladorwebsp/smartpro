import type { Metadata } from "next";
import { SignAuthorization } from "@/components/authorizations/SignAuthorization";

export const metadata: Metadata = {
  title: "Firma de autorización",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function AuthorizationSigningPage() {
  return <SignAuthorization />;
}
