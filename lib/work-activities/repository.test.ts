import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

import { activityConflicts, parseActivityTime } from "./calendar";

test("crea, consulta, edita, elimina y recupera solo la actividad elegida", async () => {
  const connection = process.env.WORK_ACTIVITIES_TEST_DATABASE_URL;
  assert.ok(connection, "Indica WORK_ACTIVITIES_TEST_DATABASE_URL con una base local de prueba migrada.");
  const url = new URL(connection);
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) && /_(qa|test)$/.test(url.pathname),
    "Usa una base local cuyo nombre termine en _qa o _test.");
  process.env.DATABASE_URL = connection;
  process.env.DB_HOST = "";

  const { prisma } = await import("../db");
  const { listArchivedWorkActivities, listWorkActivityEvents, saveWorkActivity, setWorkActivityArchive } = await import("./repository");
  assert.ok(prisma);
  const id = randomUUID();
  const otherId = randomUUID();
  const firstAssignee = randomUUID();
  const secondAssignee = randomUUID();
  const start = "2037-06-06T20:00";
  const end = "2037-06-06T21:00";
  const from = parseActivityTime("2037-06-06T00:00")!;
  const to = parseActivityTime("2037-06-07T00:00")!;
  const active = () => listWorkActivityEvents(from, to, false);
  const savedItem = { kind: "activity" as const, id, version: null, title: "Grabación de prueba", start, end,
    assigneeIds: [firstAssignee, secondAssignee].sort(), typeId: null, clientKey: null };

  try {
    await prisma.user.createMany({ data: [firstAssignee, secondAssignee].map((id) => ({
      id, email: `${id}@example.invalid`, firstName: "Equipo QA", role: "EXECUTIVE",
    })) });
    const { event: created } = await saveWorkActivity(savedItem);
    assert.ok(created?.version);
    await saveWorkActivity({ ...savedItem, id: otherId, title: "Otra actividad" });
    assert.deepEqual((await active()).find((event) => event.id === id), created);

    const { event: edited } = await saveWorkActivity({ ...savedItem, version: created.version, title: "Grabación actualizada" });
    assert.ok(edited?.version);
    await assert.rejects(setWorkActivityArchive({ id, version: created.version, archived: true }), /actividad cambió/);
    await setWorkActivityArchive({ id, version: edited.version, archived: true });

    const remaining = await active();
    assert.ok(remaining.some((event) => event.id === otherId));
    assert.ok(!remaining.some((event) => event.id === id));
    assert.ok(!activityConflicts(remaining, start, end, [firstAssignee]).some(({ event }) => event.id === id));
    const archived = (await listArchivedWorkActivities(from, to)).find((event) => event.id === id);
    assert.ok(archived?.version);
    assert.equal(archived.title, edited.title);
    assert.deepEqual(archived.assigneeIds, savedItem.assigneeIds);
    await assert.rejects(saveWorkActivity({ ...savedItem, version: archived.version }), /actividad cambió/);

    await setWorkActivityArchive({ id, version: archived.version, archived: false });
    const restored = (await active()).find((event) => event.id === id);
    assert.ok(restored?.version && restored.version > archived.version);
    assert.equal(restored.title, edited.title);
    assert.deepEqual(restored.assigneeIds, savedItem.assigneeIds);
    assert.ok(!(await listArchivedWorkActivities(from, to)).some((event) => event.id === id));
  } finally {
    await prisma.workActivity.deleteMany({ where: { id: { in: [id, otherId] } } });
    await prisma.user.deleteMany({ where: { id: { in: [firstAssignee, secondAssignee] } } });
    await prisma.$disconnect();
  }
});
