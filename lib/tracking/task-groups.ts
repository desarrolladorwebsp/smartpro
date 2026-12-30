import type { DashboardTask } from "./dashboard";

type Group = { id: string; name: string; late: number; tasks: DashboardTask[] };

export function groupTasks(tasks: DashboardTask[], today: string) {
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
  // A shared task can come from a different owner's list after filtering.
  for (const group of groups.values()) {
    group.tasks.sort((a, b) => a.due.localeCompare(b.due) ||
      (a.dueTime ?? "").localeCompare(b.dueTime ?? "") || a.title.localeCompare(b.title, "es"));
  }
  return {
    counts,
    groups: [...groups.values()].sort((a, b) => Number(!a.id) - Number(!b.id) ||
      b.late - a.late || a.name.localeCompare(b.name, "es")),
  };
}
