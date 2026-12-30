import {
  actions,
  conversions,
  pages,
  maxBatch,
  uuidV4,
  channels,
  devices,
} from "../../measurement/external/contract";

const uuid = { type: "string", format: "uuid", pattern: uuidV4.source };
function event(confirmed: boolean) {
  return {
    type: "object",
    additionalProperties: false,
    required: ["id", "visitorId", "sessionId", "path", "name"],
    properties: {
      id: uuid,
      visitorId: uuid,
      sessionId: uuid,
      device: { type: "string", enum: devices },
      channel: { type: "string", enum: channels },
      path: { type: "string", enum: pages },
      name: { type: "string", enum: confirmed ? conversions : actions },
      value: {
        type: "integer",
        minimum: 1,
        maximum: 1e10,
        description:
          "Obligatorio solo para purchase (CLP), visible_time (1–3600 segundos) y scroll_depth (25,50,75,90).",
      },
    },
    allOf: [
      {
        if: { properties: { name: { enum: ["purchase", "scroll_depth", "visible_time"] } } },
        then: { required: ["value"] },
        else: { not: { required: ["value"] } },
      },
      {
        if: { properties: { name: { const: "visible_time" } } },
        then: { properties: { value: { maximum: 3600 } } },
      },
      {
        if: { properties: { name: { const: "scroll_depth" } } },
        then: { properties: { value: { enum: [25, 50, 75, 90] } } },
      },
    ],
  };
}
export function analyticsPaths(errors: Record<string, unknown>) {
  return Object.fromEntries(
    ["events", "batch", "conversions", "verify"].map((op) => {
      const verify = op === "verify";
      const schema =
        op === "batch"
          ? {
              type: "object",
              additionalProperties: false,
              required: ["events"],
              properties: { events: { type: "array", items: event(false), minItems: 1, maxItems: maxBatch } },
            }
          : event(op === "conversions");
      const parameters: Record<string, unknown>[] = [
        {
          name: "X-SmartPro-Site",
          in: "header",
          required: true,
          description: "Dominio exacto registrado, sin protocolo ni ruta.",
          schema: { type: "string" },
        },
        { name: "X-SmartPro-Timestamp", in: "header", required: true, schema: { type: "string" } },
        { name: "X-SmartPro-Signature", in: "header", required: true, schema: { type: "string" } },
      ];
      if (!verify)
        parameters.push({
          name: "Idempotency-Key",
          in: "header",
          required: true,
          description: "SHA-256 hexadecimal del cuerpo exacto",
          schema: { type: "string", pattern: "^[a-f0-9]{64}$" },
        });
      const data = verify
        ? {
            type: "object",
            properties: {
              domain: { type: "string" },
              connected: { type: "boolean" },
              lastEventAt: { type: ["string", "null"], format: "date-time" },
            },
          }
        : { type: "object", properties: { accepted: { type: "integer" }, duplicates: { type: "integer" } } };
      return [
        "/api/v1/analytics/" + op,
        {
          [verify ? "get" : "post"]: {
            tags: ["Analítica"],
            operationId: "analytics_" + op,
            summary: (
              {
                verify: "Verificar conexión sin crear eventos",
                events: "Registrar interacción",
                batch: "Registrar interacciones",
                conversions: "Confirmar conversión desde el servidor",
              } as Record<string, string>
            )[op],
            description:
              "Solo servidor. Permiso exclusivo analytics:write. Sin Origin ni URL de consulta. Sin datos personales. Máximo 16 KiB. Reutilizar los UUID al reintentar.",
            parameters,
            ...(verify ? {} : { requestBody: { required: true, content: { "application/json": { schema } } } }),
            responses: {
              ...errors,
              "200": {
                description: "Procesado",
                content: {
                  "application/json": {
                    schema: { type: "object", properties: { data, meta: { $ref: "#/components/schemas/Meta" } } },
                  },
                },
              },
              "400": { description: "Solicitud inválida" },
              "409": { description: "Conflicto de identificación" },
              "422": { description: "Evento inválido" },
            },
          },
        },
      ];
    }),
  );
}
