export const channels = ["Llamada","WhatsApp","Correo","Reunión presencial","Nota interna"] as const;
export type Change = { field:string; before:string; after:string };
export type ActionDetails = { changes?:Change[]; channel?:string; body?:string; url?:string; date?:string; time?:string; briefId?:string; eventId?:string; link?:string };
export type ActionRow = {
  id:string; source:string; sourceId:string|null; title:string; summary:string; actorId?:string|null; author:string; at:string;
  areaId:string|null; projectId:string|null; taskId:string|null; details:ActionDetails; editable:boolean;
  previousId:string|null; originId:string|null; files:{id:string;name:string}[];
};
export type HistoryData = { actions:ActionRow[]; tasks:{id:string;title:string;projectId:string;areaId:string}[] };
export const historyEndpoint=(key:string)=>"/api/clients/"+encodeURIComponent(key)+"/history";
