import { z } from "zod";
import type { PrismaClient, Prisma } from "@prisma/client";
import { parseCommercialClientId } from "../clients/commercial-clients";
import { recordActions, type Actor } from "./audit";
import { staff } from "./repository";
import { formats, networks, scheduleDates, statuses, type Publication } from "./publications";

export class PublicationError extends Error {}
const id = z.string().trim().min(1).max(191);
const day = z.iso.date().refine(d => d >= "1000-01-01" && d < "9999-01-01");
const url = z.union([z.literal(""), z.string().trim().max(2048).url().regex(/^https?:\/\//i)]).transform(v => v || null);
const version = { id, version: z.number().int().nonnegative() };
const fields = {
  title: z.string().trim().min(1).max(180), ownerId: id, format: z.enum(formats),
  status: z.enum(["PENDING", "CREATED", "PUBLISHED"]), date: day, time: z.iso.time({ precision: -1 }),
  materialUrl: url, publicUrl: url,
};
const mutation = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("create"), ...fields, requestId: z.uuid(), clientKey: id, projectId: id,
    taskId: id.nullable(), networks: z.array(z.enum(networks)).min(1).max(networks.length),
    until: z.union([day, z.literal("")]), weekdays: z.array(z.number().int().min(0).max(6)).max(7) }),
  z.object({ kind: z.literal("edit"), ...fields, ...version, network: z.enum(networks) }),
  z.object({ kind: z.literal("status"), ...version, status: z.enum(["PENDING", "CREATED", "PUBLISHED"]) }),
  z.object({ kind: z.literal("delete"), ...version }),
]);
type Db = Prisma.TransactionClient;
async function checkClient(db: Db, key: string) {
  const client = parseCommercialClientId(key);
  if (!client) throw new PublicationError("Cliente inválido.");
  const where = { id: client.id, deletedAt: null };
  const exists = client.kind === "business" ? await db.business.count({ where })
    : await db.client.count({ where: { ...where, businessId: null } });
  if (!exists) throw new PublicationError("Cliente no disponible.");
}

export async function publicationOptions(db: Db, actor: Actor, clientKey: string) {
  await checkClient(db, clientKey);
  const admin = actor.role === "ADMIN";
  const access = { deletedAt: null, ...(!admin && { assignments: { some: { userId: actor.id } } }) };
  const [projects, users] = await Promise.all([
    db.trackingProject.findMany({
      where: { clientKey, ...(!admin && { tasks: { some: access } }) }, orderBy: { name: "asc" },
      select: { id: true, name: true, tasks: { where: { ...access, status: { not: "CANCELLED" } },
        select: { id: true, title: true }, orderBy: { title: "asc" } } },
    }),
    db.user.findMany({ where: { ...staff, ...(!admin && { id: actor.id }) },
      select: { id: true, firstName: true, lastName: true }, orderBy: { firstName: "asc" } }),
  ]);
  return { admin, actor: actor.id, projects, people: users.map(u => ({ id: u.id, name: [u.firstName,u.lastName].filter(Boolean).join(" ") })) };
}

export async function listPublications(db: Db, actor: Actor, from: string, to: string, clientKey: string): Promise<Publication[]> {
  if (!day.safeParse(from).success || !day.safeParse(to).success || from >= to || Date.parse(to)-Date.parse(from)> 45*86400000)
    throw new PublicationError("Periodo inválido.");
  if (clientKey) await checkClient(db, clientKey);
  const rows = await db.socialPublication.findMany({
    where: { deletedAt: null, scheduledAt: { gte: new Date(from), lt: new Date(to) },
      ...(clientKey && { project: { clientKey } }), ...(actor.role !== "ADMIN" && { ownerId: actor.id }) },
    select: { id: true, version: true, network: true, format: true, status: true, title: true, scheduledAt: true,
      materialUrl: true, publicUrl: true, taskId: true, ownerId: true, projectId: true,
      project: { select: { clientKey: true, name: true } }, task: { select: { title: true, projectId: true, assignments: {
        where: { userId: actor.id }, select: { userId: true } } } }, owner: { select: { firstName: true, lastName: true } } },
    orderBy: [{ scheduledAt: "asc" }, { network: "asc" }, { id: "asc" }],
  });
  return rows.map(({ project, task, owner, scheduledAt, ...row }) => ({
    ...row, date: scheduledAt.toISOString().slice(0,10), time: scheduledAt.toISOString().slice(11,16),
    taskTitle: task && task.projectId === row.projectId && (actor.role === "ADMIN" || task.assignments.length) ? task.title : null,
    clientKey: project.clientKey, campaign: project.name, ownerName: [owner.firstName,owner.lastName].filter(Boolean).join(" "),
  }));
}

