import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

import { activityConflicts, calendarEventsWithConflicts, canAdjustActivitySchedule, parseActivityTime } from "./calendar";

test("crea, edita, confirma y recupera actividades con sus asignaciones y notas", async () => {
  const connection = process.env.WORK_ACTIVITIES_TEST_DATABASE_URL;
  assert.ok(connection, "Indica WORK_ACTIVITIES_TEST_DATABASE_URL con una base local de prueba migrada.");
  const url = new URL(connection);
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) && /_(qa|test)$/.test(url.pathname),
    "Usa una base local cuyo nombre termine en _qa o _test.");
  process.env.DATABASE_URL = connection;
  process.env.DB_HOST = "";

  const { prisma } = await import("../db");
  const { createMeetingNote, listMeetingNotes } = await import("./meeting-notes");
  const { activityNoteInput, createActivityNote, listActivityNotes } = await import("./notes");
  const { activityArchive, activityReschedule, activityWrite, confirmWorkActivity, listArchivedWorkActivities, listWorkActivityEvents, rescheduleWorkActivity,
    saveWorkActivity, setWorkActivityArchive, setWorkActivityStatus } = await import("./repository");
  assert.ok(prisma);
  const id = randomUUID();
  const otherId = randomUUID();
  const meetingId = randomUUID();
  const parallelMeetingId = randomUUID();
  const businessId = randomUUID();
  const actorEmail = `admin-${businessId}@example.invalid`;
  let legacyId: string | undefined;
  const firstAssignee = randomUUID();
  const secondAssignee = randomUUID();
  const agencyIds = [randomUUID(), randomUUID()].sort();
  const start = "2037-06-06T20:00";
  const end = "2037-06-06T21:00";
  const from = parseActivityTime("2037-06-06T00:00")!;
  const to = parseActivityTime("2037-06-07T00:00")!;
  const active = () => listWorkActivityEvents(from, to);
  const savedItem = { kind: "activity" as const, id, version: null, title: "Grabación de prueba", start, end, pending: true,
    assigneeIds: [firstAssignee, secondAssignee].sort(), agencyIds, typeId: null, clientKey: `business:${businessId}` };

  try {
    await prisma.business.create({ data: { id: businessId, name: "Cliente papelera QA" } });
    await prisma.user.createMany({ data: [firstAssignee, secondAssignee].map((id) => ({
      id, email: `${id}@example.invalid`, firstName: id === firstAssignee ? "Equipo QA" : "Ejecutiva QA", role: "EXECUTIVE",
    })) });
    await prisma.agency.createMany({ data: agencyIds.map((id) => ({ id, brandName: "Agencia QA", offices: "" })) });
    await assert.rejects(saveWorkActivity({ ...savedItem, agencyIds: [] }), /Selecciona al menos una agencia/);
    await assert.rejects(saveWorkActivity({ ...savedItem, agencyIds: [randomUUID()] }), /Selecciona agencias activas/);

    const { event: created } = await saveWorkActivity({ ...savedItem, agencyIds: [...agencyIds, agencyIds[0]] });
    assert.ok(created?.version);
    const meeting = {
      id: meetingId, ownerEmail: `${firstAssignee}@example.invalid`, host: `${meetingId}@example.invalid`,
      date: from, time: "20:30", duration: 30, title: "Reunión de prueba", reason: "Motivo privado",
      joinUrl: "https://zoom.example.invalid/j/123", clientKey: "business:qa-agenda",
      notificationTargets: { participantIds: [secondAssignee] },
    };
    await prisma.calendarZoomMeeting.create({ data: { ...meeting, agencies: { create: [{ agencyId: agencyIds[0] }] } } });
    const ownerEvents = await listWorkActivityEvents(from, to, { email: meeting.ownerEmail, role: "EXECUTIVE" });
    const ownerMeeting = ownerEvents.find((event) => event.id === meetingId);
    assert.equal(ownerMeeting?.clientKey, meeting.clientKey);
    assert.deepEqual(ownerMeeting?.agencyIds, [agencyIds[0]]);
    assert.deepEqual(ownerMeeting.meeting, { joinUrl: meeting.joinUrl, reason: meeting.reason, canEdit: true, canReschedule: true });
    assert.equal(canAdjustActivitySchedule(ownerMeeting), true);
    const adminEvents = await listWorkActivityEvents(from, to, { email: "admin@example.invalid", role: "ADMIN" });
    const adminMeeting = adminEvents.find((event) => event.id === meetingId);
    assert.ok(adminMeeting);
    assert.equal(adminMeeting.meeting?.canEdit, false);
    assert.equal(canAdjustActivitySchedule(adminMeeting), true);
    assert.deepEqual(adminMeeting.agencyIds, [agencyIds[0]]);
    const otherEvents = await listWorkActivityEvents(from, to, { email: "other@example.invalid", role: "EXECUTIVE" });
    const busy = otherEvents.find((event) => event.id === meetingId);
    assert.deepEqual(busy, {
      id: meetingId, kind: "meeting", title: "Horario ocupado",
      start: "2037-06-06T20:30", end, assigneeIds: [secondAssignee, firstAssignee],
    });
    assert.ok(busy);
    assert.equal(canAdjustActivitySchedule(busy), false);
    const visible = calendarEventsWithConflicts(otherEvents, false);
    assert.ok(!visible.some((event) => event.id === meetingId));
    assert.equal(visible.find((event) => event.id === id)?.conflicts?.[0]?.kind, "meeting");
    const viewer = { id: firstAssignee, email: meeting.ownerEmail, role: "EXECUTIVE" as const };
    const otherViewer = { id: secondAssignee, email: `${secondAssignee}@example.invalid`, role: "EXECUTIVE" as const };
    const adminViewer = { ...otherViewer, role: "ADMIN" as const };
    const meetingNoteInput = activityNoteInput.parse({ content: "Preparar el material para Zoom.", requestId: randomUUID() });
    assert.deepEqual(await listMeetingNotes(meetingId, viewer), []);
    const [meetingNote, retriedMeetingNote] = await Promise.all([
      createMeetingNote(meetingId, viewer, meetingNoteInput),
      createMeetingNote(meetingId, viewer, meetingNoteInput),
    ]);
    assert.deepEqual(meetingNote, retriedMeetingNote);
    assert.equal(meetingNote.authorName, "Equipo QA");
    assert.equal(meetingNote.content, meetingNoteInput.content);
    assert.deepEqual(await listMeetingNotes(meetingId, adminViewer), [meetingNote]);
    await assert.rejects(listMeetingNotes(meetingId, otherViewer), { status: 404 });
    await assert.rejects(createMeetingNote(meetingId, otherViewer, meetingNoteInput), { status: 404 });
    const adminNote = await createMeetingNote(meetingId, adminViewer, activityNoteInput.parse({
      content: "Seguimiento interno de la reunión.", requestId: randomUUID(),
    }));
    assert.equal(adminNote.authorName, "Ejecutiva QA");
    assert.deepEqual(await listMeetingNotes(meetingId, viewer), [adminNote, meetingNote]);
    await assert.rejects(createMeetingNote(meetingId, viewer, { ...meetingNoteInput, content: "Otra nota." }), { status: 409 });
    await prisma.calendarZoomMeeting.update({ where: { id: meetingId }, data: {
      status: "cancelled", joinUrl: null, slotReservation: null, agendaVersion: randomUUID(),
    } });
    const cancelledEvents = calendarEventsWithConflicts(await listWorkActivityEvents(from, to, viewer), true);
    assert.equal(cancelledEvents.find((event) => event.id === meetingId)?.status, "cancelled");
    assert.equal(cancelledEvents.find((event) => event.id === id)?.conflicts, undefined);
    await prisma.calendarZoomMeeting.update({ where: { id: meetingId }, data: {
      status: "confirmed", joinUrl: meeting.joinUrl, slotReservation: true,
    } });
    const reactivated = await listWorkActivityEvents(from, to, viewer);
    const zoom = reactivated.find((event) => event.id === meetingId)!;
    assert.deepEqual(await listMeetingNotes(meetingId, viewer), [adminNote, meetingNote]);
    assert.deepEqual(activityConflicts(reactivated, zoom.start, zoom.end, zoom.assigneeIds, meetingId, "meeting")
      .map(({ event }) => event.kind), ["activity"]);

    // A shared Zoom account can schedule simultaneous meetings. Only shared staff create a conflict.
    await prisma.calendarZoomMeeting.update({ where: { id: meetingId }, data: { notificationTargets: { participantIds: [] } } });
    await prisma.calendarZoomMeeting.create({ data: {
      ...meeting, id: parallelMeetingId, ownerEmail: `${secondAssignee}@example.invalid`, notificationTargets: { participantIds: [] },
    } });
    const parallel = (await listWorkActivityEvents(from, to, { ...viewer, role: "ADMIN" }))
      .filter((event) => event.kind === "meeting");
    assert.equal(parallel.length, 2);
    assert.ok(calendarEventsWithConflicts(parallel, true).every(({ conflicts }) => !conflicts));

    assert.deepEqual(created.agencyIds, agencyIds);
    assert.equal(created.pending, true);
    assert.deepEqual((await saveWorkActivity(savedItem)).event, created);
    await assert.rejects(saveWorkActivity({ ...savedItem, agencyIds: [agencyIds[0]] }), /actividad ya fue creada/);
    await saveWorkActivity({ ...savedItem, id: otherId, title: "Otra actividad" });
    assert.deepEqual((await active()).find((event) => event.id === id), created);

    assert.deepEqual(await listActivityNotes(id), []);
    const noteInput = activityNoteInput.parse({ content: "  Preparar material de grabación.\nLlevar micrófono.  ", requestId: randomUUID() });
    const [firstNote, retriedNote] = await Promise.all([
      createActivityNote(id, firstAssignee, noteInput),
      createActivityNote(id, firstAssignee, noteInput),
    ]);
    assert.deepEqual(firstNote, retriedNote);
    assert.equal(firstNote.content, "Preparar material de grabación.\nLlevar micrófono.");
    assert.equal(firstNote.authorName, "Equipo QA");
    assert.match(firstNote.createdAt, /Z$/);
    await assert.rejects(createActivityNote(id, firstAssignee, { ...noteInput, content: "Otro contenido" }), /nueva solicitud/);
    const secondNote = await createActivityNote(id, secondAssignee, { content: "Sala reservada.", requestId: randomUUID() });
    assert.deepEqual(await listActivityNotes(id), [secondNote, firstNote]);
    assert.deepEqual(await listActivityNotes(otherId), []);

    await assert.rejects(saveWorkActivity({ ...savedItem, version: created.version, agencyIds: [] }), /Selecciona al menos una agencia/);
    const { event: edited } = await saveWorkActivity({
      ...savedItem, version: created.version, title: "Grabación actualizada", agencyIds: [agencyIds[1]],
    });
    assert.ok(edited?.version);
    assert.deepEqual(edited.agencyIds, [agencyIds[1]]);
    await assert.rejects(confirmWorkActivity({ action: "confirm", id, version: created.version }), /actividad cambió/);
    const confirmation = { action: "confirm" as const, id, version: edited.version };
    const [confirmed, retry] = await Promise.all([confirmWorkActivity(confirmation), confirmWorkActivity(confirmation)]);
    assert.ok(confirmed.version && confirmed.version > edited.version);
    assert.deepEqual(confirmed, { ...edited, version: confirmed.version, status: "confirmed", pending: false });
    assert.deepEqual(retry, confirmed);
    assert.deepEqual(await listActivityNotes(id), [secondNote, firstNote]);
    await assert.rejects(setWorkActivityArchive({ id, version: edited.version, archived: true }, actorEmail), /actividad cambió/);
    await setWorkActivityArchive({ id, version: confirmed.version, archived: true }, actorEmail);
    const archiveHistory = await prisma.clientCrmHistory.findFirstOrThrow({ where: { accountId: businessId } });
    assert.equal(archiveHistory.event, "CALENDAR_ARCHIVE");
    assert.equal(archiveHistory.actorEmail, actorEmail);
    assert.match(archiveHistory.note, /Grabación actualizada/);

    const remaining = await active();
    assert.ok(remaining.some((event) => event.id === otherId));
    assert.ok(!remaining.some((event) => event.id === id));
    assert.ok(!activityConflicts(remaining, start, end, [firstAssignee]).some(({ event }) => event.id === id));
    const archived = (await listArchivedWorkActivities(from, to)).find((event) => event.id === id);
    assert.ok(archived?.version);
    assert.equal(archived.title, edited.title);
    assert.deepEqual(archived.assigneeIds, savedItem.assigneeIds);
    assert.deepEqual(archived.agencyIds, [agencyIds[1]]);
    await assert.rejects(confirmWorkActivity({ action: "confirm", id, version: archived.version }), /actividad cambió/);
    await assert.rejects(saveWorkActivity({ ...savedItem, version: archived.version }), /actividad cambió/);
    await assert.rejects(listActivityNotes(id), /actividad ya no está disponible/);
    await assert.rejects(createActivityNote(id, firstAssignee, { content: "Una nota en papelera", requestId: randomUUID() }),
      /actividad ya no está disponible/);

    const original = remaining.find((event) => event.id === otherId);
    assert.ok(original?.version);
    const resize = activityReschedule.parse({
      action: "reschedule", id: otherId, version: original.version, start, end: "2037-06-06T23:00", requestId: randomUUID(),
    });
    await assert.rejects(rescheduleWorkActivity({ ...resize, end: start }, firstAssignee), /término debe ser posterior/);
    await assert.rejects(rescheduleWorkActivity(resize, randomUUID()), /sesión de ejecutivo/);
    assert.deepEqual(await listActivityNotes(otherId), []);
    const [resized, resizedRetry] = await Promise.all([
      rescheduleWorkActivity(resize, firstAssignee), rescheduleWorkActivity(resize, firstAssignee),
    ]);
    assert.ok(resized.version && resized.version > original.version);
    assert.deepEqual(resizedRetry, resized);
    assert.deepEqual(resized, { ...original, end: resize.end, version: resized.version });
    const [resizeNote] = await listActivityNotes(otherId);
    assert.equal(resizeNote.authorName, "Equipo QA");
    assert.match(resizeNote.content, /Horario anterior: 06-06-2037 20:00 a 06-06-2037 21:00/);
    assert.match(resizeNote.content, /Nuevo horario: 06-06-2037 20:00 a 06-06-2037 23:00/);
    await assert.rejects(rescheduleWorkActivity({ ...resize, end: "2037-06-06T22:00" }, firstAssignee), /nueva solicitud/);
    const move = { ...resize, start: "2037-06-07T19:00", end: "2037-06-07T22:00", requestId: randomUUID() };
    await assert.rejects(rescheduleWorkActivity(move, secondAssignee), /actividad cambió/);
    const moved = await rescheduleWorkActivity({ ...move, version: resized.version }, secondAssignee);
    assert.ok(moved.version && moved.version > resized.version);
    assert.deepEqual(moved, { ...resized, start: move.start, end: move.end, version: moved.version });
    assert.ok(!(await active()).some((event) => event.id === otherId));
    assert.ok((await listWorkActivityEvents(to, parseActivityTime("2037-06-08T00:00")!)).some((event) => event.id === otherId));
    assert.deepEqual(await rescheduleWorkActivity({ ...move, version: moved.version, requestId: randomUUID() }, secondAssignee), moved);
    const notesAfterMove = await listActivityNotes(otherId);
    assert.equal(notesAfterMove.length, 2);
    assert.match(notesAfterMove[0].content, /Nuevo horario: 07-06-2037 19:00 a 07-06-2037 22:00/);
    assert.deepEqual(notesAfterMove[1], resizeNote);
    await assert.rejects(rescheduleWorkActivity({ ...resize, id, version: archived.version, requestId: randomUUID() }, firstAssignee),
      /actividad ya no está disponible/);

    const manualEdit = {
      ...savedItem, id: otherId, version: moved.version, title: "Entrega reprogramada", assigneeIds: [secondAssignee],
      start: "2037-06-07T18:00", end: "2037-06-07T20:00", agencyIds: [agencyIds[0]],
    };
    await assert.rejects(saveWorkActivity(manualEdit, secondAssignee), /Confirma el cambio de horario/);
    const confirmedEdit = { ...manualEdit, scheduleChangeRequestId: randomUUID() };
    await assert.rejects(saveWorkActivity(confirmedEdit, randomUUID()), /sesión de ejecutivo/);
    await assert.rejects(saveWorkActivity({ ...confirmedEdit, agencyIds: [randomUUID()] }, secondAssignee), /Selecciona agencias activas/);
    const dayAfter = () => listWorkActivityEvents(to, parseActivityTime("2037-06-08T00:00")!);
    assert.deepEqual((await dayAfter()).find((event) => event.id === otherId), moved);
    assert.deepEqual(await listActivityNotes(otherId), notesAfterMove);

    const [manualSaved, manualRetry] = await Promise.all([
      saveWorkActivity(activityWrite.parse(confirmedEdit), secondAssignee),
      saveWorkActivity(activityWrite.parse(confirmedEdit), secondAssignee),
    ]);
    assert.deepEqual(manualRetry, manualSaved);
    assert.ok(manualSaved.event?.version && manualSaved.event.version > moved.version);
    assert.deepEqual(manualSaved.event, {
      ...moved, version: manualSaved.event.version, title: manualEdit.title, start: manualEdit.start, end: manualEdit.end,
      assigneeIds: manualEdit.assigneeIds, agencyIds: manualEdit.agencyIds,
    });
    const [manualNote, ...priorNotes] = await listActivityNotes(otherId);
    assert.equal(manualNote.authorName, "Ejecutiva QA");
    assert.match(manualNote.content, /Horario anterior: 07-06-2037 19:00 a 07-06-2037 22:00/);
    assert.match(manualNote.content, /Nuevo horario: 07-06-2037 18:00 a 07-06-2037 20:00/);
    assert.deepEqual(priorNotes, notesAfterMove);
    await assert.rejects(saveWorkActivity({ ...confirmedEdit, title: "Edición distinta" }, secondAssignee), /actividad cambió/);
    await assert.rejects(saveWorkActivity({ ...confirmedEdit, end: "2037-06-07T21:00" }, secondAssignee), /nueva solicitud/);

    const concurrentVersion = manualSaved.event.version;
    const competingEdits = await Promise.allSettled([
      rescheduleWorkActivity({ ...move, version: concurrentVersion, requestId: randomUUID() }, firstAssignee),
      saveWorkActivity({ ...confirmedEdit, version: concurrentVersion, start: "2037-06-07T17:00",
        scheduleChangeRequestId: randomUUID() }, secondAssignee),
    ]);
    assert.equal(competingEdits.filter((result) => result.status === "fulfilled").length, 1);
    assert.match(String(competingEdits.find((result) => result.status === "rejected")?.reason), /actividad cambió/);
    assert.equal((await listActivityNotes(otherId)).length, 4);

    await setWorkActivityArchive({ id, version: archived.version, archived: false }, actorEmail);
    assert.equal(await prisma.clientCrmHistory.count({ where: { accountId: businessId, event: "CALENDAR_RESTORE" } }), 1);
    const restored = (await active()).find((event) => event.id === id);
    assert.ok(restored?.version && restored.version > archived.version);
    assert.equal(restored.title, edited.title);
    assert.deepEqual(restored.assigneeIds, savedItem.assigneeIds);
    assert.deepEqual(restored.agencyIds, [agencyIds[1]]);
    assert.equal(restored.pending, false);
    assert.deepEqual(await listActivityNotes(id), [secondNote, firstNote]);
    assert.ok(!(await listArchivedWorkActivities(from, to)).some((event) => event.id === id));

    const cancel = { action: "status" as const, id, version: restored.version, status: "cancelled" as const };
    const [cancelled, retriedCancel] = await Promise.all([setWorkActivityStatus(cancel), setWorkActivityStatus(cancel)]);
    assert.equal(cancelled.status, "cancelled");
    assert.deepEqual(retriedCancel, cancelled);
    await assert.rejects(setWorkActivityStatus({ ...cancel, status: "completed" }), /actividad cambió/);
    assert.ok(cancelled.version);
    const completed = await setWorkActivityStatus({ ...cancel, version: cancelled.version, status: "completed" });
    assert.ok(completed.version);
    assert.equal((await active()).find((event) => event.id === id)?.status, "completed");
    const pending = await setWorkActivityStatus({ ...cancel, version: completed.version, status: "pending" });
    assert.equal(pending.status, "pending");
    assert.equal(pending.pending, true);
    assert.equal(pending.start, restored.start);
    assert.equal(pending.end, restored.end);

    const legacy = await prisma.workActivity.create({
      data: { title: "Actividad anterior", startAt: parseActivityTime(start)!, endAt: parseActivityTime(end)!,
        assignments: { create: savedItem.assigneeIds.map((userId) => ({ userId })) } },
    });
    legacyId = legacy.id;
    assert.equal(activityWrite.safeParse({ ...savedItem, id: legacyId }).success, false);
    const { event: legacyEdited } = await saveWorkActivity(activityWrite.parse({
      ...savedItem, id: legacyId, version: legacy.updatedAt.toISOString(), title: "Actividad anterior editada",
      agencyIds: [], pending: undefined,
    }));
    assert.deepEqual(legacyEdited?.agencyIds, []);
    assert.equal(legacyEdited?.pending, false);
    assert.equal(legacyEdited?.status, "confirmed");
    assert.ok(legacyEdited.version);
    await setWorkActivityArchive(activityArchive.parse({ id: legacyId, version: legacyEdited.version, archived: true }), actorEmail);
  } finally {
    await prisma.calendarZoomMeeting.deleteMany({ where: { id: { in: [meetingId, parallelMeetingId] } } });
    await prisma.workActivity.deleteMany({ where: { id: { in: legacyId ? [id, otherId, legacyId] : [id, otherId] } } });
    await prisma.clientCrmHistory.deleteMany({ where: { accountId: businessId } });
    await prisma.business.deleteMany({ where: { id: businessId } });
    await prisma.agency.deleteMany({ where: { id: { in: agencyIds } } });
    await prisma.user.deleteMany({ where: { id: { in: [firstAssignee, secondAssignee] } } });
    await prisma.$disconnect();
  }
});
