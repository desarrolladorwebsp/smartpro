import type { PrismaClient } from "@prisma/client";
import { commercialClientId, parseCommercialClientId, personName } from "../clients/commercial-clients";
import type { Actor } from "./audit";
import { INTERNAL_SCOPE, INTERNAL_PROJECT, chileDate, type Task } from "./plan";
import { internalOptions, staff } from "./repository";
import { groupTasks } from "./task-groups";
import { dayKey, shift } from "./workload";

export type DashboardTask = Task & {
  internal: boolean;
  clientKey: string;
  clientName: string;
  projectName: string;
  href: string;
  deletedAt: string;
  priority: "late" | "today" | "soon" | "later";
};
export type TaskOverview = Awaited<ReturnType<typeof readDashboardTasks>>;

export async function readDashboardTrash(db: PrismaClient, actor: Actor) {
  if (actor.role !== "ADMIN") return [];
  return listTasks(db, actor, new Date(), "trash");
}

export async function readInternalTasks(db: PrismaClient, actor: Actor, closed = false) {
  return listTasks(db, actor, new Date(), closed ? "closed" : "internal");
}

async function listTasks(db: PrismaClient, actor: Actor, now: Date, mode: "all" | "internal" | "closed" | "trash") {
  const trash = mode === "trash";
  const internalOnly = mode === "internal" || mode === "closed";
  const admin = actor.role === "ADMIN";
  const today = chileDate(now);
  const nextWeek = shift(today, 7);
  const rows = await db.trackingTask.findMany({
    where: {
      ...(internalOnly && { projectId: INTERNAL_PROJECT, project: { clientKey: INTERNAL_SCOPE } }),
      ...(trash ? { deletedAt: { not: null } } : {
        deletedAt: null, status: { in: mode === "closed" ? ["DONE", "CANCELLED"] : ["PENDING", "ACTIVE", "REVIEW", "WAITING"] },
      }),
      ...(!admin && { assignments: { some: { userId: actor.id } } }),
    },
    orderBy: trash ? [{ deletedAt: "desc" }, { id: "asc" }] : [{ dueDate: mode === "closed" ? "desc" : "asc" }, { dueTime: "asc" }, { title: "asc" }, { id: "asc" }],
    select: {
      id: true, deletedAt: true, completedAt: true, title: true, status: true, version: true, dueDate: true, dueTime: true, area: { select: { name: true } },
      areaId: true, projectId: true, estimatedMinutes: true, loggedMinutes: true, deliveryUrl: true,
      project: { select: { name: true, clientKey: true } },
      assignments: {
        where: admin ? { user: staff } : { userId: actor.id },
        select: { user: { select: { id: true, firstName: true, lastName: true } } },
      },
      _count: { select: { entries: true } },
    },
  });

  // Projects reference either a business or a standalone person by commercial key.
  const ids = { business: new Set<string>(), person: new Set<string>() };
  for (const row of rows) {
    const account = parseCommercialClientId(row.project.clientKey);
    if (account) ids[account.kind].add(account.id);
  }
  const [businesses, people] = await Promise.all([
    ids.business.size ? db.business.findMany({ where: { id: { in: [...ids.business] }, deletedAt: null }, select: { id: true, name: true } }) : [],
    ids.person.size ? db.client.findMany({ where: { id: { in: [...ids.person] }, deletedAt: null, businessId: null },
      select: { id: true, contactFirstName: true, contactLastName: true } }) : [],
  ]);
  const clients = new Map<string, { name: string; path: string }>();
  for (const b of businesses) clients.set(commercialClientId("", b.id), { name: b.name, path: "ficha/" + encodeURIComponent(b.id) });
  for (const p of people) clients.set(commercialClientId(p.id), { name: personName(p), path: encodeURIComponent(p.id) });

  const tasks: DashboardTask[] = [];
  for (const { project, area, assignments, dueDate, deletedAt, completedAt, _count, deliveryUrl, ...row } of rows) {
    const internal = project.clientKey === INTERNAL_SCOPE && row.projectId === INTERNAL_PROJECT;
    const client = internal ? { name: "Interna", path: "" } : clients.get(project.clientKey);
    if (!client || (!admin && !assignments.length)) continue;
    const due = dayKey(dueDate);
    const owners = assignments.map(({ user }) => ({
      id: user.id, name: [user.firstName, user.lastName].filter(Boolean).join(" "),
    }));
    const task: DashboardTask = {
      ...row, internal, owners, due, delivered: completedAt ? chileDate(completedAt) : "",
      deletedAt: deletedAt ? chileDate(deletedAt) : "", deliveryUrl: deliveryUrl ?? "", entryCount: _count.entries,
      clientKey: project.clientKey, clientName: client.name, projectName: internal ? area.name : project.name,
      href: internal ? "" : "/dashboard/clientes/" + client.path + "?pestana=seguimiento&proyecto=" + encodeURIComponent(row.projectId),
      priority: due < today ? "late" : due === today ? "today" : due <= nextWeek ? "soon" : "later",
    };
    tasks.push(task);
  }
  return tasks;
}

export async function readDashboardTasks(db: PrismaClient, actor: Actor, now = new Date()) {
  const admin = actor.role === "ADMIN";
  const today = chileDate(now);
  const [tasks, options] = await Promise.all([listTasks(db, actor, now, "all"), internalOptions(db, actor)]);
  return { ...groupTasks(tasks, today), admin, today, options };
}
