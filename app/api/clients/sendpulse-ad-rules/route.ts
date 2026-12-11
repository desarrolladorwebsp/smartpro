import { Prisma } from "@prisma/client";
import { getCurrentAdminSession } from "@/lib/auth";
import { parseClientServiceInterests } from "@/lib/clients/service-interests";
import { prisma } from "@/lib/db";
import { parseSendpulseAdId, type SendpulseAdRule } from "@/lib/sendpulse/ad-rules";
import { sendpulseExecutiveScope } from "@/lib/sendpulse/executives";

async function hasAccess() {
  return (await getCurrentAdminSession())?.role === "ADMIN";
}

function unavailable() {
  return Response.json({ error: "No se pudieron guardar o consultar las reglas de SendPulse." }, { status: 503 });
}

function forbidden() {
  return Response.json({ error: "Solo administración puede configurar las reglas de SendPulse." }, { status: 403 });
}

export async function GET() {
  if (!await hasAccess()) return forbidden();
  if (!prisma) return unavailable();

  try {
    const records = await prisma.sendpulseAdRule.findMany({ orderBy: [{ title: "asc" }, { adId: "asc" }] });
    const rules: SendpulseAdRule[] = records.map((record) => ({
      ...record,
      serviceInterests: parseClientServiceInterests(record.serviceInterests) ?? [],
    }));
    return Response.json({ rules }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return unavailable();
  }
}

export async function PATCH(request: Request) {
  if (!await hasAccess()) return forbidden();
  if (!prisma) return unavailable();

  const input = await request.json().catch(() => null);
  const adId = parseSendpulseAdId(input?.adId);
  const title = typeof input?.title === "string" ? input.title.normalize("NFKC").trim() : "";
  const executiveEmail = typeof input?.executiveEmail === "string" ? input.executiveEmail.trim().toLowerCase() : null;
  const active: unknown = input?.active;
  const serviceInterests = parseClientServiceInterests(input?.serviceInterests);

  if (!adId || title.length > 160 || !executiveEmail || executiveEmail.length > 191 || !serviceInterests || typeof active !== "boolean") {
    return Response.json({ error: "Revisa el ID, el título y la ejecutiva seleccionada." }, { status: 400 });
  }

  try {
    const executive = await prisma.user.findFirst({
      where: { email: executiveEmail, ...sendpulseExecutiveScope }, select: { id: true },
    });
    if (!executive) {
      const saved = await prisma.sendpulseAdRule.findUnique({ where: { adId }, select: { executiveEmail: true } });
      if (active || saved?.executiveEmail !== executiveEmail) {
        return Response.json({ error: "Selecciona a una persona con cuenta activa." }, { status: 400 });
      }
    }

    const data = { title, executiveEmail, serviceInterests, active };
    const rule = input.create === true
      ? await prisma.sendpulseAdRule.create({ data: { adId, ...data } })
      : await prisma.sendpulseAdRule.update({ where: { adId }, data });
    return Response.json({ rule });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return Response.json({ error: "El anuncio ya está registrado. Abre su regla para editarla." }, { status: 409 });
    }
    return unavailable();
  }
}
