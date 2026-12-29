"use server";

import { revalidatePath } from "next/cache";
import { requireAdminSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { readDashboardTrash } from "@/lib/tracking/dashboard";
import type { Mutation } from "@/lib/tracking/plan";
import { PlanError, writePlan } from "@/lib/tracking/repository";

export async function saveDashboardTask(clientKey: string, input: Mutation) {
  const actor = await requireAdminSession();
  if (!prisma) return { error: "Sin conexión con la base de datos." };
  if (typeof clientKey !== "string" || !["state", "note", "log", "trash", "restore"].includes(input?.kind)) {
    return { error: "Acción no disponible desde el resumen." };
  }
  try {
    const result = await writePlan(prisma, clientKey, actor, input);
    revalidatePath("/dashboard");
    return result;
  } catch (error) {
    return { error: error instanceof PlanError ? error.message : "No se pudo guardar la tarea. Inténtalo de nuevo." };
  }
}

export async function loadDashboardTrash() {
  const actor = await requireAdminSession();
  if (!prisma || actor.role !== "ADMIN") return null;
  return readDashboardTrash(prisma, actor);
}
