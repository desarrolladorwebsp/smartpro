type EmailAttachment = {
  filename: string;
  content: Buffer | string;
  contentType?: string;
};

export type SendEmailInput = {
  to: string | string[];
  cc?: string | string[];
  bcc?: string | string[];
  subject: string;
  text: string;
  html?: string;
  attachments?: EmailAttachment[];
  tags?: { name: string; value: string }[];
  idempotencyKey?: string;
};

export type SendEmailResult =
  | { delivered: true; provider: "resend"; id?: string }
  | { delivered: false; provider: "console" | "resend"; error?: string; uncertain?: boolean };

function normalizeRecipients(to: string | string[]): string[] {
  const recipients = (Array.isArray(to) ? to : [to])
    .map((item) => item.trim())
    .filter(Boolean);

  if (recipients.length === 0) {
    throw new Error("El destinatario del correo es obligatorio.");
  }

  return recipients;
}

function normalizeOptionalRecipients(to: string | string[] | undefined): string[] | undefined {
  if (to === undefined) return undefined;
  return normalizeRecipients(to);
}

function toResendAttachments(attachments: EmailAttachment[] | undefined) {
  if (!attachments?.length) {
    return undefined;
  }

  return attachments.map((attachment) => ({
    filename: attachment.filename,
    content: Buffer.isBuffer(attachment.content)
      ? attachment.content.toString("base64")
      : attachment.content,
    content_type: attachment.contentType,
  }));
}

export async function sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
  const subject = input.subject.trim();
  const text = input.text.trim();
  const html = input.html?.trim();

  if (!subject) {
    throw new Error("El asunto del correo es obligatorio.");
  }

  if (!text) {
    throw new Error("El texto plano del correo es obligatorio.");
  }

  const to = normalizeRecipients(input.to);
  const cc = normalizeOptionalRecipients(input.cc);
  const bcc = normalizeOptionalRecipients(input.bcc);
  const from = process.env.EMAIL_FROM?.trim() || "SmartPro <no-reply@smartpro.cl>";
  const resendApiKey = process.env.RESEND_API_KEY?.trim();
  const attachments = toResendAttachments(input.attachments);

  if (!resendApiKey) {
    console.info("[smartpro:email] Correo no enviado: RESEND_API_KEY no configurada.", {
      to,
      subject,
      attachments: attachments?.map((item) => item.filename),
    });
    return { delivered: false, provider: "console" };
  }

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        "Content-Type": "application/json",
        ...(input.idempotencyKey ? { "Idempotency-Key": input.idempotencyKey } : {}),
      },
      body: JSON.stringify({
        from,
        to,
        ...(cc ? { cc } : {}),
        ...(bcc ? { bcc } : {}),
        subject,
        text,
        ...(html ? { html } : {}),
        ...(attachments ? { attachments } : {}),
        ...(input.tags?.length ? { tags: input.tags } : {}),
      }),
    });

    if (!response.ok) {
      const message = await response.text();
      console.error("[smartpro:email] Error al enviar correo", message);
      return { delivered: false, provider: "resend", error: message, ...(response.status >= 500 ? { uncertain: true } : {}) };
    }

    const result = await response.json().catch(() => null);
    const id = typeof result?.id === "string" && result.id.length <= 191 ? result.id : undefined;
    return { delivered: true, provider: "resend", ...(id ? { id } : {}) };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Error de red al enviar el correo.";
    console.error("[smartpro:email] Error al enviar correo", message);
    return { delivered: false, provider: "resend", error: message, uncertain: true };
  }
}

export async function sendPlainTextEmail(input: Omit<SendEmailInput, "html" | "attachments">) {
  return sendEmail(input);
}
