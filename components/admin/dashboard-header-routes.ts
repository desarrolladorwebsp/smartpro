import type { DashboardPageHeaderProps } from "@/components/admin/DashboardPageHeader";

const pages: Record<string, DashboardPageHeaderProps> = {
  "/dashboard": {
    icon: "dashboard",
    eyebrow: "Gestión operativa",
    title: "Resumen",
    action: { label: "Ver periodo", icon: "calendario" },
  },
  "/dashboard/clientes/spam": {
    icon: "clientes",
    eyebrow: "Gestión de clientes",
    title: "Revisión de contactos web",
    action: { label: "Volver a clientes", icon: "back", href: "/dashboard/clientes" },
  },
  "/dashboard/clientes": {
    icon: "clientes",
    eyebrow: "Gestión de clientes",
    title: "Clientes",
    action: { label: "Nuevo cliente" },
  },
  "/dashboard/calendario": {
    icon: "actividades",
    eyebrow: "Agenda del equipo",
    title: "Calendario",
    action: { label: "Nuevo" },
  },
  "/dashboard/calendario/clasico": {
    icon: "calendario",
    eyebrow: "Agenda comercial",
    title: "Calendario",
    action: { label: "Agendar actividad" },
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
  "/dashboard/analitica": {
    icon: "analitica",
    eyebrow: "Marketing y SEO",
    title: "Analítica web",
  },
  "/dashboard/ejecutivos": {
    icon: "ejecutivos",
    eyebrow: "Equipo interno",
    title: "Ejecutivos",
    action: { label: "Invitar ejecutivo" },
  },
  "/dashboard/apis/analitica": { icon: "analitica", eyebrow: "Conexiones", title: "Analítica de sitios web" },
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

export const clientDetailHeader = {
  icon: "clientes",
  eyebrow: "Gestión de clientes",
  title: "Ficha del cliente",
  action: { label: "Volver a clientes", icon: "back", href: "/dashboard/clientes" },
} as const satisfies DashboardPageHeaderProps;

const details: Record<string, DashboardPageHeaderProps> = {
  clientes: clientDetailHeader,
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
  if (/^\/dashboard\/clientes\/ficha\/[^/]+$/.test(path)) return clientDetailHeader;

  const section = /^\/dashboard\/([^/]+)\/[^/]+$/.exec(path)?.[1];
  return section && Object.hasOwn(details, section) ? details[section] : null;
}
