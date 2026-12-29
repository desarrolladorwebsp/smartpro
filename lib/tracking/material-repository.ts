import { auditMaterial, materialSnapshot, recordActions, diff } from "./audit";
import type { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import { parseCommercialClientId } from "../clients/commercial-clients";
import { prepareClientAttachment } from "../clients/attachment-repository";
import type { Library } from "./materials";

type Actor = { id: string; role: "ADMIN" | "EXECUTIVE" };
type Db = Prisma.TransactionClient;
export class MaterialError extends Error {}
const denied = "Material no disponible para esta cuenta.";
const stale = "El material cambió. Vuelve a abrir la pestaña para actualizarlo.";
const id = z.string().min(1).max(191);
const optionalId = z.union([id, z.literal("")]);
export const webLink = z.string().trim().max(2048).refine(value => {
  if (!value) return true;
  if (!/^https?:\/\//i.test(value) || !URL.canParse(value)) return false;
  const url = new URL(value);
  return !url.username && !url.password;
});
const target = { id, revision: z.number().int().nonnegative() };
const metadata = {
  title: z.string().trim().min(1).max(180), categoryId: id, projectId: optionalId, taskId: optionalId, areaId: id,
};
const commands = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("folder"), projectId: optionalId, url: webLink }),
  z.object({ kind: z.literal("category"), id: optionalId, name: z.string().trim().min(1).max(48), active: z.boolean() }),
  z.object({ kind: z.literal("create"), ...metadata, url: webLink }),
  z.object({ kind: z.literal("edit"), ...target, ...metadata, url: webLink }),
  z.object({ kind: z.literal("version"), ...target, url: webLink }),
  z.object({ kind: z.literal("archive"), ...target, archived: z.boolean() }),
]);

// Membership comes from the same assignments used in the work plan.
// The client-wide scope is shared only among members of this client's projects.
export async function clientProjectAccess(db: Db, clientKey: string, actor: Actor) {
  const client = parseCommercialClientId(clientKey);
  if (!client || clientKey.length > 191) throw new MaterialError(denied);
  const where = { id: client.id, deletedAt: null };
  const admin = actor.role === "ADMIN";
  const account = client.kind === "business"
    ? await db.business.findFirst({ where, select: { id: true } })
    : await db.client.findFirst({ where: { ...where, businessId: null }, select: { id: true } });
  if (account?.id !== client.id) throw new MaterialError(denied);
  const projects = await db.trackingProject.findMany({
    where: { clientKey, ...(!admin && { tasks: { some: { deletedAt: null, assignments: { some: { userId: actor.id } } } } }) },
    select: { id: true, folderUrl: true },
  });
  if (!admin && !projects.length) throw new MaterialError(denied);
  const inProjects = { in: projects.map(p => p.id) };
  const scope: Prisma.WorkMaterialWhereInput = { clientKey, OR: [
    { projectId: null, taskId: null },
    { projectId: inProjects, taskId: null },
    { task: { projectId: inProjects } },
  ] };
  return { scope, projects, admin };
}

export async function readMaterials(db: Db, key: string, actor: Actor): Promise<Library> {
  const { scope, projects, admin } = await clientProjectAccess(db, key, actor);
  const [rows, categories, folder] = await Promise.all([
    db.workMaterial.findMany({
      where: scope, orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      select: {
        id: true, title: true, areaId: true, projectId: true, taskId: true, categoryId: true, version: true,
        revision: true, archived: true, fileName: true, mimeType: true, size: true, url: true, updatedAt: true,
        author: { select: { id: true, firstName: true, lastName: true } },
        task: { select: { projectId: true, areaId: true } },
      },
    }),
    db.materialCategory.findMany({ orderBy: { name: "asc" } }),
    db.materialClientFolder.findUnique({ where: { clientKey: key } }),
  ]);
  return {
    categories, projects, folder: folder?.url ?? "",
    items: rows.map(({ author, task, ...item }) => ({
      ...item, areaId: task?.areaId ?? item.areaId ?? "", taskId: item.taskId ?? "",
      projectId: task?.projectId ?? item.projectId ?? "", updatedAt: item.updatedAt.toISOString(),
      author: [author.firstName, author.lastName].filter(Boolean).join(" "), editable: admin || author.id === actor.id,
    })),
  };
}

export async function readMaterialFile(db: Db, key: string, actor: Actor, id: string) {
  const { scope } = await clientProjectAccess(db, key, actor);
  return db.workMaterial.findFirst({ where: { ...scope, id, url: null },
    select: { fileName: true, mimeType: true, bytes: true } });
}

