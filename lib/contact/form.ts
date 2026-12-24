export type ContactForm = {
  name: string;
  phone: string;
  email: string;
  company: string;
  message: string;
};

export type ContactErrors = Partial<Record<keyof ContactForm, string>>;

export function validateContactForm(form: ContactForm): ContactErrors {
  const errors: ContactErrors = {};
  if (!form.name.trim() || form.name.length > 191) errors.name = "Ingresa tu nombre (máximo 191 caracteres).";
  if (form.company.length > 191) errors.company = "La empresa puede tener hasta 191 caracteres.";
  const digits = form.phone.replace(/\D/g, "");
  if (form.phone.length > 40 || !/^\+?[\d ().-]+$/.test(form.phone.trim()) || digits.length < 8 || digits.length > 15) {
    errors.phone = "Ingresa un teléfono o WhatsApp válido, con 8 a 15 dígitos.";
  }
  if (form.email.length > 191 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
    errors.email = "Ingresa un correo electrónico válido.";
  }
  if (form.message.trim().length < 10 || form.message.length > 500) {
    errors.message = "Cuéntanos sobre tu proyecto en 10 a 500 caracteres.";
  }
  return errors;
}

export function parseContactForm(body: unknown): ContactForm | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const { name, phone, email, company = "", message } = body as Record<string, unknown>;
  if (typeof name !== "string" || typeof phone !== "string" || typeof email !== "string" ||
      typeof company !== "string" || typeof message !== "string") return null;

  const form = {
    name: name.trim().replace(/\s+/g, " "),
    phone: phone.trim(),
    email: email.trim().toLowerCase(),
    company: company.trim().replace(/\s+/g, " "),
    message: message.trim(),
  };
  return Object.keys(validateContactForm(form)).length ? null : form;
}
