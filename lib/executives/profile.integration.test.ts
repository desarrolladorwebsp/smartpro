import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import sharp from "sharp";
import { prisma } from "../db";
import { directory, readPhoto, readProfile, updateProfile } from "./profile";
import { getContactWhatsAppUrl } from "../contact/whatsapp";

test("Perfiles privados, edición por rol, foto y cumpleaños voluntario", {
  skip: process.env.TEST_LOCAL_PLAN !== "1" || !/^mysql:\/\/[^@]+@127\.0\.0\.1:\d+\/\w+_test$/.test(process.env.DATABASE_URL ?? "") || Boolean(process.env.DB_HOST),
}, async () => {
  assert.ok(prisma);
  const db = prisma;
  const admin = { role: "ADMIN" as const, id: randomUUID() };
  const member = { role: "EXECUTIVE" as const, id: randomUUID() };
  const peer = { role: "EXECUTIVE" as const, id: randomUUID() };
  const users = [admin, member, peer];
  const form = (id: string, version: number, more: Record<string,string> = {}) => {
    const data = new FormData();
    for (const [key, value] of Object.entries({ id, firstName: "Mi", lastName: "Perfil", phone: "9 1234 5678", version: String(version), ...more })) data.append(key, value);
    return data;
  };
  try {
    await db.user.createMany({ data: users.map(u => ({ ...u, firstName: "Perfil", email: u.id + "@example.invalid" })) });
    await assert.rejects(readProfile(db, peer, member.id), { status: 403 });
    await assert.rejects(updateProfile(db, peer, form(member.id, 0)), { status: 403 });
    await assert.rejects(updateProfile(db, member, form(admin.id, 0)), { status: 403 });
    for (const key of ["role","email","passwordHash","status","rut"]) {
      await assert.rejects(updateProfile(db, admin, form(admin.id, 0, { birthday: "", [key]: "nuevo" })), { status: 403 });
    }
    const invalid: Record<string, string>[] = [{ birthday: "02-30" }, { birthday: "2000-10-01" }, { phone: "basura" }, { firstName: " " }];
    for (const bad of invalid) {
      await assert.rejects(updateProfile(db, member, form(member.id, 0, { birthday: "", ...bad })), { status: 400 });
    }
    const fake = form(member.id, 0, { birthday: "" });
    fake.set("photo", new File(["abc"], "test.jpg", { type: "image/jpeg" }));
    await assert.rejects(updateProfile(db, member, fake), { status: 400 });
    const original = await sharp({ create: { width: 400, height: 500, channels: 3, background: "#6039c1" } }).jpeg().withMetadata().toBuffer();
    const mine = form(member.id, 0, { birthday: "02-29" });
    mine.set("photo", new File([new Uint8Array(original)], "test.jpg", { type: "image/jpeg" }));
    await updateProfile(db, member, mine);
    const profile = await readProfile(db, member, member.id);
    assert.equal(profile.birthday, "02-29");
    assert.equal(profile.phone, "+56912345678");
    assert.equal(getContactWhatsAppUrl(profile.phone), "https://wa.me/56912345678");
    assert.equal(profile.email, member.id + "@example.invalid");
    assert.equal((await directory(db)).birthdays.some(b => b.id === member.id), false);
    assert.ok(profile.photoVersion);
    const image = await readPhoto(db, member.id, profile.photoVersion);
    assert.ok(image);
    const meta = await sharp(image).metadata();
    assert.equal(meta.exif, undefined);
    assert.deepEqual([meta.width, meta.height, meta.format], [320, 320, "webp"]);
    const other = await readProfile(db, admin, member.id);
    assert.equal("birthday" in other, false);
    await assert.rejects(updateProfile(db, admin, form(member.id, 1, { removePhoto: "1" })), { status: 403 });
    await assert.rejects(updateProfile(db, admin, form(member.id, 1, { birthday: "12-30" })), { status: 403 });
    await updateProfile(db, admin, form(member.id, 1, { lastName: "Corregido" }));
    assert.equal((await readProfile(db, member, member.id)).birthday, "02-29");
    const result = await Promise.allSettled(["Uno","Dos"].map(firstName =>
      updateProfile(db, member, form(member.id, 2, { firstName, birthday: "02-29", shareBirthday: "1" }))));
    assert.equal(result.filter(r => r.status === "fulfilled").length, 1);
    assert.ok(result.some(r => r.status === "rejected" && r.reason.status === 409));
    assert.equal((await directory(db)).birthdays.find(b => b.id === member.id)?.day, "02-29");
    await updateProfile(db, member, form(member.id, 3, { removePhoto: "1", birthday: "", phone: "" }));
    assert.equal(await readPhoto(db, member.id, profile.photoVersion), null);
    assert.equal((await directory(db)).birthdays.some(b => b.id === member.id), false);
    assert.equal((await readProfile(db, member, member.id)).phone, null);
    await updateProfile(db, admin, form(admin.id, 0, { birthday: "11-30" }));
    assert.equal((await readProfile(db, admin, admin.id)).birthday, "11-30");
    await db.user.update({ where: { id: peer.id }, data: { status: "INACTIVE" } });
    await assert.rejects(readProfile(db, admin, peer.id), { status: 403 });
  } finally {
    await db.user.deleteMany({ where: { id: { in: users.map(u => u.id) } } });
    await db.$disconnect();
  }
});
