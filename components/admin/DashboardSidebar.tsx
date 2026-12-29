"use client";

import { useEffect, useId, useRef, useState } from "react";
import Image from "next/image";
import Link, { useLinkStatus } from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import {
  Building2,
  ChartNoAxesCombined,
  CalendarDays,
  FileCheck2,
  FileText,
  Images,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Server,
  ShoppingBag,
  UserCog,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { useDashboardHeaderNavigation, useDashboardHeaderPendingPath } from "./DashboardPageHeader";

type HeaderNavigation = ReturnType<typeof useDashboardHeaderNavigation>;

const NAV_ITEMS = [
  { label: "Resumen", href: "/dashboard", icon: LayoutDashboard, adminOnly: false },
  { label: "Clientes", href: "/dashboard/clientes", icon: Users, adminOnly: false },
  { label: "Calendario", href: "/dashboard/calendario", icon: CalendarDays, adminOnly: false },
  { label: "Cotizaciones", href: "/dashboard/cotizaciones", icon: FileText, adminOnly: false },
  { label: "Autorizaciones", href: "/dashboard/autorizaciones", icon: FileCheck2, adminOnly: false },
  { label: "Servicios", href: "/dashboard/servicios", icon: Package, adminOnly: false },
  { label: "Hosting", href: "/dashboard/hosting", icon: Server, adminOnly: false },
  { label: "Portafolios", href: "/dashboard/portafolios", icon: Images, adminOnly: false },
  { label: "Ventas", href: "/dashboard/ventas", icon: ShoppingBag, adminOnly: false },
  { label: "Analítica web", href: "/dashboard/analitica", icon: ChartNoAxesCombined, adminOnly: true },
  { label: "Ejecutivos", href: "/dashboard/ejecutivos", icon: UserCog, adminOnly: true },
  { label: "APIs", href: "/dashboard/apis", icon: KeyRound, adminOnly: true },
  { label: "Agencias", href: "/dashboard/agencias", icon: Building2, adminOnly: true },
] as const;

const sidebarSurfaceStyle = "bg-[linear-gradient(180deg,_#14142c_0%,_#101024_58%,_#0c0c1c_100%)] text-white";
const desktopSidebarFrameStyle = "hidden shrink-0 lg:sticky lg:top-0 lg:block lg:h-screen";
const desktopSidebarExpandedStyle = `w-52 xl:w-56 2xl:w-64 ${sidebarSurfaceStyle}`;
const mobileHeaderStyle = "sticky top-0 z-40 flex h-16 items-center justify-between border-b border-border bg-navy px-4 lg:hidden";
const sidebarPanelStyle = "flex h-full min-h-0 flex-1 flex-col px-3 pb-4 pt-4 2xl:px-4";
const sidebarBrandStyle = "mb-4 px-1";
const sidebarNavStyle = "min-h-0 flex-1 space-y-1 overflow-y-auto pr-1 [scrollbar-width:thin]";
const sidebarNavItemStyle = "flex min-h-10 items-center gap-2.5 rounded-xl px-3 2xl:min-h-11";
const sidebarFooterStyle = "mt-auto space-y-2 border-t border-white/10 pt-3";
const sidebarAccountStyle = "flex items-center gap-2.5 rounded-xl px-1 py-1.5";

function SidebarBrand() {
  return (
    <Image
      src="/images/logo/logo-smartpro-full.png"
      alt="SmartPro"
      width={168}
      height={56}
      loading="eager"
      className="h-auto max-w-full"
    />
  );
}

function isNavItemActive(pathname: string, href: string) {
  if (href === "/dashboard") {
    return pathname === "/dashboard";
  }

  if (href === "/dashboard/ventas") {
    return pathname === href || pathname.startsWith(`${href}/`) || pathname.startsWith("/dashboard/compras");
  }

  return pathname === href || pathname.startsWith(`${href}/`);
}

function getEmailInitials(email: string) {
  const local = email.split("@")[0]?.trim() || "AD";
  const parts = local.split(/[._-]+/).filter(Boolean);

  if (parts.length >= 2) {
    return `${parts[0][0] ?? ""}${parts[1][0] ?? ""}`.toUpperCase();
  }

  return local.slice(0, 2).toUpperCase();
}

type DashboardSidebarProps = {
  adminEmail: string;
  role?: "ADMIN" | "EXECUTIVE";
};

export function DashboardSidebar({ adminEmail, role = "ADMIN" }: DashboardSidebarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const prepareHeader = useDashboardHeaderNavigation();
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [isDesktopOpen, setIsDesktopOpen] = useState(true);
  const drawerId = useId();
  const desktopSidebarId = useId();
  const desktopToggleLabel = isDesktopOpen ? "Ocultar menú" : "Mostrar menú";
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  function closeMobileMenu() {
    setIsMobileOpen(false);
  }

  async function handleLogout() {
    await fetch("/api/admin/logout", { method: "POST" });
    router.push("/login");
  }

  useEffect(() => {
    if (!isMobileOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const frame = window.requestAnimationFrame(() => {
      closeButtonRef.current?.focus();
    });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsMobileOpen(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.cancelAnimationFrame(frame);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isMobileOpen]);

  return (
    <>
      <header className={mobileHeaderStyle}>
        <Link href="/dashboard" prefetch onClick={closeMobileMenu} onNavigate={(event) => prepareHeader("/dashboard", event)} aria-label="Ir al resumen del dashboard" className="flex min-w-0 items-center">
          <SidebarBrand />
        </Link>

        <button
          ref={menuButtonRef}
          type="button"
          aria-label={isMobileOpen ? "Cerrar menú de navegación" : "Abrir menú de navegación"}
          aria-expanded={isMobileOpen}
          aria-controls={drawerId}
          onClick={() => setIsMobileOpen((current) => !current)}
          className="inline-flex h-11 w-11 items-center justify-center rounded-2xl border border-white/10 bg-white/5 text-white transition hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/70"
        >
          {isMobileOpen ? <X size={18} /> : <Menu size={18} />}
        </button>
      </header>

      <div className={`${desktopSidebarFrameStyle} ${isDesktopOpen ? desktopSidebarExpandedStyle : "w-14"}`}>
        <button
          type="button"
          aria-label={desktopToggleLabel}
          title={desktopToggleLabel}
          aria-expanded={isDesktopOpen}
          aria-controls={desktopSidebarId}
          onClick={() => setIsDesktopOpen((current) => !current)}
          className={`absolute top-4 inline-flex size-11 items-center justify-center rounded-xl border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/70 ${isDesktopOpen
            ? "right-3 border-white/15 bg-white/5 text-white hover:bg-white/10 2xl:right-4"
            : "right-1.5 border-border bg-white text-primary shadow-sm hover:bg-primary/5"}`}
        >
          {isDesktopOpen ? <PanelLeftClose size={18} aria-hidden="true" /> : <PanelLeftOpen size={18} aria-hidden="true" />}
        </button>
        <aside id={desktopSidebarId} hidden={!isDesktopOpen} className="h-full">
          <SidebarPanel
            adminEmail={adminEmail}
            role={role}
            pathname={pathname}
            onLogout={handleLogout}
            onCloseMenu={closeMobileMenu}
            onNavigate={prepareHeader}
            desktop
          />
        </aside>
      </div>

      <AnimatePresence>
        {isMobileOpen && (
          <>
            <motion.button
              type="button"
              aria-label="Cerrar menú de navegación"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsMobileOpen(false)}
              className="fixed inset-0 z-50 cursor-default bg-navy/50 backdrop-blur-sm lg:hidden"
            />

            <motion.aside
              id={drawerId}
              role="dialog"
              aria-modal="true"
              aria-label="Navegación del dashboard"
              initial={{ x: -320, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: -320, opacity: 0 }}
              transition={{ type: "spring", stiffness: 260, damping: 28 }}
              className={`fixed inset-y-0 left-0 z-[60] flex w-[min(18.5rem,86vw)] flex-col shadow-[20px_0_50px_rgba(11,11,20,0.28)] lg:hidden ${sidebarSurfaceStyle}`}
            >
              <div className="flex justify-end px-4 pt-4">
                <button
                  ref={closeButtonRef}
                  type="button"
                  aria-label="Cerrar menú de navegación"
                  onClick={() => setIsMobileOpen(false)}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-white/5 text-white transition hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/70"
                >
                  <X size={16} />
                </button>
              </div>

              <SidebarPanel
                adminEmail={adminEmail}
                role={role}
                pathname={pathname}
                onLogout={handleLogout}
                onCloseMenu={closeMobileMenu}
                onNavigate={prepareHeader}
              />
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </>
  );
}

function SidebarPanel({
  adminEmail,
  role,
  pathname,
  onLogout,
  onCloseMenu,
  onNavigate,
  desktop = false,
}: {
  adminEmail: string;
  role: "ADMIN" | "EXECUTIVE";
  pathname: string;
  onLogout: () => void;
  onCloseMenu: () => void;
  onNavigate: HeaderNavigation;
  desktop?: boolean;
}) {
  const initials = getEmailInitials(adminEmail);
  const visibleNavItems = NAV_ITEMS.filter((item) => !item.adminOnly || role === "ADMIN");
  const roleLabel = role === "ADMIN" ? "Administrador" : "Ejecutivo";

  return (
    <div className={sidebarPanelStyle}>
      <div className={sidebarBrandStyle}>
        <Link href="/dashboard" prefetch onClick={onCloseMenu} onNavigate={(event) => onNavigate("/dashboard", event)} aria-label="Ir al resumen del dashboard" className={desktop ? "block pr-12" : "block"}>
          <SidebarBrand />
        </Link>
        <p className="mt-3 text-[10px] font-semibold uppercase tracking-[0.22em] text-white/45">
          Panel administrativo
        </p>
      </div>

      <nav aria-label="Navegación principal" className={sidebarNavStyle}>
        {visibleNavItems.map((item) => (
          <NavLink
            key={item.href}
            item={item}
            active={isNavItemActive(pathname, item.href)}
            onCloseMenu={onCloseMenu}
            onNavigate={onNavigate}
          />
        ))}
      </nav>

      <div className={sidebarFooterStyle}>
        <div className={sidebarAccountStyle}>
          <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-primary to-magenta text-xs font-bold text-white">
            {initials}
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-white">{adminEmail}</p>
            <p className="text-[11px] text-white/50">{roleLabel}</p>
          </div>
        </div>

        <button
          type="button"
          onClick={onLogout}
          className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full border border-white/10 bg-white/5 px-4 text-sm font-semibold text-white transition hover:border-magenta/40 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/70"
        >
          <LogOut size={15} />
          Cerrar sesión
        </button>
      </div>
    </div>
  );
}

function NavLink({
  item,
  active,
  onCloseMenu,
  onNavigate,
}: {
  item: { label: string; href: string; icon: LucideIcon };
  active: boolean;
  onCloseMenu: () => void;
  onNavigate: HeaderNavigation;
}) {
  return (
    <Link
      href={item.href}
      prefetch
      onClick={onCloseMenu}
      onNavigate={(event) => onNavigate(item.href, event)}
      aria-current={active ? "page" : undefined}
      className={`${sidebarNavItemStyle} group text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/70 focus-visible:ring-inset 2xl:text-[15px] ${
        active ? "bg-gradient-to-r from-primary to-[#8543cb] text-white" : "text-white/70 transition-colors hover:bg-white/10 hover:text-white motion-reduce:transition-none"
      }`}
    >
      <NavLinkInner item={item} active={active} />
    </Link>
  );
}

function NavLinkInner({
  item,
  active,
}: {
  item: { label: string; href: string; icon: LucideIcon };
  active: boolean;
}) {
  const { pending } = useLinkStatus();
  const pendingPath = useDashboardHeaderPendingPath();
  const navigating = pending || pendingPath === item.href;
  const Icon = item.icon;

  return (
    <>
      <Icon
        size={17}
        strokeWidth={1.8}
        className={active ? "text-white" : "text-white/45 transition group-hover:text-white"}
      />
      <span className="min-w-0 flex-1 truncate">{item.label}</span>
      <span aria-hidden="true" className="h-1 w-4 shrink-0 overflow-hidden rounded-full">
        <span className={`block h-full w-1/2 rounded-full bg-current transition-opacity duration-150 motion-reduce:animate-none ${navigating && !active ? "dashboard-nav-pending opacity-100" : "opacity-0"}`} />
      </span>
    </>
  );
}

export function DashboardSidebarFallback() {
  return (
    <>
      <header className={mobileHeaderStyle}>
        <div className="h-9 w-32 animate-pulse rounded-xl bg-white/10" />
        <div className="h-11 w-11 animate-pulse rounded-2xl bg-white/10" />
      </header>

      <aside className={`${desktopSidebarFrameStyle} ${desktopSidebarExpandedStyle}`}>
        <div className={sidebarPanelStyle}>
          <div className={sidebarBrandStyle}>
            <div className="h-9 w-32 animate-pulse rounded-xl bg-white/10" />
            <div className="mt-3 h-2.5 w-32 animate-pulse rounded-full bg-white/10" />
          </div>

          <nav aria-hidden="true" className={sidebarNavStyle}>
            {Array.from({ length: 5 }, (_, index) => (
              <div key={index} className={sidebarNavItemStyle}>
                <div className="h-4 w-4 animate-pulse rounded bg-white/10" />
                <div className="h-3 w-24 animate-pulse rounded-full bg-white/10" />
              </div>
            ))}
          </nav>

          <div className={sidebarFooterStyle}>
            <div className={sidebarAccountStyle}>
              <div className="size-8 shrink-0 animate-pulse rounded-full bg-white/10" />
              <div className="min-w-0 flex-1 space-y-2">
                <div className="h-3 w-28 animate-pulse rounded-full bg-white/10" />
                <div className="h-2.5 w-20 animate-pulse rounded-full bg-white/10" />
              </div>
            </div>
            <div className="h-11 w-full animate-pulse rounded-full bg-white/10" />
          </div>
        </div>
      </aside>
    </>
  );
}
