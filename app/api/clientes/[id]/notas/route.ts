import { NextResponse } from "next/server";
import { getCurrentAdminSession } from "@/lib/auth";
import { accountApiError } from "@/lib/clients/account-repository";
import { createAccountNote, editAccountNote } from "@/lib/clients/repository";

async function saveNote(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getCurrentAdminSession();
  if (!session) return NextResponse.json({ error: "Inicia sesión." }, { status: 401 });
  try {
    const { id } = await params;
    const body = await request.json();
    const content = typeof body?.content === "string" ? body.content : "";
    const title = typeof body?.title === "string" ? body.title : "";
    if (request.method === "PATCH") {
      if (typeof body?.noteId !== "string" || !body.noteId) return NextResponse.json({ error: "Selecciona una nota." }, { status: 400 });
      const updated = await editAccountNote(id, body.noteId, { title, content }, session.email);
      if (!updated) return NextResponse.json({ error: "La nota no está disponible para edición." }, { status: 404 });
      return NextResponse.json({ updated });
    }
    const note = await createAccountNote(id, { title, content }, session.email);
    return NextResponse.json({ note }, { status: 201 });
  } catch (error) {
    const result = accountApiError(error);
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
}

export { saveNote as POST, saveNote as PATCH };
