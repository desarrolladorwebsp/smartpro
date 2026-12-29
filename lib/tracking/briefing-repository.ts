import { meetingLinkLabel } from "../meeting-platform";
import { auditTasks, briefSnapshot, diff, recordActions, validOrigin } from "./audit";
import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import { readCalendarNotificationTargets } from "../calendar-notification-targets";
import { prepareClientAttachment } from "../clients/attachment-repository";
import { parseCommercialClientId } from "../clients/commercial-clients";
import { clientProjectAccess, webLink } from "./material-repository";
import { materialEndpoint } from "./materials";
import { staff, taskRow } from "./repository";
import { modalities, meetingStates, type BriefLibrary, type MeetingState } from "./briefings";
import { parseActivityTime } from "../work-activities/calendar";

type Actor = { id: string; email: string; role: "ADMIN" | "EXECUTIVE" };
type Db = Prisma.TransactionClient;
export class BriefError extends Error {}
const denied = "Reunión no disponible para esta cuenta.";
const stale = "La reunión cambió. Actualiza la ficha antes de guardar.";
const id = z.string().min(1).max(191);
const optional = z.union([id, z.literal("")]);
const ids = z.array(id).max(100).transform(values => [...new Set(values)]);
const date = z.iso.date().refine(v => v >= "1000-01-01" && v < "9999-12-31");
const note = z.string().trim().max(12000);
const minutesSchema = z.object({
  objective: note, summary: note, agreements: note, requirements: note, pending: note,
  contacts: ids, guests: z.string().trim().max(1500), recording: webLink,
  commitments: z.array(z.object({
    id: z.uuid(), action: z.string().trim().min(1).max(180), owner: z.string().trim().min(1).max(160),
    due: date, done: z.boolean(), taskId: optional,
  })).max(50),
});
const inputSchema = z.object({
  id: z.uuid(), revision: z.number().int().min(-1), projectId: optional, areaId: id,
  meetingId: optional, zoomVersion: z.string().max(36), title: z.string().trim().min(1).max(180),
  date, time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), duration: z.number().int().min(1).max(1440),
  modality: z.enum(modalities), status: z.enum(Object.keys(meetingStates) as MeetingState[]),
  staffIds: ids, minutes: minutesSchema, taskIds: ids, materialIds: ids,
  newTasks: z.array(taskRow.extend({ projectId: id, commitmentId: optional })).max(30),
  confirmTasks: z.boolean(), originId:z.uuid().optional(),
});

function contactsFor(key: string) {
  const client = parseCommercialClientId(key)!;
  return { deletedAt: null, ...(client.kind === "business" ? { businessId: client.id } : { id: client.id, businessId: null }) };
}

async function context(db: Db, key: string, actor: Actor) {
  const { admin, projects, scope } = await clientProjectAccess(db, key, actor);
  const projectIds = projects.map(p => p.id);
  const visible: Prisma.BriefingWhereInput = {
    clientKey: key, OR: [{ projectId: null }, { projectId: { in: projectIds } }],
  };
  const zoomWhere: Prisma.CalendarZoomMeetingWhereInput = {
    clientKey: key, deletedAt: null, joinUrl: { not: null }, ...(!admin && { ownerEmail: actor.email.toLowerCase() }),
  };
  const tasks: Prisma.TrackingTaskWhereInput = {
    deletedAt: null, projectId: { in: projectIds }, ...(!admin && { assignments: { some: { userId: actor.id } } }),
  };
  return { admin, visible, projectIds, zoomWhere, tasks, materials: scope };
}

