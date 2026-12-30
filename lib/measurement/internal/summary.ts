import type { AnalyticsReport } from "./report";

export function formSteps(report: AnalyticsReport): [string, number][] {
  return [
    ["Visitas con página vista", report.measuredSessions],
    ["Vieron el formulario", report.formViews],
    ["Empezaron a completarlo", report.forms],
    ["Intentaron enviarlo", report.attempts],
    ["Enviaron el formulario", report.completed],
    ["Con consulta confirmada", report.formConversions],
  ];
}

export function formOutcomes(report: AnalyticsReport): [string, number][] {
  return [
    ["Vieron el formulario y no empezaron", report.formViews - report.forms],
    ["Empezaron y siguen activos sin enviar", report.activeForms],
    ["Abandonaron después de empezar", report.abandonedForms],
    ["Con algún error de validación", report.invalid],
    ["Con algún fallo de envío", report.failed],
  ];
}

export function commerceSteps(report: AnalyticsReport): [string, number][] {
  return [
    ["Carrito o checkout", report.carts],
    ["Checkout", report.checkouts],
    ["Inicio de pago", report.payments],
    ["Carritos abandonados", report.abandonedCarts],
  ];
}

type Cell = string | number | null;
function cell(value: Cell) {
  if (typeof value === "number") return String(value).replace(".", ",");
  const text = (value ?? "").replace(/[\r\n\t]/g, " ");
  const safe = /^\s*[=+@-]/.test(text) ? "'" + text : text;
  return '"' + safe.replaceAll('"', '""') + '"';
}

export function reportCsv(domain: string, since: Date, now: Date, r: AnalyticsReport) {
  const rows: Cell[][] = [
    ["Sitio", domain], ["Desde UTC", since.toISOString()], ["Hasta UTC", now.toISOString()],
    [], ["Resumen", "Valor"],
    ["Visitantes por navegador", r.visitors], ["Sesiones", r.sessions], ["Vistas", r.totalViews],
    ["Tiempo visible en segundos", r.visibleSeconds], ["Abandono de sesión (%)", r.abandonment],
    ["Finalización de formulario (%)", r.formRate], ["Consultas confirmadas", r.leads],
    ["Reservas confirmadas", r.bookings], ["Compras confirmadas", r.purchases], ["Ingresos CLP", r.revenue], ["Conversión (%)", r.conversionRate],
    [], ["Formulario", "Sesiones"], ...formSteps(r), ...formOutcomes(r),
    [], ["Último campo antes del abandono", "Sesiones"], ...r.exits.map(x => [x.label, x.count]),
    [], ["Comercio", "Sesiones"], ...commerceSteps(r),
    [], ["Fuente", "Campaña", "Anuncio", "Sesiones", "Inicios", "Envíos", "Compras"],
    ...r.campaigns.map(x => [x.source, x.campaign, x.ad, x.sessions, x.forms, x.completed, x.purchases]),
    [], ["Canal", "Fuente", "Sesiones"], ...r.origins.map(x => [x.channel, x.source, x.count]),
    [], ["Pantalla", "Sesiones"], ...r.devices.map(x => [x.label, x.count]),
    [], ["Interacción", "Eventos"], ...r.interactions.map(x => [x.label, x.count]),
    [], ["Día en Chile", "Sesiones", "Vistas"], ...r.trend.map(x => [x.day, x.sessions, x.views]),
    [], ["Página", "Vistas"], ...r.pages.map(x => [x.label, x.count]),
    [], ["Página de entrada", "Sesiones", "Consultas", "Compras", "Conversión (%)"],
    ...r.landingPages.map(x => [x.path, x.sessions, x.leads, x.orders, x.rate]),
    [], ["Rendimiento", "Percentil 75", "Muestras"], ...r.vitalDetails.map(x => [x.metric, x.p75, x.samples]),
    [], ["Ruta", "Errores 404"], ...r.errors.map(x => [x.label, x.count]),
  ];
  return "\uFEFF" + rows.map(row => row.map(cell).join(";")).join("\r\n") + "\r\n";
}
