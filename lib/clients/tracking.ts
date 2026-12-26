export type TrackingArea = { id: string; name: string };
type Pending = { areaId: string; estimatedMinutes: number; loggedMinutes: number };

export function summarizeProjects(projects: { id: string; name: string; tasks: Pending[] }[]) {
  return projects.map(({ id, name, tasks }) => {
    const totals = new Map<string, { areaId: string; count: number; minutes: number }>();
    for (const task of tasks) {
      const total = totals.get(task.areaId) ?? { areaId: task.areaId, count: 0, minutes: 0 };
      total.count++;
      total.minutes += Math.max(0, task.estimatedMinutes - task.loggedMinutes);
      totals.set(task.areaId, total);
    }
    return { id, name, totals: Array.from(totals.values()) };
  });
}

export type TrackingData = {
  areas: TrackingArea[];
  projects: ReturnType<typeof summarizeProjects>;
  admin: boolean;
};

export function filterTracking({ areas, projects }: TrackingData, projectId: string) {
  const cards = [{ id: "", name: "Todas las áreas" }, ...areas].map(area => ({ ...area, count: 0, minutes: 0 }));
  const byArea = new Map(cards.map(card => [card.id, card]));
  for (const project of projects) {
    if (projectId && project.id !== projectId) continue;
    for (const total of project.totals) {
      const area = byArea.get(total.areaId);
      if (!area) continue;
      for (const card of [cards[0], area]) {
        card.count += total.count;
        card.minutes += total.minutes;
      }
    }
  }
  return cards;
}
