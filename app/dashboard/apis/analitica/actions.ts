"use server";
import { requireAdminRole } from "@/lib/auth";
import { revalidatePath } from "next/cache";
import { manageConnection, provision } from "@/lib/measurement/external/connections";

export type Result = { secretKey?: string; message?: string; error?: boolean };
export async function saveConnection(_: Result, form: FormData): Promise<Result> {
  await requireAdminRole();
  const field = (key: string) => String(form.get(key) ?? "");
  const action = field("action");
  const months = Number(field("months"));
  try {
    const result =
      action === "create"
        ? await provision(field("owner"), field("domain"), field("goal"), months)
        : await manageConnection(field("site"), action, months);
    revalidatePath("/dashboard/apis/analitica");
    return {
      message:
        action === "create" ? "Sitio conectado. Falta verificar la instalación." : "Configuración actualizada.",
      secretKey: result.secretKey,
    };
  } catch {
    return {
      error: true,
      message:
        action === "create"
          ? "Revisa el cliente y el dominio. Usa un dominio válido sin ruta que no esté registrado."
          : "No se pudo actualizar. Recarga antes de volver a intentar.",
    };
  }
}
