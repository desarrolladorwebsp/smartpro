import { randomInt } from "node:crypto";

const earlyMinutes = 5;

export function newZoomMeetingAccess() {
  // Zoom admite hasta diez caracteres. No depender de que la cuenta genere un código.
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#";
  let password: string;
  do {
    password = Array.from({ length: 10 }, () => alphabet[randomInt(alphabet.length)]).join("");
  } while (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/\d/.test(password) || !/[!@#]/.test(password));

  return {
    password,
    settings: { use_pmi: false, waiting_room: false, join_before_host: true, jbh_time: earlyMinutes },
  };
}

// Las políticas de la cuenta pueden prevalecer sobre lo solicitado al crear la reunión.
export function zoomAccessNotice(settings?: {
  join_before_host?: boolean; waiting_room?: boolean; jbh_time?: number; use_pmi?: boolean; meeting_authentication?: boolean;
}) {
  if (settings?.join_before_host === true && settings.waiting_room === false && settings.use_pmi !== true) {
    const minutes = settings.jbh_time;
    const when = minutes === 0 ? " en cualquier momento"
      : minutes === 5 || minutes === 10 || minutes === 15 ? ` desde ${minutes} minutos antes` : "";
    const account = settings.meeting_authentication
      ? "Zoom exige iniciar sesión. Usa tu propia cuenta."
      : "Usa tu propia cuenta de Zoom o entra como invitado.";
    return `Los invitados pueden entrar sin anfitrión${when}. ${account}`;
  }
  return "Zoom no confirmó el ingreso sin anfitrión. Revisa la sala de espera y el acceso anticipado en Zoom.";
}
