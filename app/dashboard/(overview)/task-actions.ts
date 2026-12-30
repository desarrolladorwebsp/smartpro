"use server";

import { revalidatePath } from "next/cache";
import { requireAdminSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { readDashboardTrash, readInternalTasks } from "@/lib/tracking/dashboard";
import { INTERNAL_SCOPE, type Mutation } from "@/lib/tracking/plan";
import { internalHistory, PlanError, writePlan } from "@/lib/tracking/repository";

export async function saveDashboardTask(clientKey: string, input: Mutation) {
  const actor = await requireAdminSession();
  if (!prisma) return { error: "Sin conexión con la base de datos." };
  const allowed = ["state", "note", "log", "trash", "restore"];
  if (clientKey === INTERNAL_SCOPE) allowed.push("create", "edit");
  if (typeof clientKey !== "string" || !allowed.includes(input?.kind)) {
    return { error: "Acción no disponible desde el resumen." };
  }
  try {
    const result = await writePlan(prisma, clientKey, actor, input);
    revalidatePath("/dashboard");
    if (clientKey === INTERNAL_SCOPE) revalidatePath("/dashboard/calendario");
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

export async function loadClosedInternalTasks() {
  const actor = await requireAdminSession();
  return prisma ? readInternalTasks(prisma, actor, true) : null;
}

export async function loadInternalHistory(taskId: string) {
  const actor = await requireAdminSession();
  if (!prisma || typeof taskId !== "string" || !taskId || taskId.length > 191) return null;
  return internalHistory(prisma, actor, taskId);
}
