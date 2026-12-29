export const networks = ["Instagram", "Facebook", "TikTok", "LinkedIn", "YouTube", "X", "Pinterest", "Threads"] as const;
export const formats = ["Reel", "Historia", "Carrusel", "Imagen", "Video", "Texto", "Short"] as const;
export const statuses = { PENDING: "Pendiente", CREATED: "Creado", PUBLISHED: "Publicado" } as const;
export type PostStatus = keyof typeof statuses;
export type Publication = {
  id: string; version: number; title: string; network: string; format: string; status: PostStatus;
  clientKey: string; projectId: string; campaign: string; taskId: string | null; taskTitle: string | null;
  ownerId: string; ownerName: string; date: string; time: string; materialUrl: string | null; publicUrl: string | null;
};
export type PublicationOptions = {
  admin: boolean; actor: string;
  people: { id: string; name: string }[];
  projects: { id: string; name: string; tasks: { id: string; title: string }[] }[];
};

export function scheduleDates(start: string, until: string, weekdays: number[]) {
  if (!until) return [start];
  const first = Date.parse(start), last = Date.parse(until);
  if (!weekdays.length || last < first || last - first > 365 * 86400000) return [];
  const result: string[] = [];
  for (let day = first; day <= last; day += 86400000) {
    const d = new Date(day);
    if (weekdays.includes(d.getUTCDay())) result.push(d.toISOString().slice(0, 10));
  }
  return result;
}
export function timing(row: Pick<Publication, "date" | "time" | "status">, chileMinute: number) {
  if (row.status === "PUBLISHED") return "";
  const delta = Date.parse(row.date + "T" + row.time + ":00Z") - chileMinute;
  return delta < 0 ? "Atrasada" : delta <= 30 * 60000 ? "Por publicar" : "";
}
