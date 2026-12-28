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

export function registerWebContact(form: ContactForm, requestId: string, reason: string | null = null) {
  const noteId = "web-" + createHash("sha256").update(JSON.stringify([requestId, form])).digest("hex");
  return saveContact(noteId, { form, reason });
}

export function reviewContact(id: string, state: "PENDING" | "SPAM", actor: string, release: boolean) {
  return saveContact(id, { state, actor, release });
}

type Intake = { form: ContactForm; reason: string | null } |
  { state: "PENDING" | "SPAM"; actor: string; release: boolean };

async function saveContact(noteId: string, input: Intake) {
  const db = getPrismaClient();
  if (!db) throw new Error("CRM no disponible");

  for (let attempt = 0; ; attempt++) {
    try {
      const result = await db.$transaction(async (tx) => {
        const review = await tx.contactReview.findUnique({ where: { id: noteId } });
        let form: ContactForm;
        if ("actor" in input) {
          if (!review || review.state !== input.state) return { status: "conflict" } as const;
          const changed = await tx.contactReview.updateMany({
            where: { id: noteId, state: input.state },
            data: { state: input.release ? "RELEASED" : "SPAM", reviewedBy: input.actor, reviewedAt: new Date() },
          });
          if (!changed.count) return { status: "conflict" } as const;
          if (!input.release) return { status: "spam" } as const;
          form = review;
        } else {
          if (review) return { status: "review" } as const;
          form = input.form;
        }
        if (await tx.clientNote.findUnique({ where: { id: noteId }, select: { id: true } })) return { status: "duplicate" } as const;
        if ("reason" in input && input.reason) {
          await tx.contactReview.create({ data: { ...input.form, id: noteId, reason: input.reason } });
          return { status: "review" } as const;
        }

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
        return { status: "saved", lead } as const;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      if (result.status === "saved" && result.lead) await notifyClientCreated(result.lead);
      return result.status;
    } catch (error) {
      if (attempt >= 4 || !retryableWrite(error)) throw error;
      await setTimeout(25 * 2 ** attempt + Math.random() * 25);
    }
  }
}