export async function writeMaterial(db: PrismaClient, clientKey: string, actor: Actor, input: unknown, file?: File) {
  const parsed = commands.safeParse(input);
  if (!parsed.success) throw new MaterialError("Revisa los campos y utiliza enlaces http o https sin credenciales.");
  const cmd = parsed.data;
  if (file && (!("url" in cmd) || cmd.url || cmd.kind === "folder")) throw new MaterialError("Elige un archivo o un enlace.");
  const upload = file ? await prepareClientAttachment(file) : null;
  if (upload && !upload.data) throw new MaterialError(upload.error);
  return db.$transaction(async tx => {
    const { scope, projects, admin } = await clientProjectAccess(tx, clientKey, actor);
    if ("projectId" in cmd && cmd.projectId && !projects.some(p => p.id === cmd.projectId)) throw new MaterialError(denied);
    if (cmd.kind === "category" || cmd.kind === "folder") {
      if (!admin) throw new MaterialError("Se requiere administración.");
      if (cmd.kind === "folder") {
        const prior=cmd.projectId?projects.find(p=>p.id===cmd.projectId)?.folderUrl:
          (await tx.materialClientFolder.findUnique({where:{clientKey}}))?.url;
        await recordActions(tx,actor.id,[{clientKey,projectId:cmd.projectId||null,source:"Material",title:"Carpeta de trabajo",summary:"Actualizó la carpeta de trabajo",
          details:{changes:diff({Enlace:prior},{Enlace:cmd.url})}}]);
      }
      if (cmd.kind === "category") {
        const data = { name: cmd.name, active: cmd.active };
        if (!cmd.active && !await tx.materialCategory.count({ where: { active: true, id: { not: cmd.id } } }))
          throw new MaterialError("Mantén al menos una categoría activa.");
        if (cmd.id) await tx.materialCategory.update({ where: { id: cmd.id }, data });
        else await tx.materialCategory.create({ data });
      } else if (cmd.projectId) {
        await tx.trackingProject.update({ where: { id: cmd.projectId, clientKey }, data: { folderUrl: cmd.url || null } });
      } else if (cmd.url) {
        await tx.materialClientFolder.upsert({ where: { clientKey }, update: { url: cmd.url }, create: { clientKey, url: cmd.url } });
      } else await tx.materialClientFolder.deleteMany({ where: { clientKey } });
      return;
    }
    const current = cmd.kind === "create" ? null : await tx.workMaterial.findFirst({
      where: { ...scope, id: cmd.id, ...(!admin && { authorId: actor.id }) },
      select: { id: true, revision: true, archived: true, categoryId: true, fileName: true, taskId: true },
    });
    if (cmd.kind !== "create" && (!current || current.revision !== cmd.revision)) throw new MaterialError(stale);
    const update = async (data: Prisma.WorkMaterialUncheckedUpdateManyInput) => {
      if (!current) throw new MaterialError(denied);
      const old=await materialSnapshot(tx,current.id);
      const result = await tx.workMaterial.updateMany({
        where: { ...scope, id: current.id, revision: current.revision, ...(!admin && { authorId: actor.id }) },
        data: { ...data, revision: { increment: 1 } },
      });
      if (!result.count) throw new MaterialError(stale);
      await auditMaterial(tx,actor.id,clientKey,current.id,old);
    };
    if (cmd.kind === "archive") return update({ archived: cmd.archived });
    if (current?.archived) throw new MaterialError("Restaura el material antes de editarlo.");
    const data = upload?.data;
    const source = data ? { url: null, fileName: data.fileName, mimeType: data.mimeType, size: data.size, bytes: Uint8Array.from(data.bytes) }
      : cmd.url ? { url: cmd.url, fileName: null, mimeType: null, size: null, bytes: null } : null;
    if (!source && !(cmd.kind === "edit" && current?.fileName)) throw new MaterialError("Agrega un enlace o selecciona un archivo.");
    if (cmd.kind === "version") return update({ ...source, version: { increment: 1 } });
    const category = await tx.materialCategory.findUnique({ where: { id: cmd.categoryId } });
    if (!category || (!category.active && category.id !== current?.categoryId)) throw new MaterialError("Elige una categoría activa.");
    if (cmd.taskId) {
      const task = cmd.projectId && await tx.trackingTask.findFirst({
        where: { id: cmd.taskId, projectId: cmd.projectId, ...(cmd.taskId !== current?.taskId && { deletedAt: null }), ...(!admin && cmd.taskId !== current?.taskId && {
          assignments: { some: { userId: actor.id } },
        }) }, select: { id: true },
      });
      if (!task) throw new MaterialError("Selecciona una tarea de este proyecto.");
    } else if (!await tx.trackingArea.count({ where: { id: cmd.areaId } })) throw new MaterialError("Elige un área.");
    const fields = {
      title: cmd.title, categoryId: cmd.categoryId, taskId: cmd.taskId || null,
      projectId: cmd.taskId ? null : cmd.projectId || null, areaId: cmd.taskId ? null : cmd.areaId, ...source,
    };
    if (cmd.kind === "create") {
      const created=await tx.workMaterial.create({ data: { ...fields, clientKey, authorId: actor.id }, select: { id: true } });
      await auditMaterial(tx,actor.id,clientKey,created.id);
    } else await update(fields);
  });
}
