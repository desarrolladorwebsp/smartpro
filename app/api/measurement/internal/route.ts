import { parseBrowserEvent, parseSession } from "@/lib/measurement/internal/contract";
import { allowedAnalyticsOrigin, rateAllowed, recordBrowserEvent } from "@/lib/measurement/internal/repository";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const maxBytes = 4096;

export async function POST(request: Request) {
  if (!allowedAnalyticsOrigin(request)) return new Response(null, { status: 403 });
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") return new Response(null, { status: 415 });
  if (Number(request.headers.get("content-length")) > maxBytes) return new Response(null, { status: 413 });
  const text = await request.text().catch(() => "");
  if (Buffer.byteLength(text) > maxBytes) return new Response(null, { status: 413 });
  let body;
  try { body = JSON.parse(text); } catch { return new Response(null, { status: 400 }); }
  const session = parseSession(body?.session);
  const event = parseBrowserEvent(body?.event);
  if (!session || !event) return new Response(null, { status: 400 });
  try {
    if (!await rateAllowed(request)) return new Response(null, { status: 429, headers: { "Retry-After": "60" } });
    return new Response(null, { status: await recordBrowserEvent(session, event) ? 204 : 409 });
  } catch { return new Response(null, { status: 503 }); }
}
