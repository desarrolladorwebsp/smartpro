import { auditTasks, taskSnapshots, recordActions, validOrigin } from "./audit";
import type { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import { summarizeProjects } from "../clients/tracking";
import { parseCommercialClientId } from "../clients/commercial-clients";
import { INTERNAL_PROJECT, INTERNAL_SCOPE, asMinutes, chileDate, isOpen, monthDue, type PlanData } from "./plan";

type Actor = { id: string; role: "ADMIN" | "EXECUTIVE" };
export const staff = { role: { in: ["ADMIN", "EXECUTIVE"] }, deletedAt: null, status: "ACTIVE" } satisfies Prisma.UserWhereInput;
const person = { id: true, firstName: true, lastName: true };
function display(user: { id: string; firstName: string; lastName: string | null }) {
  return { id: user.id, name: [user.firstName, user.lastName].filter(Boolean).join(" ") };
}

async function available(db: Prisma.TransactionClient, clientKey: string) {
  if (clientKey === INTERNAL_SCOPE) return true;
  const client = parseCommercialClientId(clientKey);
  if (!client) return false;
  const where = { id: client.id, deletedAt: null };
  return client.kind === "business"
    ? !!await db.business.count({ where })
    : !!await db.client.count({ where: { ...where, businessId: null } });
}

export async function internalOptions(db: PrismaClient, actor: Actor) {
  const admin = actor.role === "ADMIN";
  const [areas, users] = await Promise.all([
    db.trackingArea.findMany({ orderBy: { position: "asc" }, select: { id: true, name: true } }),
    db.user.findMany({ where: { ...staff, ...(!admin && { id: actor.id }) }, select: person, orderBy: { firstName: "asc" } }),
  ]);
  return { admin, actorId: actor.id, areas, people: users.map(display) };
}

export async function internalHistory(db: PrismaClient, actor: Actor, taskId: string) {
  const task = await db.trackingTask.findFirst({
    where: { id: taskId, projectId: INTERNAL_PROJECT, project: { clientKey: INTERNAL_SCOPE },
      ...(actor.role !== "ADMIN" && { deletedAt: null, assignments: { some: { userId: actor.id } } }) },
    select: { id: true },
  });
  if (!task) return null;
  const events = await db.clientAction.findMany({
    where: { taskId, clientKey: INTERNAL_SCOPE, projectId: INTERNAL_PROJECT },
    select: { id: true, actorId: true, author: true, summary: true, createdAt: true, details: true },
    orderBy: { createdAt: "desc" },
  });
  return events.map(({ details, ...event }) => {
    const info = details as import("./history").ActionDetails;
    return { ...event, body: info.body, changes: info.changes ?? [] };
  });
}

export async function readTaskEntries(db: PrismaClient, clientKey: string, actor: Actor, taskId: string) {
  if (!await available(db, clientKey)) return null;
  const task = await db.trackingTask.findFirst({
    where: { id: taskId, ...(actor.role !== "ADMIN" && { deletedAt: null }), project: { clientKey },
      ...(actor.role !== "ADMIN" && { assignments: { some: { userId: actor.id } } }) },
    select: { entries: {
      orderBy: [{ workedOn: "desc" }, { createdAt: "desc" }],
      include: { user: { select: person } },
    } },
  });
  return task?.entries.map(e => ({
    id: e.id, date: e.workedOn.toISOString().slice(0, 10), minutes: e.minutes,
    description: e.description, actorId: e.user.id, author: display(e.user).name,
  })) ?? null;
}

export async function readPlan(db: PrismaClient, clientKey: string, actor: Actor): Promise<PlanData> {
  const admin = actor.role === "ADMIN";
  const access = admin ? {} : { deletedAt: null, assignments: { some: { userId: actor.id } } };
  const [areas, projects, users] = await Promise.all([
    db.trackingArea.findMany({ orderBy: { position: "asc" }, select: { id: true, name: true } }),
    db.trackingProject.findMany({
      where: { clientKey, ...(!admin && { tasks: { some: access } }) }, orderBy: { name: "asc" },
      select: { id: true, name: true, tasks: {
        where: access, orderBy: [{ dueDate: "asc" }, { id: "asc" }],
        include: {
          assignments: { select: { user: { select: person } } },
          _count: { select: { entries: true } },
        },
      } },
    }),
    admin ? db.user.findMany({ where: staff, select: person, orderBy: { firstName: "asc" } }) : [],
  ]);
  const rows = projects.flatMap(project => project.tasks.map(t => ({
    id: t.id, title: t.title, areaId: t.areaId, projectId: t.projectId, status: t.status,
    due: t.dueDate.toISOString().slice(0, 10), version: t.version,
    estimatedMinutes: t.estimatedMinutes, loggedMinutes: t.loggedMinutes,
    delivered: t.completedAt ? chileDate(t.completedAt) : "", deliveryUrl: t.deliveryUrl ?? "",
    owners: t.assignments.map(a => display(a.user)),
    entryCount: t._count.entries, deletedAt: t.deletedAt?.toISOString() ?? "",
  })));
  return {
    clientKey, admin, areas, tasks: rows.filter(t => !t.deletedAt),
    trash: rows.filter(t => t.deletedAt).sort((a, b) => b.deletedAt.localeCompare(a.deletedAt)),
    today: chileDate(new Date()), people: users.map(display),
    projects: summarizeProjects(projects.map(p => ({ ...p, tasks: p.tasks.filter(t => !t.deletedAt && isOpen(t.status)) }))),
  };
}

const id = z.string().min(1).max(191);
const date = z.iso.date().refine(d => d >= "1000-01-01" && d <= "9996-12-31");
const hours = z.string().trim().regex(/^\d{1,5}([.,]\d{1,2})?$/).transform(asMinutes).pipe(z.number().int().positive());
export const taskRow = z.object({
  title: z.string().trim().min(1).max(180), areaId: id, due: date, dueTime: z.union([z.iso.time({ precision: -1 }), z.literal("")]).optional(), hours,
  owners: z.array(id).min(1).max(100).transform(ids => [...new Set(ids)]),
});
const target = { id, version: z.number().int().nonnegative() };
const request = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("project"), name: z.string().trim().min(1).max(160) }),
  z.object({ kind: z.literal("create"), originId: z.uuid().optional(), projectId: id, rows: z.array(taskRow).min(1).max(50), months: z.number().int().min(1).max(36) }),
  z.object({ kind: z.literal("trash"), ...target }),
  z.object({ kind: z.literal("restore"), ...target }),
  z.object({ kind: z.literal("edit"), ...target, projectId: id, row: taskRow }),
  z.object({ kind: z.literal("log"), ...target, date, hours: hours.pipe(z.number().max(1440)), description: z.string().trim().min(1).max(2000) }),
  z.object({ kind: z.literal("note"), ...target, description: z.string().trim().min(1).max(2000) }),
  z.object({ kind: z.literal("state"), ...target, status: z.enum(["PENDING","ACTIVE","REVIEW","WAITING","DONE","CANCELLED"]),
    deliveryUrl: z.string().trim().max(2048).refine(url => !url || (URL.canParse(url) && /^https?:\/\//i.test(url))) }),
]);

export class PlanError extends Error {}
const stale = "La tarea cambió o ya no está disponible. Actualiza la ficha e inténtalo nuevamente.";

export async function writePlan(db: PrismaClient, clientKey: string, actor: Actor, input: unknown) {
  const parsed = request.safeParse(input);
  if (!parsed.success) throw new PlanError("Revisa los datos, las horas y el enlace de entrega.");
  const cmd = parsed.data;
  const admin = actor.role === "ADMIN";
  const internal = clientKey === INTERNAL_SCOPE;
  const selfCreate = internal && cmd.kind === "create" &&
    cmd.rows.every(row => row.owners.length === 1 && row.owners[0] === actor.id);
  if (!admin && !selfCreate && cmd.kind !== "state" && cmd.kind !== "log" && cmd.kind !== "note")
    throw new PlanError("Esta acción requiere permisos de administración.");
  if (internal && (cmd.kind === "project" || (cmd.kind === "create" && cmd.originId) ||
      ((cmd.kind === "edit" || cmd.kind === "create") && cmd.projectId !== INTERNAL_PROJECT)))
    throw new PlanError("Proyecto interno inválido.");
  return db.$transaction(async tx => {
    if (!await available(tx, clientKey)) throw new PlanError("Cliente no disponible.");
    if (cmd.kind === "project") {
      if (await tx.trackingProject.count({ where: { clientKey, name: cmd.name } })) throw new PlanError("Ya hay un proyecto con ese nombre.");
      const project = await tx.trackingProject.create({ data: { clientKey, name: cmd.name } });
      await recordActions(tx,actor.id,[{clientKey,source:"Proyectos",sourceId:project.id,projectId:project.id,title:project.name,summary:"Creó el proyecto "+project.name}]);
      return { projectId: project.id };
    }
    if (cmd.kind === "create" || cmd.kind === "edit") {
      const rows = cmd.kind === "edit" ? [cmd.row] : cmd.rows;
      const months = cmd.kind === "edit" ? 1 : cmd.months;
      if (rows.length * months > 200) throw new PlanError("Divide el plan en grupos de hasta 200 tareas.");
      const ids = [...new Set(rows.flatMap(r => r.owners))];
      const areas = [...new Set(rows.map(r => r.areaId))];
      if (internal && cmd.kind === "create") {
        await tx.trackingProject.upsert({
          where: { id: INTERNAL_PROJECT }, update: {},
          create: { id: INTERNAL_PROJECT, clientKey: INTERNAL_SCOPE, name: "Tareas internas" },
        });
      }
      if (!await tx.trackingProject.count({ where: { id: cmd.projectId, clientKey } })) throw new PlanError("Elige un proyecto del cliente.");
      if (await tx.user.count({ where: { ...staff, id: { in: ids } } }) !== ids.length) throw new PlanError("Revisa los responsables activos.");
      if (await tx.trackingArea.count({ where: { id: { in: areas } } }) !== areas.length) throw new PlanError("Revisa las áreas.");
      const fields = (r: z.output<typeof taskRow>, offset: number) => ({
        title: r.title, areaId: r.areaId, estimatedMinutes: r.hours, projectId: cmd.projectId,
        dueDate: new Date(monthDue(r.due, offset)), dueTime: internal ? r.dueTime || null : null, assigneeId: r.owners[0],
      });
      if (cmd.kind === "create") {
        const tasks = rows.flatMap(r => Array.from({ length: months }, (_, offset) => ({
          data: { ...fields(r, offset), id: crypto.randomUUID() }, owners: r.owners,
        })));
        await tx.trackingTask.createMany({ data: tasks.map(t => t.data) });
        await tx.trackingAssignment.createMany({ data: tasks.flatMap(t => t.owners.map(userId => ({ taskId: t.data.id, userId }))) });
        const originId=await validOrigin(tx,clientKey,cmd.projectId,cmd.originId);
        await auditTasks(tx,actor.id,tasks.map(t=>t.data.id),[],{originId});
      } else {
        const before=await taskSnapshots(tx,[cmd.id]);
        const updated = await tx.trackingTask.updateMany({
          where: { id: cmd.id, deletedAt: null, version: cmd.version, project: { clientKey } },
          data: { ...fields(cmd.row, 0), version: { increment: 1 } },
        });
        if (!updated.count) throw new PlanError(stale);
        await tx.trackingAssignment.deleteMany({ where: { taskId: cmd.id } });
        await tx.trackingAssignment.createMany({ data: cmd.row.owners.map(userId => ({ taskId: cmd.id, userId })) });
        await auditTasks(tx,actor.id,[cmd.id],before);
      }
      return { projectId: cmd.projectId };
    }
    const scope = {
      id: cmd.id, version: cmd.version, project: { clientKey },
      deletedAt: cmd.kind === "restore" ? { not: null } : null,
      ...(!admin && { assignments: { some: { userId: actor.id } } }),
    };
    const task = await tx.trackingTask.findFirst({ where: scope });
    if (!task) throw new PlanError(stale);
    if (cmd.kind === "trash" || cmd.kind === "restore") {
      const restore = cmd.kind === "restore";
      const result = await tx.trackingTask.updateMany({
        where: scope, data: { deletedAt: restore ? null : new Date(), version: { increment: 1 } },
      });
      if (!result.count) throw new PlanError(stale);
      await recordActions(tx, actor.id, [{
        clientKey, taskId: task.id, projectId: task.projectId, areaId: task.areaId,
        source: "Tareas", sourceId: task.id, title: task.title,
        summary: (restore ? "Restauró la tarea " : "Movió a la papelera la tarea ") + task.title,
        details: { changes: [{ field: "Ubicación", before: restore ? "Papelera" : "Plan de trabajo",
          after: restore ? "Plan de trabajo" : "Papelera" }] },
      }]);
      return {};
    }
    if (cmd.kind === "note") {
      if (!isOpen(task.status)) throw new PlanError(stale);
      const changed = await tx.trackingTask.updateMany({ where: scope, data: { version: { increment: 1 } } });
      if (!changed.count) throw new PlanError(stale);
      await recordActions(tx, actor.id, [{
        clientKey, projectId: task.projectId, taskId: task.id, areaId: task.areaId,
        source: "Manual", title: task.title, summary: "Registró · Nota interna",
        details: { channel: "Nota interna", body: cmd.description, changes: [], url: "" },
      }]);
      return {};
    }
    const before=await taskSnapshots(tx,[cmd.id]);
    if (cmd.kind === "log") {
      if (!isOpen(task.status)) throw new PlanError("Reabre la tarea para registrar más horas.");
      if (cmd.date > chileDate(new Date())) throw new PlanError("La fecha de trabajo no puede ser futura.");
      const changed = await tx.trackingTask.updateMany({ where: scope, data: {
        version: { increment: 1 }, loggedMinutes: { increment: cmd.hours },
        status: task.status === "PENDING" ? "ACTIVE" : task.status,
      } });
      if (!changed.count) throw new PlanError(stale);
      const entry=await tx.trackingEntry.create({ data: {
        taskId: task.id, userId: actor.id, minutes: cmd.hours, description: cmd.description, workedOn: new Date(cmd.date),
      } });
      await auditTasks(tx,actor.id,[cmd.id],before,{entryId:entry.id,minutes:cmd.hours,body:cmd.date+" · "+cmd.description});
    } else {
      const changed = await tx.trackingTask.updateMany({ where: scope, data: {
        version: { increment: 1 }, status: cmd.status, deliveryUrl: cmd.deliveryUrl || null,
        completedAt: cmd.status === "DONE" ? task.completedAt ?? new Date() : null,
      } });
      if (!changed.count) throw new PlanError(stale);
      await auditTasks(tx,actor.id,[cmd.id],before);
    }
    return {};
  });
}