export async function readBriefs(db: Db, key: string, actor: Actor): Promise<BriefLibrary> {
  const { admin, visible, zoomWhere, tasks, materials } = await context(db, key, actor);
  const [rows, users, contacts, zoom, files] = await Promise.all([
    db.briefing.findMany({ where: visible, include: {
      author: { select: { firstName: true, lastName: true } },
      meeting: { select: { clientKey: true, title: true, date: true, time: true, duration: true, status: true, agendaVersion: true, deletedAt: true } },
      tasks: { where: tasks, select: { id: true } },
      materials: { where: { ...materials, archived: false }, select: { id: true } },
      files: { select: { id: true, fileName: true } },
    } }),
    db.user.findMany({ where: staff, select: { id: true, firstName: true, lastName: true }, orderBy: { firstName: "asc" } }),
    db.client.findMany({ where: contactsFor(key), select: { id: true, contactFirstName: true, contactLastName: true } }),
    db.calendarZoomMeeting.findMany({ where: { ...zoomWhere, briefing: null }, orderBy: [{ date: "desc" }, { time: "desc" }],
      select: { id: true, title: true, date: true, time: true, duration: true, contactId: true, status: true, joinUrl: true,
        agendaVersion: true, notificationTargets: true, notes: { orderBy: { createdAt: "asc" }, select: { content: true } } } }),
    db.workMaterial.findMany({ where: { ...materials, archived: false }, select: {
      id: true, title: true, url: true, projectId: true, task: { select: { projectId: true } },
    }, orderBy: { title: "asc" } }),
  ]);
  return {
    staff: users.map(u => ({ id: u.id, name: [u.firstName, u.lastName].filter(Boolean).join(" ") })),
    contacts: contacts.map(c => ({ id: c.id, name: [c.contactFirstName, c.contactLastName].filter(Boolean).join(" ") || "Contacto" })),
    materials: files.map(m => ({ id: m.id, name: m.title, projectId: m.task?.projectId ?? m.projectId ?? "",
      url: m.url ?? materialEndpoint(key) + "?file=" + encodeURIComponent(m.id) })),
    zoom: zoom.map(({ notificationTargets, notes, agendaVersion, joinUrl, ...m }) => ({
      ...m, modality: meetingLinkLabel(joinUrl), date: m.date.toISOString().slice(0,10), version: agendaVersion ?? "initial",
      participants: readCalendarNotificationTargets(notificationTargets).participantIds,
      notes: notes.map(n => n.content).join("\n").slice(0,12000),
    })),
    briefs: rows.map(b => {
      const z = b.meeting?.clientKey === key ? b.meeting : null;
      const minutes = minutesSchema.parse(b.minutes);
      const taskIds = b.tasks.map(t => t.id);
      return {
        id: b.id, revision: b.revision, areaId: b.areaId, projectId: b.projectId ?? "", meetingId: b.meetingId ?? "",
        zoomVersion: z?.agendaVersion ?? "initial", title: z?.title ?? b.title,
        date: (z?.date ?? b.startAt).toISOString().slice(0,10), time: z?.time ?? b.startAt.toISOString().slice(11,16),
        duration: z?.duration ?? (b.endAt.getTime() - b.startAt.getTime()) / 60000,
        status: b.meetingId && (!z || z.deletedAt) ? "cancelled" : z?.status ?? b.status as MeetingState,
        modality: b.modality as typeof modalities[number], staffIds: ids.parse(b.staffIds),
        minutes: { ...minutes, commitments: minutes.commitments.map(c => ({ ...c, taskId: taskIds.includes(c.taskId) ? c.taskId : "" })) },
        taskIds, materialIds: b.materials.map(m => m.id), files: b.files.map(f => ({ id: f.id, name: f.fileName })),
        author: [b.author.firstName, b.author.lastName].filter(Boolean).join(" "),
        editable: admin || actor.id === b.authorId,
      };
    }).sort((a,b) => (b.date + b.time).localeCompare(a.date + a.time)),
  };
}

export async function readBriefFile(db: Db, key: string, actor: Actor, fileId: string) {
  const { visible } = await context(db, key, actor);
  return db.briefingFile.findFirst({ where: { id: fileId, briefing: visible } });
}

