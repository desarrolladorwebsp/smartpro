import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";

import { sendEmail, type SendEmailInput } from "@/lib/email/resend";

export async function sendAuthorizationEmail(input: SendEmailInput): Promise<boolean> {
  const capture = process.env.AUTHORIZATION_MAIL_CAPTURE_DIR;
  if (process.env.NODE_ENV === "development" && capture && isAbsolute(capture)) {
    const appUrl = new URL(process.env.APP_URL ?? "http://127.0.0.1");
    if (!["127.0.0.1", "localhost", "[::1]"].includes(appUrl.hostname)) {
      throw new Error("La captura de correos requiere una dirección local.");
    }
    await writeFile(join(capture, `${Date.now()}-${randomUUID()}.json`), JSON.stringify({
      to: input.to,
      subject: input.subject,
      text: input.text,
      attachments: input.attachments?.map(({ filename, content }) => ({
        filename,
        content: Buffer.isBuffer(content) ? content.toString("base64") : content,
      })),
    }), { flag: "wx", mode: 0o600 });
    return true;
  }

  return (await sendEmail(input)).delivered;
}
