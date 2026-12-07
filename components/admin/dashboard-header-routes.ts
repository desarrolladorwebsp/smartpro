import type { DashboardPageHeaderProps } from "@/components/admin/DashboardPageHeader";

const pages: Record<string, DashboardPageHeaderProps> = {
  "/dashboard": {
    icon: "dashboard",
    eyebrow: "Gestión operativa",
    title: "Resumen",
    action: { label: "Ver periodo", icon: "calendario" },
  },
  "/dashboard/clientes": {
    icon: "clientes",
    eyebrow: "Gestión de clientes",
    title: "Clientes",
    action: { label: "Nuevo cliente" },
  },
  "/dashboard/calendario": {
    icon: "calendario",
    eyebrow: "Agenda comercial",
    title: "Calendario",
    action: { label: "Agendar actividad" },
  },
  "/dashboard/actividades": {
    icon: "actividades",
    eyebrow: "Agenda del equipo",
    title: "Actividades",
    action: { label: "Nueva actividad" },
  },
  "/dashboard/cotizaciones": {
    icon: "cotizaciones",
    eyebrow: "Gestión comercial",
    title: "Cotizaciones",
    action: { label: "Nueva cotización" },
  },
  "/dashboard/autorizaciones": {
    icon: "autorizaciones",
    eyebrow: "Gestión documental",
    title: "Autorizaciones",
    action: { label: "Nueva autorización" },
  },
  "/dashboard/servicios": {
    icon: "servicios",
    eyebrow: "Catálogo",
    title: "Gestión de servicios",
    action: { label: "Nuevo servicio" },
  },
  "/dashboard/hosting": {
    icon: "hosting",
    eyebrow: "Panel administrativo",
    title: "Hosting",
    action: { label: "Nuevo hosting" },
  },
  "/dashboard/portafolios": {
    icon: "portafolios",
    eyebrow: "Sitio público",
    title: "Portafolios",
  },
  "/dashboard/ventas": {
    icon: "ventas",
    eyebrow: "Gestión comercial",
    title: "Ventas",
    action: { label: "Nueva venta" },
  },
  "/dashboard/ejecutivos": {
    icon: "ejecutivos",
    eyebrow: "Equipo interno",
    title: "Ejecutivos",
    action: { label: "Invitar ejecutivo" },
  },
  "/dashboard/apis": {
    icon: "apis",
    eyebrow: "Conexiones",
    title: "APIs",
    action: { label: "Comprobar de nuevo", icon: "refresh", variant: "secondary" },
  },
  "/dashboard/agencias": {
    icon: "agencias",
    eyebrow: "Gestión comercial",
    title: "Agencias",
    action: { label: "Agregar agencia" },
  },
  "/dashboard/notificaciones": {
    icon: "notificaciones",
    eyebrow: "Seguimiento operativo",
    title: "Notificaciones",
  },
};

const details: Record<string, DashboardPageHeaderProps> = {
  ventas: {
    icon: "ventas",
    eyebrow: "Venta",
    title: "Detalle de venta",
    action: { label: "Volver", icon: "back", variant: "secondary" },
  },
  cotizaciones: {
    icon: "cotizaciones",
    eyebrow: "Cotización",
    title: "Detalle de cotización",
    action: { label: "Volver", icon: "back", variant: "secondary" },
  },
  compras: {
    icon: "compras",
    eyebrow: "Compra",
    title: "Detalle de compra",
    action: { label: "Volver", icon: "back", variant: "secondary" },
  },
  portafolios: {
    icon: "portafolios",
    eyebrow: "Portafolio",
    title: "Proyectos",
    secondaryAction: { label: "Volver", icon: "back", variant: "secondary" },
    action: { label: "Nuevo proyecto" },
  },
  apis: {
    icon: "apis",
    eyebrow: "Conexiones",
    title: "Detalle de API",
    secondaryAction: { label: "Volver", icon: "back", variant: "secondary" },
    action: { label: "Comprobar de nuevo", icon: "refresh", variant: "secondary" },
  },
};

export function getDashboardHeaderDefaults(pathname: string): DashboardPageHeaderProps | null {
  const path = pathname.replace(/\/+$/, "");
  if (Object.hasOwn(pages, path)) return pages[path];

  const section = /^\/dashboard\/([^/]+)\/[^/]+$/.exec(path)?.[1];
  return section && Object.hasOwn(details, section) ? details[section] : null;
}
