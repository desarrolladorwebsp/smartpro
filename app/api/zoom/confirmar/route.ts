import { confirmAttendance } from "@/lib/zoom-reminders";

export async function POST(request: Request) {
  if (request.headers.get("content-type") !== "text/plain") return new Response(null, { status: 415 });
  const accepted = await confirmAttendance(await request.text());
  return Response.json({ accepted }, { status: accepted ? 200 : 409 });
}
