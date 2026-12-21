import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { promisify } from "node:util";

const runProcess = promisify(execFile);
const importBatch = `
  const { prisma } = require("./lib/db");
  const { importSendpulseContact } = require("./lib/sendpulse/import-contact");
  async function run() {
    const results = [];
    for (const contact of JSON.parse(process.argv[1])) {
      results.push(await importSendpulseContact(contact));
    }
    process.stdout.write("\\n" + JSON.stringify(results) + "\\n");
  }
  run().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  }).finally(() => prisma.$disconnect());
`;

test("los webhooks reparten solo altas nuevas y omiten a la ejecutiva suspendida", async () => {
  const connection = process.env.SENDPULSE_TEST_DATABASE_URL;
  assert.ok(connection, "Indica SENDPULSE_TEST_DATABASE_URL con una base local migrada.");
  const url = new URL(connection);
  assert.equal(url.hostname, "127.0.0.1");
  assert.match(url.pathname, /_test$/);
  process.env.DATABASE_URL = connection;
  process.env.DB_HOST = "";
  process.env.SENDPULSE_API_KEY = "";
  process.env.SENDPULSE_WEBHOOK_TOKEN = "token-local-sendpulse";
  process.env.SENDPULSE_INCOMING_TOKEN = "token-local-entrante";
  process.env.SENDPULSE_WHATSAPP_BOT_ID = "bot-local-sendpulse";

  const { prisma } = await import("../db");
  const { POST: flow } = await import("../../app/api/webhooks/sendpulse/route");
  const { POST: incoming } = await import("../../app/api/webhooks/sendpulse/incoming/route");
  assert.ok(prisma);
  const prefix = randomUUID();
  const first = { id: randomUUID(), email: "cgallo@smartpro.cl", firstName: "Ejecutiva uno QA" };
  const second = { id: randomUUID(), email: "iuribe@smartpro.cl", firstName: "Ejecutiva dos QA" };
  const other = { id: randomUUID(), email: `${prefix}@example.test`, firstName: "Otro ejecutivo QA" };
  const people = [first, second, other];
  const phone = (index: number) => `+5690000${String(index).padStart(4, "0")}`;
  const externalId = (index: number) => `${prefix}-${index}`;
  assert.equal(await prisma.sendpulseAssignmentCursor.count(), 0, "La prueba requiere su propio reparto vacío.");

  function fromFlow(index: number, contactPhone = phone(index)) {
    return flow(new Request("http://127.0.0.1/api/webhooks/sendpulse", {
      method: "POST", headers: { Authorization: "Bearer token-local-sendpulse" },
      body: JSON.stringify({ id: externalId(index), nombre: prefix, telefono: contactPhone }),
    }));
  }
  function firstMessage(index: number, message: Record<string, unknown> = {}) {
    return incoming(new Request("http://127.0.0.1/api/webhooks/sendpulse/incoming?key=token-local-entrante", {
      method: "POST", body: JSON.stringify([{
        service: "whatsapp", title: "incoming_message", bot: { id: "bot-local-sendpulse" },
        contact: { id: externalId(index), name: prefix },
        info: { message: { channel_data: { message: { from: phone(index), type: "text", ...message } } } },
      }]),
    }));
  }
  async function expectOwner(index: number, responsibleId: string | null) {
    const association = await prisma!.sendpulseContact.findUniqueOrThrow({
      where: { externalId: externalId(index) }, include: { client: { include: { business: true } } },
    });
    assert.equal(association.client.assignedExecutiveId, responsibleId);
    assert.equal(association.client.business?.responsibleId, responsibleId);
    return association.client;
  }

  const socialAdId = "52885902938327";
  const webAdId = "52876798868527";
  const pendingAdId = "99981999000001";
  const referral = (id: string, name: string) => ({ source_id: id, headline: name, source_type: "ad" });
  const socialAd = referral(socialAdId, "Administración RRSS");
  const websiteAd = referral(webAdId, "Desde 199.990");
  const unknownAd = referral(pendingAdId, "Anuncio pendiente QA");
  const requestText = (body: string, timestamp: number) => ({ text: { body }, timestamp });

  try {
    await prisma.user.createMany({ data: people.map((person) => ({ ...person, role: "EXECUTIVE" })) });
    const account = await prisma.business.create({ data: { name: prefix, responsibleId: other.id } });
    const unassigned = await prisma.business.create({ data: { name: prefix } });
    for (const [index, businessId, assignedExecutiveId] of [
      [10, account.id, other.id], [11, unassigned.id, null],
    ] as const) {
      await prisma.client.create({ data: {
        businessId, assignedExecutiveId, companyName: prefix, contactFirstName: prefix, contactLastName: "", phone: phone(index),
      } });
    }

    assert.equal((await firstMessage(30, { referral: socialAd })).status, 200);
    assert.deepEqual((await expectOwner(30, first.id)).business?.serviceInterests, ["SOCIAL_CONTENT"]);
    assert.equal((await firstMessage(31, { referral: websiteAd })).status, 200);
    assert.deepEqual((await expectOwner(31, second.id)).business?.serviceInterests, ["WEB_DEVELOPMENT"]);
    assert.equal((await firstMessage(32, {
      referral: socialAd, ...requestText("Quiero una página web para mi negocio", 1733841120),
    })).status, 200);
    assert.deepEqual((await expectOwner(32, first.id)).business?.serviceInterests, ["WEB_DEVELOPMENT"]);
    assert.equal((await firstMessage(30, requestText("Necesito una página web", 1733841180))).status, 200);
    assert.equal((await firstMessage(30, requestText("Quiero redes sociales", 1733841060))).status, 200);
    assert.deepEqual((await expectOwner(30, first.id)).business?.serviceInterests, ["WEB_DEVELOPMENT"]);
    assert.equal((await prisma.sendpulseContact.findUniqueOrThrow({ where: { externalId: externalId(30) } })).adId, socialAdId);
    assert.equal((await prisma.sendpulseAssignmentCursor.findUniqueOrThrow({ where: { key: "default" } })).lastExecutiveId, null);

    assert.equal((await fromFlow(1)).status, 200);
    const saved = await expectOwner(1, first.id);
    assert.equal(saved.business?.origin, "SENDPULSE");
    assert.equal(saved.business?.crmStage, "SENDPULSE");
    assert.equal((await fromFlow(1, phone(12))).status, 200);
    assert.equal((await expectOwner(1, first.id)).id, saved.id);
    assert.equal((await fromFlow(10)).status, 200);
    assert.equal((await fromFlow(11)).status, 200);
    assert.ok(saved.businessId);
    const lead = await prisma.sendpulseLead.findUniqueOrThrow({ where: { businessId: saved.businessId } });
    assert.equal(lead.capturedAt.getTime(), saved.createdAt.getTime());
    assert.equal(await prisma.sendpulseLead.count({
      where: { businessId: { in: [account.id, unassigned.id] } },
    }), 0, "Vincular fichas existentes no genera altas");
    await expectOwner(10, other.id);
    await expectOwner(11, null);
    assert.equal((await firstMessage(2)).status, 200);
    await expectOwner(2, second.id);
    assert.equal((await fromFlow(3)).status, 200);
    await expectOwner(3, first.id);
    assert.equal((await firstMessage(33, { referral: unknownAd })).status, 200);
    assert.equal((await firstMessage(34, { referral: unknownAd })).status, 200);
    await expectOwner(33, second.id);
    await expectOwner(34, first.id);
    const pending = await prisma.sendpulseAdRule.findUniqueOrThrow({ where: { adId: pendingAdId } });
    assert.equal(pending.title, "Anuncio pendiente QA");
    assert.equal(pending.active, false);
    assert.equal(pending.executiveEmail, null);

    await prisma.user.update({ where: { id: first.id }, data: { status: "INACTIVE" } });
    assert.equal((await firstMessage(35, { referral: socialAd })).status, 200);
    assert.deepEqual((await expectOwner(35, second.id)).business?.serviceInterests, ["SOCIAL_CONTENT"]);
    await prisma.sendpulseAdRule.update({
      where: { adId: pendingAdId },
      data: { executiveEmail: first.email, active: false, serviceInterests: ["PODCAST"] },
    });
    assert.equal((await firstMessage(36, { referral: unknownAd })).status, 200);
    assert.equal((await expectOwner(36, second.id)).business?.serviceInterests, null);
    for (const index of [4, 5]) {
      assert.equal((await fromFlow(index)).status, 200);
      await expectOwner(index, second.id);
    }
    await prisma.user.update({ where: { id: second.id }, data: { status: "INACTIVE" } });
    assert.equal((await fromFlow(6)).status, 200);
    await expectOwner(6, null);
    await prisma.user.updateMany({ where: { id: { in: [first.id, second.id] } }, data: { status: "ACTIVE" } });
    assert.equal((await firstMessage(7)).status, 200);
    await expectOwner(7, first.id);
    await expectOwner(6, null);

    // Separate processes use independent database connections, as deployed webhook instances do.
    const input = (index: number, phoneIndex = index) => ({
      externalId: externalId(index), firstName: prefix, lastName: "", email: "", phone: phone(phoneIndex),
    });
    const batches = [[input(20), input(21), input(24)], [input(22), input(23), input(25, 24)]];
    const output = await Promise.all(batches.map((batch) =>
      runProcess(process.execPath, ["--import", "tsx", "-e", importBatch, JSON.stringify(batch)]),
    ));
    const results = output.map(({ stdout }) => JSON.parse(stdout.trim().split("\n").at(-1) ?? "null") as string[]);
    assert.deepEqual(results.flat().sort(), ["created", "created", "created", "created", "created", "existing"]);
    const simultaneous = await prisma.sendpulseContact.findMany({
      where: { externalId: { in: batches.flatMap((batch) => batch.map((contact) => contact.externalId)) } },
      include: { client: { include: { business: true } } },
    });
    const unique = [...new Map(simultaneous.map(({ client }) => [client.id, client])).values()];
    assert.equal(unique.length, 5);
    assert.equal(unique.filter(({ business }) => business?.responsibleId === first.id).length, 2);
    assert.equal(unique.filter(({ business }) => business?.responsibleId === second.id).length, 3);
  } finally {
    const contacts = await prisma.clientContact.findMany({
      where: { legacyClient: { contactFirstName: prefix } }, select: { contactId: true },
    });
    const cards = await prisma.business.findMany({ where: { name: prefix }, select: { id: true } });
    await prisma.sendpulseLead.deleteMany({ where: { businessId: { in: cards.map(card => card.id) } } });
    await prisma.client.deleteMany({ where: { contactFirstName: prefix } });
    await prisma.contact.deleteMany({ where: { id: { in: contacts.map(({ contactId }) => contactId) } } });
    await prisma.business.deleteMany({ where: { name: prefix } });
    await prisma.sendpulseAssignmentCursor.deleteMany({ where: { key: "default" } });
    await prisma.user.deleteMany({ where: { id: { in: people.map(({ id }) => id) } } });
    await prisma.sendpulseAdRule.deleteMany({ where: { adId: pendingAdId } });
    await prisma.$disconnect();
  }
});