export async function saveBrief(db: PrismaClient, key: string, actor: Actor, raw: unknown, attachments: File[] = []) {
  const parsed = inputSchema.safeParse(raw);
  if (!parsed.success) throw new BriefError("Revisa la fecha, los enlaces, los participantes y los campos de tareas y compromisos.");
  const b = parsed.data;
  const files = await Promise.all(attachments.map(async file => {
    const upload = await prepareClientAttachment(file);
    if (!upload.data) throw new BriefError(upload.error);
    const { fileName, mimeType, bytes } = upload.data;
    return { fileName, mimeType, bytes: Uint8Array.from(bytes) };
  }));
  return db.$transaction(async tx => {
    const { visible, admin, projectIds, zoomWhere, tasks, materials } = await context(tx, key, actor);
    if (b.projectId && !projectIds.includes(b.projectId)) throw new BriefError(denied);
    const creating = b.revision === -1;
    const old = creating ? null : await tx.briefing.findFirst({
      where: { ...visible, id: b.id, ...(!admin && { authorId: actor.id }) },
      select: { meetingId: true, projectId: true, revision: true, minutes: true, tasks: { select: { id: true } } },
    });
    if (!creating && (!old || old.revision !== b.revision || old.meetingId !== (b.meetingId || null))) throw new BriefError(stale);
    if (b.newTasks.length && (!admin || !b.confirmTasks)) throw new BriefError("Un administrador debe confirmar la creación de tareas.");
    const zoom = b.meetingId ? await tx.calendarZoomMeeting.findFirst({
      where: { ...(creating ? { ...zoomWhere, briefing: null } : { clientKey: key }), id: b.meetingId },
    }) : null;
    if (b.meetingId && (!zoom || (zoom.agendaVersion ?? "initial") !== b.zoomVersion)) throw new BriefError(stale);
    const startAt = zoom ? parseActivityTime(zoom.date.toISOString().slice(0,10) + "T" + zoom.time) : parseActivityTime(b.date + "T" + b.time);
    if (!startAt) throw new BriefError("Fecha u hora inválida.");
    const endAt = new Date(startAt.getTime() + (zoom?.duration ?? b.duration) * 60000);
    const owners = [...new Set([...b.staffIds, ...b.newTasks.flatMap(t => t.owners)])];
    const areas = [...new Set([b.areaId, ...b.newTasks.map(t => t.areaId)])];
    if (await tx.user.count({ where: { ...staff, id: { in: owners } } }) !== owners.length ||
        await tx.client.count({ where: { ...contactsFor(key), id: { in: b.minutes.contacts } } }) !== b.minutes.contacts.length)
      throw new BriefError("Revisa los participantes y responsables activos.");
    if (await tx.trackingArea.count({ where: { id: { in: areas } } }) !== areas.length) throw new BriefError("Revisa las áreas.");
    if (await tx.trackingTask.count({ where: { ...tasks, id: { in: b.taskIds }, ...(b.projectId && { projectId: b.projectId }) } }) !== b.taskIds.length)
      throw new BriefError("Solo puedes vincular tareas disponibles en esta selección.");
    const selected = await tx.workMaterial.findMany({ where: { ...materials, archived: false, id: { in: b.materialIds } },
      select: { projectId: true, task: { select: { projectId: true } } } });
    if (selected.length !== b.materialIds.length || selected.some(m => {
      const project = m.task?.projectId ?? m.projectId;
      return project && project !== b.projectId;
    })) throw new BriefError("El material debe ser general o pertenecer al mismo proyecto.");
    const commitments = b.minutes.commitments;
    if (new Set(commitments.map(c => c.id)).size !== commitments.length) throw new BriefError("Compromiso repetido.");
    const previous = old ? minutesSchema.parse(old.minutes).commitments : [];
    for (const c of commitments) {
      const prior = previous.find(p => p.id === c.id);
      if (c.taskId && c.taskId !== prior?.taskId) throw new BriefError("Revisa el vínculo del compromiso.");
      c.taskId = prior?.taskId ?? "";
      if (c.taskId && !old?.tasks.some(t => t.id === c.taskId)) c.taskId = "";
    }
    const linked = new Set(b.taskIds);
    if (old) {
      const own = await tx.trackingTask.findMany({ where: { ...tasks, briefings: { some: { id: b.id } } }, select: { id: true } });
      const hidden = old.tasks.filter(t => !own.some(o => o.id === t.id));
      if (hidden.length && (b.projectId || null) !== old.projectId)
        throw new BriefError("Hay tareas en la papelera o de otros responsables. Revisa los vínculos antes de cambiar de proyecto.");
      hidden.forEach(t => linked.add(t.id));
    }
    if (commitments.some(c => c.taskId && !linked.has(c.taskId)))
      throw new BriefError("Mantén la tarea vinculada al compromiso o quita el compromiso.");
    const before=old?await briefSnapshot(tx,b.id):{};
    const originId=creating?await validOrigin(tx,key,b.projectId,b.originId):null;
    const createdTasks:string[]=[];
    for (const task of b.newTasks) {
      if (!projectIds.includes(task.projectId) || (b.projectId && b.projectId !== task.projectId)) throw new BriefError("Selecciona un proyecto del cliente.");
      const taskId = randomUUID();
      if (task.commitmentId) {
        const match = commitments.find(c => c.id === task.commitmentId);
        if (!match || match.taskId) throw new BriefError("El compromiso ya tiene una tarea o no existe.");
        match.taskId = taskId;
      }
      await tx.trackingTask.create({ data: {
        id: taskId, title: task.title, projectId: task.projectId, areaId: task.areaId, dueDate: new Date(task.due),
        estimatedMinutes: task.hours, assigneeId: task.owners[0], assignments: { create: task.owners.map(userId => ({ userId })) },
      } });
      createdTasks.push(taskId);
      linked.add(taskId);
    }
    const fields = {
      projectId: b.projectId || null, areaId: b.areaId, title: zoom?.title ?? b.title, modality: zoom ? meetingLinkLabel(zoom.joinUrl) : b.modality,
      status: zoom?.status ?? b.status, startAt, endAt, staffIds: b.staffIds, minutes: b.minutes,
    };
    const links = Array.from(linked, id => ({ id }));
    const refs = b.materialIds.map(id => ({ id }));
    if (creating) {
      await tx.briefing.create({ data: { ...fields, id: b.id, clientKey: key, authorId: actor.id, meetingId: b.meetingId || null,
        tasks: { connect: links }, materials: { connect: refs }, files: { create: files } } });
    } else {
      await tx.briefing.update({ where: { id: b.id, revision: b.revision }, data: {
        ...fields, revision: { increment: 1 }, tasks: { set: links }, materials: { set: refs }, files: { create: files },
      } });
    }
    await recordActions(tx,actor.id,[{clientKey:key,projectId:fields.projectId,areaId:b.areaId,source:"Briefings",sourceId:b.id,originId,
      title:fields.title,summary:creating?"Registró una reunión":"Actualizó una reunión",
      details:{briefId:b.id,changes:diff(before,await briefSnapshot(tx,b.id))}}]);
    if(createdTasks.length) await auditTasks(tx,actor.id,createdTasks,[],{briefId:b.id});
    return { id: b.id };
  });
}
