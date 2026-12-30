import { randomUUID } from "node:crypto";
import type { PrismaClient, Prisma } from "@prisma/client";
import sharp from "sharp";
import { getContactWhatsAppUrl } from "../contact/whatsapp";
import type { ExecutiveRole } from "./types";

type Actor = { id: string; role: ExecutiveRole };
export class ProfileError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

const active = { status: "ACTIVE", deletedAt: null, role: { in: ["ADMIN", "EXECUTIVE"] } } satisfies Prisma.UserWhereInput;
const deny = () => new ProfileError("No puedes editar este perfil.", 403);

export async function directory(db: PrismaClient) {
  const rows = await db.staffProfile.findMany({
    where: { user: active, OR: [{ photoVersion: { not: null } }, { shareBirthday: true }] },
    select: { userId: true, photoVersion: true, birthday: true, shareBirthday: true },
  });
  return {
    photos: Object.fromEntries(rows.flatMap(p => p.photoVersion ? [[p.userId, p.photoVersion]] : [])) as Record<string,string>,
    birthdays: rows.flatMap(p => p.shareBirthday && p.birthday ? [{ id: p.userId, day: p.birthday }] : []),
  };
}

export async function readPhoto(db: PrismaClient, id: string, version: string) {
  if (!id || id.length > 191 || version.length !== 36) return null;
  const row = await db.staffProfile.findFirst({
    where: { userId: id, photoVersion: version, user: active }, select: { photo: true },
  });
  return row?.photo ?? null;
}

export async function readProfile(db: PrismaClient, actor: Actor, id: string) {
  const own = actor.id === id;
  if (!id || id.length > 191 || (!own && actor.role !== "ADMIN")) throw deny();
  const row = await db.user.findFirst({
    where: { ...active, id, ...(!own && { role: "EXECUTIVE" as const }) },
    select: { id: true, firstName: true, lastName: true, phone: true, email: true, role: true,
      staffProfile: { select: { version: true, photoVersion: true, birthday: true, shareBirthday: true } } },
  });
  if (!row) throw deny();
  const { staffProfile: profile, ...user } = row;
  return { ...user, role: row.role as ExecutiveRole, own, version: profile?.version ?? 0,
    photoVersion: profile?.photoVersion ?? null,
    ...(own && { birthday: profile?.birthday ?? "", shareBirthday: profile?.shareBirthday ?? false }) };
}

export type EditableProfile = Awaited<ReturnType<typeof readProfile>>;

function text(data: FormData, key: string) {
  const value = data.get(key);
  if (typeof value !== "string") throw new ProfileError("Revisa los campos del formulario.");
  return value.trim().replace(/\s+/g, " ");
}

function validBirthday(date: string) {
  if (!/^\d{2}-\d{2}$/.test(date)) return false;
  const [month, day] = date.split("-").map(Number);
  return month >= 1 && month <= 12 && day >= 1 && day <= new Date(Date.UTC(2000, month, 0)).getUTCDate();
}

async function processPhoto(file: FormDataEntryValue) {
  const error = new ProfileError("Usa una foto JPG, PNG o WebP de hasta 4 MB y 25 megapíxeles.");
  if (typeof file === "string" || file.size > 4_000_000 || !file.size) throw error;
  try {
    const image = sharp(await file.arrayBuffer(), { limitInputPixels: 25_000_000 });
    const meta = await image.metadata();
    if (!["jpeg","png","webp"].includes(meta.format) || (meta.pages ?? 1) > 1) throw error;
    // Re-encode a single square thumbnail without EXIF or location metadata.
    const bytes = await image.rotate().resize(320, 320, { fit: "cover" }).webp({ quality: 82 }).toBuffer();
    return new Uint8Array(bytes);
  } catch { throw error; }
}

export async function updateProfile(db: PrismaClient, actor: Actor, data: FormData) {
  const id = text(data, "id");
  const current = await readProfile(db, actor, id);
  const fields = ["id", "firstName", "lastName", "phone", "version"];
  if (current.own) fields.push("birthday", "shareBirthday", "photo", "removePhoto");
  for (const key of data.keys()) if (!fields.includes(key) || data.getAll(key).length > 1) throw deny();
  const firstName = text(data, "firstName"), lastName = text(data, "lastName");
  if (!firstName || firstName.length > 100 || lastName.length > 100 || /[<>\p{Cc}]/u.test(firstName + lastName)) {
    throw new ProfileError("Revisa el nombre y el apellido. Se admiten hasta 100 caracteres en cada campo.");
  }
  const raw = text(data, "phone");
  const link = getContactWhatsAppUrl(raw);
  if (raw && (!link || raw.length > 32 || (raw.replace(/\D/g, "").startsWith("56") && raw.replace(/\D/g, "").length !== 11))) {
    throw new ProfileError("Ingresa un teléfono válido con código de país o un móvil chileno de 9 dígitos.");
  }
  const phone = link ? "+" + link.split("/").pop() : null;
  const extras: Prisma.StaffProfileUpdateInput = {};
  if (current.own) {
    const day = text(data, "birthday");
    if (day && !validBirthday(day)) throw new ProfileError("Elige un día y un mes válidos.");
    extras.birthday = day || null;
    extras.shareBirthday = !!day && data.get("shareBirthday") === "1";
    const file = data.get("photo");
    if (file !== null && data.has("removePhoto")) throw new ProfileError("Selecciona una sola acción para la foto.");
    if (file !== null) {
      extras.photo = await processPhoto(file);
      extras.photoVersion = randomUUID();
    } else if (data.get("removePhoto") === "1") {
      extras.photo = null;
      extras.photoVersion = null;
    }
  }
  const conflict = new ProfileError("El perfil cambió. Vuelve a abrirlo antes de guardar.", 409);
  if (text(data, "version") !== String(current.version)) throw conflict;
  await db.$transaction(async tx => {
    const updated = await tx.user.updateMany({
      where: { id, role: current.role, status: "ACTIVE", deletedAt: null },
      data: { firstName, lastName: lastName || null, phone },
    });
    if (updated.count !== 1) throw deny();
    if (!current.version) await tx.staffProfile.upsert({ where: { userId: id }, create: { userId: id }, update: {} });
    const changed = await tx.staffProfile.updateMany({
      where: { userId: id, version: current.version }, data: { ...extras, version: { increment: 1 } },
    });
    if (!changed.count) throw conflict;
  });
}
