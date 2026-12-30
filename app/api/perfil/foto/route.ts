import { getCurrentAdminSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { readPhoto } from "@/lib/executives/profile";

export async function GET(request: Request) {
  const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
    "Cross-Origin-Resource-Policy": "same-origin" };
  if (!await getCurrentAdminSession() || !prisma) return new Response(null, { status: 401, headers });
  const params = new URL(request.url).searchParams;
  const photo = await readPhoto(prisma, params.get("id") ?? "", params.get("v") ?? "");
  if (!photo) return new Response(null, { status: 404, headers });
  return new Response(new Uint8Array(photo), { headers: { ...headers, "Content-Type": "image/webp" } });
}
