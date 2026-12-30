import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { zipSync, strToU8 } from "fflate";
import { actions, goals, pages, channels, devices } from "./contract";
import { buildOpenApiDocument } from "../../api/v1/openapi";

export async function createKit(domain: string, goal: string, base: string) {
  const files: Record<string, Uint8Array> = {};
  for (const name of ["browser.mjs", "server.mjs", "verify.mjs"]) {
    const source = await readFile(join(process.cwd(), "docs/api/analytics-kit", name), "utf8");
    files[name] = strToU8(
      source
        .replaceAll("__SMARTPRO_BASE__", base)
        .replaceAll("__CLIENT_DOMAIN__", domain)
        .replaceAll("__CHANNELS__", JSON.stringify(channels))
        .replaceAll("__DEVICES__", JSON.stringify(devices))
        .replaceAll("__ALLOWED_ACTIONS__", JSON.stringify(actions))
        .replaceAll("__ALLOWED_PAGES__", JSON.stringify(pages)),
    );
  }
  const spec = buildOpenApiDocument(base);
  const paths = Object.fromEntries(
    Object.entries(spec.paths).filter(([route]) => route.startsWith("/api/v1/analytics/")),
  );
  files["openapi.json"] = strToU8(JSON.stringify({ ...spec, paths }, null, 2));
  files[".env.example"] = strToU8("SMARTPRO_ANALYTICS_SECRET=\n");
  const recommended =
    goal === "sales"
      ? "view_content → cart_start → checkout_start → payment_started → purchase"
      : goal === "bookings"
        ? "schedule_click → booking"
        : "form_view → form_start → form_attempt → form_submitted → lead";
  files["AGENTS.md"] = strToU8(`# SmartPro · ${domain}

Objetivo de ${goals[goal as keyof typeof goals]}. Secuencia sugerida de eventos
${recommended}

1. Usa Node 22 o adapta el contrato openapi.json al servidor. Destino fijo ${base}.
   Guarda SMARTPRO_ANALYTICS_SECRET exclusivamente en el gestor de secretos del servidor.
   Nunca la imprimas, la pegues en un chat, la incluyas en el repositorio ni la exportes al navegador.
2. Ejecuta node --env-file=.env.local verify.mjs. Debe indicar el dominio correcto sin crear una visita.
   Si falla, detén la instalación. Una clave corresponde solo a un dominio.
3. Monta POST /api/medicion en https://${domain}. Importa receive desde server.mjs y devuelve
   receive(request, {consented, withinLimit}). Implementa ambas funciones del lado servidor.
   La primera debe verificar el consentimiento registrado para la sesión. La segunda debe limitar
   por sesión y origen de red de confianza. Restringe el tamaño a 16 KiB en el servidor.
4. Solo con consentimiento carga browser.mjs y llama una vez a startAnalytics(() => permisoVigente()).
   Al retirar el permiso llama a tracker.stop(true). En navegación SPA reinicia por vista con stop()
   y startAnalytics. Clasifica nuevas rutas con una categoría permitida. Evita rutas privadas.
   Marca botones con data-sp-event="contact_click" o "schedule_click".
   Usa tracker.track("form_submitted") solo tras respuesta satisfactoria y tracker.track("form_error") al fallar.
   Otros eventos de negocio necesitan conectar tracker.track al resultado de cada acción.
5. Para atribuir la conversión pasa solo tracker.context() en el flujo del formulario, reserva o pago.
   Valida el consentimiento vigente y el contexto en el servidor. Tras confirmar la operación usa
   confirmConversion({ ...contextoValidado, id, name: "lead" }) o booking o purchase (con value en CLP).
   Genera un UUID v4 aleatorio para id y persístelo con la operación. Reintenta siempre con el mismo id.
   Nunca dejes al navegador elegir una conversión, un monto ni la ruta del API.
   No envíes textos, identificadores de clientes, datos de salud, contenidos de formularios ni URLs.
6. Prueba en un entorno de desarrollo con datos ficticios. Confirma primero el dominio, luego una visita
   y la actualización del último evento con verify.mjs y en el panel. Prueba la retirada del consentimiento.
   Las métricas no deben impedir enviar formularios ni pagar. Un error de red requiere reintento acotado.
`);
  return zipSync(files);
}
