import { refresh, revalidatePath } from "next/cache";
import { requireAdminSession, requireAdminRole, type AdminSessionRole } from "@/lib/auth";
import { PlanError, readPlan, writePlan } from "@/lib/tracking/repository";
import type { Mutation } from "@/lib/tracking/plan";
import { prisma } from "@/lib/db";
import { TrackingPanel } from "./TrackingPanel";

async function renameArea(id: string, name: string) {
  "use server";
  await requireAdminRole();
  if (!prisma || typeof id !== "string" || typeof name !== "string" || !name.trim() || name.trim().length > 40) {
    return "Ingresa un nombre de hasta 40 caracteres.";
  }
  try {
    await prisma.trackingArea.update({ where: { id }, data: { name: name.trim() } });
    return null;
  } catch (error) {
    return (error as { code?: string }).code === "P2002" ? "Ya existe un área con ese nombre." : "No se pudo guardar el cambio.";
  }
}

export async function ClientTracking({ clientKey, session }: {
  clientKey: string;
  session: { role: AdminSessionRole; id: string };
}) {
  async function savePlan(input: Mutation) {
    "use server";
    const actor = await requireAdminSession();
    if (!prisma) return { error: "Sin conexión." };
    try {
      const result = await writePlan(prisma, clientKey, actor, input);
      revalidatePath("/dashboard");
      refresh();
      return result;
    } catch (error) {
      if (error instanceof PlanError) return { error: error.message };
      console.error("[seguimiento] Error al guardar", (error as { code?: string }).code);
      return { error: "No se pudo guardar. Vuelve a intentarlo." };
    }
  }

  let data;
  try {
    if (!prisma) throw new Error("Sin conexión");
    data = await readPlan(prisma, clientKey, session);
  } catch (error) {
    console.error("[seguimiento] No se pudo cargar el resumen", (error as { code?: string }).code);
    return <p role="alert" className="rounded-2xl bg-white p-5">No se pudo cargar el seguimiento. Vuelve a intentar al recargar la ficha.</p>;
  }
  return <TrackingPanel key={clientKey} clientKey={clientKey} data={data} savePlan={savePlan} renameArea={renameArea} />;
}
