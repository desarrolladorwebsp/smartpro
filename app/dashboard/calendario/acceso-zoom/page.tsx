import { requireAdminRole } from "@/lib/auth";
import Operations from "./operations";

export const maxDuration = 180;
export default async function ZoomAccessPage() {
  await requireAdminRole();
  return <div className="mx-auto max-w-3xl space-y-5 p-6">
    <h1 className="text-2xl font-semibold">Acceso a reuniones de Zoom</h1>
    <p>Operación temporal para administradores. Solo reuniones futuras pendientes o confirmadas.
      Se conserva cada enlace y su código. No se envían invitaciones.</p>
    <Operations />
  </div>;
}
