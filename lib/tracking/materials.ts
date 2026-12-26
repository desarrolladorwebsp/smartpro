export type Category = { id: string; name: string; active: boolean };
export type Material = {
  id: string; title: string; areaId: string; projectId: string; taskId: string;
  categoryId: string; version: number; revision: number; archived: boolean;
  fileName: string | null; mimeType: string | null; size: number | null; url: string | null;
  author: string; updatedAt: string; editable: boolean;
};
export type Library = {
  items: Material[]; categories: Category[]; folder: string;
  projects: { id: string; folderUrl: string | null }[];
};
export function materialEndpoint(clientKey: string) {
  return "/api/clients/" + encodeURIComponent(clientKey) + "/materials";
}