export async function savePublication(db: PrismaClient, actor: Actor, raw: unknown) {
  const input = mutation.safeParse(raw);
  if (!input.success) throw new PublicationError("Revisa los campos, la hora y los enlaces (http o https).");
  const cmd = input.data;
  const admin = actor.role === "ADMIN";
  return db.$transaction(async tx => {
    if (cmd.kind === "create" || cmd.kind === "edit") {
      if ((!admin && actor.id !== cmd.ownerId) || !await tx.user.count({ where: { ...staff, id: cmd.ownerId } }))
        throw new PublicationError("Responsable no disponible.");
    }
    if (cmd.kind === "create") {
      await checkClient(tx, cmd.clientKey);
      const access = { deletedAt: null, ...(!admin && { assignments: { some: { userId: actor.id } } }) };
      const project = await tx.trackingProject.findFirst({ where: { id: cmd.projectId, clientKey: cmd.clientKey,
        ...(!admin && { tasks: { some: access } }) } });
      if (!project || (cmd.taskId && !await tx.trackingTask.count({ where: { id: cmd.taskId, projectId: project.id, status: { not: "CANCELLED" }, ...access } })))
        throw new PublicationError("Revisa el proyecto y la tarea del cliente.");
      const dates = scheduleDates(cmd.date, cmd.until, cmd.weekdays);
      const channels = [...new Set(cmd.networks)];
      if (!dates.length || dates.length * channels.length > 200) throw new PublicationError("Elige días válidos, hasta un año y 200 publicaciones.");
      const rows = dates.flatMap(date => channels.map(network => ({
        id: crypto.randomUUID(), requestId: cmd.requestId, projectId: project.id, taskId: cmd.taskId,
        ownerId: cmd.ownerId, network, format: cmd.format, title: cmd.title, status: cmd.status,
        scheduledAt: new Date(date + "T" + cmd.time + ":00Z"), publicUrl: cmd.publicUrl, materialUrl: cmd.materialUrl,
      })));
      const destination = { date: dates[0], clientKey: project.clientKey, ownerId: cmd.ownerId };
      if (await tx.socialPublication.findFirst({ where: { requestId: cmd.requestId } })) return { count: 0, ...destination };
      await tx.socialPublication.createMany({ data: rows });
      await recordActions(tx, actor.id, rows.map(r => ({ clientKey: project.clientKey, projectId: project.id, taskId: r.taskId,
        source: "Publicaciones", sourceId: r.id, title: r.title, summary: "Agendó en " + r.network,
        details: { date: r.scheduledAt.toISOString().slice(0,10), time: cmd.time } })));
      return { count: rows.length, ...destination };
    }
    const row = await tx.socialPublication.findFirst({ where: { id: cmd.id, deletedAt: null,
      ...(!admin && { ownerId: actor.id }) }, include: { project: true } });
    if (!row) throw new PublicationError("Publicación no disponible.");
    await checkClient(tx,row.project.clientKey);
    const data = cmd.kind === "delete" ? { deletedAt: new Date() } : cmd.kind === "status" ? { status: cmd.status } : {
      scheduledAt: new Date(cmd.date + "T" + cmd.time + ":00Z"), title: cmd.title, ownerId: cmd.ownerId,
      network: cmd.network, format: cmd.format, status: cmd.status, publicUrl: cmd.publicUrl, materialUrl: cmd.materialUrl,
    };
    const updated = await tx.socialPublication.updateMany({ where: { id: row.id, version: cmd.version, deletedAt: null },
      data: { ...data, version: { increment: 1 } } });
    if (!updated.count) throw new PublicationError("La publicación cambió. Actualiza antes de continuar.");
    await recordActions(tx, actor.id, [{ clientKey: row.project.clientKey, projectId: row.projectId, taskId: row.taskId,
      source: "Publicaciones", sourceId: row.id, title: row.title,
      summary: cmd.kind === "delete" ? "Retiró la publicación de " + row.network :
        (cmd.kind === "edit" ? "Editó " + cmd.network : row.network) + " · " + statuses[cmd.status] }]);
    return { count: 1, clientKey: row.project.clientKey, ownerId: cmd.kind === "edit" ? cmd.ownerId : row.ownerId,
      date: cmd.kind === "edit" ? cmd.date : row.scheduledAt.toISOString().slice(0,10) };
  });
}
