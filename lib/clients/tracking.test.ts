import assert from "node:assert/strict";
import test from "node:test";
import { filterTracking, summarizeProjects } from "./tracking";

const task = { areaId: "web", dueDate: new Date("2026-12-01"), estimatedMinutes: 120, loggedMinutes: 30 };
const data = {
  admin: true,
  areas: [{ id: "web", name: "Desarrollo web" }, { id: "video", name: "Audiovisual" }],
  projects: summarizeProjects([
    { id: "a", name: "Sitio", tasks: [task, { ...task, loggedMinutes: 180 }] },
    { id: "b", name: "Campaña", tasks: [{ ...task, areaId: "video" }, task] },
  ]),
};

test("Consolida pendientes sin compensar las horas de otra actividad con un exceso", () => {
  const result = filterTracking(data, "");
  assert.deepEqual(result.map(({ count, minutes }) => [count, minutes]), [[4, 270], [3, 180], [1, 90]]);
});

test("Incluye todos los vencimientos del proyecto y conserva las áreas vacías", () => {
  const tasks = [task, { ...task, dueDate: new Date("2027-01-01") }];
  const projects = summarizeProjects([{ id: "web", name: "Sitio", tasks }]);
  assert.equal(projects[0].totals.length, 1);
  const cards = filterTracking({ ...data, projects: [...data.projects, ...projects] }, "web");
  assert.deepEqual(cards.map(({ count, minutes }) => [count, minutes]), [[2, 180], [2, 180], [0, 0]]);
  assert.equal(filterTracking(data, "inexistente")[0].count, 0);
});
