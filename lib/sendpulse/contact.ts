import { createHash, timingSafeEqual } from "node:crypto";
import { clientServiceInterestFromName, parseClientServiceInterests } from "@/lib/clients/service-interests";
import { emailPattern } from "@/lib/clients/validation";
import { parseSendpulseAdId } from "./ad-rules";

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function readText(value: unknown, max: number) {
  if (typeof value !== "string") return "";
  const text = value.trim();
  return /\{\{.*\}\}/.test(text) ? "" : text.slice(0, max);
}

export function matchesWebhookToken(headers: Headers, secret: string) {
  const supplied = headers.get("authorization") ?? headers.get("bearer") ?? "";
  const token = supplied.trim().replace(/^Bearer\s+/i, "");
  return matchesToken(token, secret);
}

export function matchesToken(token: string, secret: string) {
  const hash = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(hash(token), hash(secret));
}

function readServiceRequest(value: unknown) {
  const text = readText(value, 140).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
  const request = /^(?:(?:hola|buen(?:os dias|as tardes|as noches))[,.! ]+)?(?:quiero|quisiera|necesito|me interesa|busco|deseo|podrian|pueden)\s+(?:(?:cotizar|contratar|hacer|crear|desarrollar|administrar)\s+)?(?:un[ao]?\s+)?(.+)$/u.exec(text);
  const name = (request?.[1] ?? text).replace(/[.!?]+$/u, "").trim();
  if (/^(?:(?:una? )?pagina web|(?:un )?sitio web)(?: para .+)?$/u.test(name)) return "WEB_DEVELOPMENT";
  if (/^(?:(?:administracion|gestion|manejo) de )?(?:rrss|redes sociales)(?: para .+)?$/u.test(name)) return "SOCIAL_CONTENT";
  return clientServiceInterestFromName(name);
}

function readRequestDate(value: unknown) {
  const timestamp = typeof value === "string" && /^\d{10,13}$/.test(value) ? Number(value) : value;
  if (typeof timestamp === "string" && !/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(timestamp)) return;
  if (typeof timestamp !== "number" && typeof timestamp !== "string") return;
  const date = new Date(typeof timestamp === "number" && timestamp < 1e12 ? timestamp * 1000 : timestamp);
  if (date.getUTCFullYear() >= 2000 && date.getTime() <= Date.now() + 300_000) return date;
}

export function parseContactAction(value: unknown) {
  const input = asRecord(value);
  const id = readText(input.id, 129);
  if (!id || id.length > 128) return null;
  const adId = parseSendpulseAdId(input.anuncio_id ?? input.adId);
  const adTitle = readText(input.anuncio_nombre ?? input.adTitle, 160).normalize("NFKC");
  const service = input.servicio;
  const selected = parseClientServiceInterests([service])?.[0] ?? readServiceRequest(service);
  const serviceInterests = parseClientServiceInterests(input.serviceInterests) ?? (selected ? [selected] : []);
  const requestedAt = serviceInterests.length ? readRequestDate(input.solicitado_en) : undefined;
  return {
    id,
    name: readText(input.nombre, 160),
    phone: readText(input.telefono, 40),
    ...(adId && { ad: { id: adId, title: adTitle } }),
    ...(serviceInterests.length > 0 && { serviceInterests, requestedAt }),
  };
}

export type ContactAction = NonNullable<ReturnType<typeof parseContactAction>>;

export function parseIncomingContacts(events: unknown[], botId: string): ContactAction[] {
  const contacts = new Map<string, ContactAction>();

  for (const event of events) {
    const { service, title, bot, contact, info, date } = asRecord(event);
    if (service !== "whatsapp" || title !== "incoming_message" || asRecord(bot).id !== botId) continue;

    const message = asRecord(asRecord(asRecord(asRecord(info).message).channel_data).message);
    if (message.type === "system") continue;

    const sender = typeof message.from === "number" && Number.isSafeInteger(message.from)
      ? String(message.from)
      : message.from;
    const subscriber = asRecord(contact);
    const referral = asRecord(message.referral);
    const ad = referral.source_type === "ad" || !referral.source_type ? referral : {};
    const reply = asRecord(message.interactive);
    const selected = asRecord(reply.button_reply ?? reply.list_reply ?? message.button);
    const action = parseContactAction({
      id: subscriber.id,
      nombre: subscriber.name,
      telefono: sender,
      anuncio_id: ad.source_id,
      anuncio_nombre: ad.headline,
      servicio: selected.title ?? selected.text ?? asRecord(message.text).body,
      solicitado_en: message.timestamp ?? date,
    });
    if (!action) continue;
    const previous = contacts.get(action.id);
    if (!previous) {
      contacts.set(action.id, action);
      continue;
    }
    const latestRequest = action.serviceInterests &&
      (!previous.serviceInterests || (action.requestedAt && (!previous.requestedAt || action.requestedAt > previous.requestedAt)));
    contacts.set(action.id, {
      ...previous,
      phone: previous.phone || action.phone,
      name: previous.name || action.name,
      ...(!previous.ad && action.ad && { ad: action.ad }),
      ...(latestRequest && { serviceInterests: action.serviceInterests, requestedAt: action.requestedAt }),
    });
  }
  return [...contacts.values()];
}

function normalizePhone(value: string) {
  if (!/^[+\d().\s-]+$/.test(value)) return "";
  const digits = value.replace(/\D/g, "").replace(/^00/, "");
  if (digits.length < 8 || digits.length > 15) return "";
  const chileanMobile = /^(?:56)?(9\d{8})$/.exec(digits);
  return `+${chileanMobile ? `56${chileanMobile[1]}` : digits}`;
}

export async function fetchContactProfile(id: string, apiKey: string) {
  const url = new URL("https://api.sendpulse.com/whatsapp/contacts/get");
  url.searchParams.set("id", id);
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${apiKey}` },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(4_000),
  });
  if (!response.ok) throw new Error("SendPulse no pudo consultar el contacto.");
  const data = asRecord(asRecord(await response.json()).data);
  const channel = asRecord(data.channel_data);
  const variables = asRecord(data.variables);
  return {
    name: readText(channel.name, 160) || readText(variables["nombre y apellido"], 160),
    phone: readText(channel.phone, 40) || readText(variables.phone, 40),
    email: readText(channel.email, 191) || readText(variables.email, 191) || readText(data.email, 191),
  };
}

export function resolveContact(action: ContactAction, profile?: Awaited<ReturnType<typeof fetchContactProfile>>) {
  const phone = normalizePhone(profile?.phone ?? "") || normalizePhone(action.phone);
  const email = (profile?.email ?? "").toLowerCase();
  const validEmail = emailPattern.test(email) ? email : "";
  if (!phone && !validEmail) return null;

  const name = (profile?.name || action.name || phone || validEmail).replace(/\s+/g, " ");
  const [firstName, ...lastName] = name.split(" ");
  return {
    externalId: action.id, firstName, lastName: lastName.join(" "), phone, email: validEmail,
    ad: action.ad, serviceInterests: action.serviceInterests, requestedAt: action.requestedAt,
  };
}
