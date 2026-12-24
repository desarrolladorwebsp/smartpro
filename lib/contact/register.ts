import { createHash } from "node:crypto";
import { setTimeout } from "node:timers/promises";
import { Prisma } from "@prisma/client";
import { linkImportedContact } from "../clients/account-repository";
import { visibleClientWhere } from "../clients/visibility";
import { getPrismaClient } from "../db";
import { notifyClientCreated } from "../notifications/events";
import type { ContactForm } from "./form";

function retryableWrite(error: unknown) {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return false;
  if (error.code === "P2002" || error.code === "P2034") return true;
  // MariaDB también comunica cambios concurrentes de fila (1020) como P2039.
  const adapter = error.meta?.driverAdapterError;
  const cause = adapter instanceof Error ? adapter.cause as { originalCode?: string } | undefined : undefined;
  return error.code === "P2039" && ["1020", "1205", "1213"].includes(String(cause?.originalCode));
}

export async function registerWebContact(form: ContactForm, requestId: string) {
  const db = getPrismaClient();
  if (!db) throw new Error("CRM no disponible");

  // La clave primaria de la nota identifica un envío, incluso si se perdió la respuesta.
  const noteId = "web-" + createHash("sha256").update(JSON.stringify([requestId, form])).digest("hex");
  for (let attempt = 0; ; attempt++) {
    try {
      const created = await db.$transaction(async (tx) => {
        if (await tx.clientNote.findUnique({ where: { id: noteId }, select: { id: true } })) return null;

        // El correo tiene índice pero no es único. No adjuntar mensajes a una cuenta arbitraria.
        const matches = await tx.client.findMany({
          where: { ...visibleClientWhere, email: form.email },
          select: { id: true, businessId: true },
        });
        const ambiguous = new Set(matches.map(row => row.businessId ?? row.id)).size > 1;
        const existing = ambiguous ? undefined : matches[0];
        let lead = null;
        let clientId: string;
        if (existing) {
          clientId = existing.id;
        } else {
          const [firstName, ...rest] = form.name.split(" ");
          lead = await tx.client.create({
            data: {
              contactFirstName: firstName,
              contactLastName: rest.join(" "),
              companyName: form.company || form.name,
              email: form.email,
              phone: form.phone,
              status: "POTENCIAL",
              commercialStatus: "PROSPECTO",
              crmStage: "NEW",
            },
          });
          await linkImportedContact(tx, lead, { origin: "CAMPAIGN_WEB" });
          clientId = lead.id;
        }
        const sender = [form.name, form.company, form.email, form.phone].filter(Boolean).join("\n");
        await tx.clientNote.create({
          data: {
            id: noteId,
            clientId,
            executiveEmail: "web@smartpro.cl",
            title: ambiguous ? "Contacto web · revisar correo compartido" : "Contacto web · smartpro.cl",
            content: form.message + "\n\n" + sender,
          },
        });
        return lead;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      if (created) await notifyClientCreated(created);
      return;
    } catch (error) {
      if (attempt >= 4 || !retryableWrite(error)) throw error;
      await setTimeout(25 * 2 ** attempt + Math.random() * 25);
    }
  }
}
