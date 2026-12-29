import type { PrismaClient } from "@prisma/client";
import { commercialClientId, parseCommercialClientId, personName } from "../clients/commercial-clients";
import type { Actor } from "./audit";
import { chileDate, type Task } from "./plan";
import { staff } from "./repository";
import { dayKey, shift } from "./workload";

export type DashboardTask = Task & {
  clientKey: string;
  clientName: string;
  projectName: string;
  href: string;
  deletedAt: string;
  priority: "late" | "today" | "soon" | "later";
};
type Group = { id: string; name: string; late: number; tasks: DashboardTask[] };
export type TaskOverview = Awaited<ReturnType<typeof readDashboardTasks>>;

export async function readDashboardTrash(db: PrismaClient, actor: Actor) {
  if (actor.role !== "ADMIN") return [];
  return listTasks(db, actor, new Date(), true);
}

async function listTasks(db: PrismaClient, actor: Actor, now: Date, trash: boolean) {
  const admin = actor.role === "ADMIN";
  const today = chileDate(now);
  const nextWeek = shift(today, 7);
  const rows = await db.trackingTask.findMany({
    where: {
      ...(trash ? { deletedAt: { not: null } } : {
        deletedAt: null, status: { in: ["PENDING", "ACTIVE", "REVIEW", "WAITING"] },
      }),
      ...(!admin && { assignments: { some: { userId: actor.id } } }),
    },
    orderBy: trash ? [{ deletedAt: "desc" }, { id: "asc" }] : [{ dueDate: "asc" }, { title: "asc" }, { id: "asc" }],
    select: {
      id: true, deletedAt: true, completedAt: true, title: true, status: true, version: true, dueDate: true,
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
    db.business.findMany({ where: { id: { in: [...ids.business] }, deletedAt: null }, select: { id: true, name: true } }),
    db.client.findMany({ where: { id: { in: [...ids.person] }, deletedAt: null, businessId: null },
      select: { id: true, contactFirstName: true, contactLastName: true } }),
  ]);
  const clients = new Map<string, { name: string; path: string }>();
  for (const b of businesses) clients.set(commercialClientId("", b.id), { name: b.name, path: "ficha/" + encodeURIComponent(b.id) });
  for (const p of people) clients.set(commercialClientId(p.id), { name: personName(p), path: encodeURIComponent(p.id) });

  const tasks: DashboardTask[] = [];
  for (const { project, assignments, dueDate, deletedAt, completedAt, _count, deliveryUrl, ...row } of rows) {
    const client = clients.get(project.clientKey);
    if (!client || (!admin && !assignments.length)) continue;
    const due = dayKey(dueDate);
    const owners = assignments.map(({ user }) => ({
      id: user.id, name: [user.firstName, user.lastName].filter(Boolean).join(" "),
    }));
    const task: DashboardTask = {
      ...row, owners, due, delivered: completedAt ? chileDate(completedAt) : "",
      deletedAt: deletedAt ? chileDate(deletedAt) : "", deliveryUrl: deliveryUrl ?? "", entryCount: _count.entries,
      clientKey: project.clientKey, clientName: client.name, projectName: project.name,
      href: "/dashboard/clientes/" + client.path + "?pestana=seguimiento&proyecto=" + encodeURIComponent(row.projectId),
      priority: due < today ? "late" : due === today ? "today" : due <= nextWeek ? "soon" : "later",
    };
    tasks.push(task);
  }
  return tasks;
}

export async function readDashboardTasks(db: PrismaClient, actor: Actor, now = new Date()) {
  const admin = actor.role === "ADMIN";
  const today = chileDate(now);
  const tasks = await listTasks(db, actor, now, false);
  const counts = { open: 0, late: 0, today: 0, unassigned: 0 };
  const groups = new Map<string, Group>();
  for (const task of tasks) {
    const { due, owners } = task;
    // Count a shared task once, then list it under each responsible person.
    counts.open++;
    if (due < today) counts.late++;
    if (due === today) counts.today++;
    if (!owners.length) counts.unassigned++;
    for (const owner of owners.length ? owners : [{ id: "", name: "Sin asignar" }]) {
      const group: Group = groups.get(owner.id) ?? { ...owner, late: 0, tasks: [] };
      group.tasks.push(task);
      if (due < today) group.late++;
      groups.set(owner.id, group);
    }
  }
  return {
    counts, admin, today,
    groups: [...groups.values()].sort((a, b) => Number(!a.id) - Number(!b.id) ||
      b.late - a.late || a.name.localeCompare(b.name, "es")),
  };
}
