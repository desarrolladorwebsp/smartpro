import { getCurrentAdminSession } from "@/lib/auth";
import { authorizationFailure, authorizationHeaders, authorizationJson } from "@/lib/authorizations/http";
import { authorizationFileName } from "@/lib/authorizations/pdf";
import { getAuthorizationForStaff, getManualAuthorizationPdf, readSignedAuthorizationPdf } from "@/lib/authorizations/repository";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getCurrentAdminSession();
  if (!session) return authorizationJson({ error: "Inicia sesión para descargar la autorización." }, 401);
  try {
    const record = await getAuthorizationForStaff((await params).id, session);
    const manual = new URL(request.url).searchParams.get("mode") === "manual";
    const bytes = manual ? await getManualAuthorizationPdf(record) : readSignedAuthorizationPdf(record);
    const filename = authorizationFileName(record.id).replace(/\.pdf$/, manual ? "-para-firmar.pdf" : ".pdf");
    return new Response(new Uint8Array(bytes), { headers: {
      ...authorizationHeaders,
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "X-Content-Type-Options": "nosniff",
    } });
  } catch (error) {
    return authorizationFailure(error);
  }
}
