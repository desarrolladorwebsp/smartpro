import { NextResponse } from "next/server";

import { prisma } from "@/lib/db";
import { calendarMinuteInChile } from "@/lib/calendar-slots";
import { requireAdminSession } from "@/lib/auth";
import { listDashboardNotifications } from "@/lib/notifications/dashboard";
import { isAdminNotificationType } from "@/lib/notifications/types";

export async function GET(request: Request) {
  let session;
  try {
    session = await requireAdminSession();
  } catch {
    return NextResponse.json({ error: "No se pudieron cargar las notificaciones." }, { status: 401 });
  }

  const url = new URL(request.url);
  const unreadOnly = url.searchParams.get("unread") === "1";
  const typeParam = url.searchParams.get("type") ?? "ALL";
  const query = url.searchParams.get("q") ?? "";
  const limitParam = Number(url.searchParams.get("limit") ?? "200");
  const type = isAdminNotificationType(typeParam) ? typeParam : "ALL";

  try {
    const data = await listDashboardNotifications(session, { unreadOnly, type, query, limit: Number.isFinite(limitParam) ? limitParam : 200 });
    const headers = { "Cache-Control": "no-store" };
    if (url.searchParams.get("posts") !== "1" || !prisma) return NextResponse.json(data, { headers });
    const now = calendarMinuteInChile();
    const upcoming = await prisma.socialPublication.findMany({
      where: { ownerId: session.id, status: { not: "PUBLISHED" }, deletedAt: null,
        scheduledAt: { gte: new Date(now - 60 * 60000), lte: new Date(now + 30 * 60000) } },
      select: { id: true, title: true, network: true, scheduledAt: true },
      orderBy: { scheduledAt: "asc" },
    }).catch(() => {
      console.error("[smartpro:notifications] No se pudieron consultar las publicaciones próximas.");
      return [];
    });
    return NextResponse.json({ ...data, upcoming: upcoming.map(post => ({
      id: post.id, title: post.title, network: post.network, late: post.scheduledAt.getTime() < now,
      date: post.scheduledAt.toISOString().slice(0,10), time: post.scheduledAt.toISOString().slice(11,16),
    })) }, { headers });
  } catch (error) {
    console.error("[smartpro:notifications:list]", error);
    return NextResponse.json({ error: "No se pudieron cargar las notificaciones." }, { status: 500 });
  }
}
