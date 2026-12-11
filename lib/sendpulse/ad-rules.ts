import type { ClientServiceInterest } from "@/lib/clients/service-interests";

export type SendpulseAd = { id: string; title: string };

export type SendpulseAdRule = {
  adId: string;
  title: string;
  executiveEmail: string | null;
  serviceInterests: ClientServiceInterest[];
  active: boolean;
};

export function parseSendpulseAdId(value: unknown) {
  const id = typeof value === "number" && Number.isSafeInteger(value) ? String(value) : value;
  return typeof id === "string" && /^\d{8,32}$/.test(id.trim()) ? id.trim() : "";
}
