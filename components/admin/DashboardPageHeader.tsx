"use client";

import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useTransition, type ReactNode, type Ref } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ArrowLeft, Bell, Building2, ChartNoAxesCombined, CalendarClock, CalendarDays, Check, FileCheck2, FileText, Images, KeyRound, LayoutDashboard, Package, Plus, RefreshCw, Server, ShoppingBag, UserCog, Users } from "lucide-react";

import { NotificationCenter } from "@/components/admin/NotificationCenter";
import { getDashboardHeaderDefaults } from "@/components/admin/dashboard-header-routes";

const HEADER_ICONS = {
  dashboard: LayoutDashboard,
  clientes: Users,
  calendario: CalendarDays,
  actividades: CalendarClock,
  cotizaciones: FileText,
  autorizaciones: FileCheck2,
  servicios: Package,
  hosting: Server,
  compras: ShoppingBag,
  ventas: ShoppingBag,
  analitica: ChartNoAxesCombined,
  ejecutivos: UserCog,
  portafolios: Images,
  apis: KeyRound,
  agencias: Building2,
  notificaciones: Bell,
  check: Check,
  back: ArrowLeft,
  plus: Plus,
  refresh: RefreshCw,
} as const;

type HeaderIconName = keyof typeof HEADER_ICONS;

type HeaderAction = {
  label: string;
  onClick?: () => void;
  icon?: HeaderIconName;
  variant?: "primary" | "secondary";
} & (
  | { href: string; prefetch?: false }
  | { href?: undefined; form?: string; type?: "button" | "submit"; disabled?: boolean }
);

export type DashboardPageHeaderProps = {
  icon?: HeaderIconName;
  eyebrow: string;
  title: string;
  action?: HeaderAction;
  secondaryAction?: HeaderAction;
  trailing?: ReactNode;
};

type HeaderRegistration = { owner: string; props: DashboardPageHeaderProps };
type HeaderRegistry = {
  register: (pathname: string, owner: string, props: DashboardPageHeaderProps) => void;
  unregister: (pathname: string, owner: string) => void;
};
type HeaderNavigation = (href: string, event: { preventDefault: () => void }) => void;

const RegistryContext = createContext<HeaderRegistry | null>(null);
const NavigationContext = createContext<HeaderNavigation>(() => {});
const PendingPathContext = createContext<string | null>(null);
const headerReveal = "motion-safe:animate-[dashboard-header-reveal_150ms_ease-out_both]";

export function useDashboardHeaderNavigation() {
  return useContext(NavigationContext);
}

export function useDashboardHeaderPendingPath() {
  return useContext(PendingPathContext);
}

function formatDashboardDate(date: Date) {
  const dateLabel = new Intl.DateTimeFormat("es-CL", {
    day: "2-digit",
    month: "long",
    year: "numeric",
    timeZone: "America/Santiago",
  }).format(date);

  const timeLabel = new Intl.DateTimeFormat("es-CL", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZone: "America/Santiago",
  }).format(date);

  return { dateLabel, timeLabel };
}

function DashboardHeaderClock() {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const interval = window.setInterval(() => {
      setNow(new Date());
    }, 30_000);

    return () => window.clearInterval(interval);
  }, []);

  const { dateLabel, timeLabel } = formatDashboardDate(now);

  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-border bg-soft-background text-primary">
        <CalendarDays size={16} strokeWidth={1.8} aria-hidden="true" />
      </div>
      <div className="min-w-0 leading-tight">
        <p className="truncate text-[13px] font-semibold capitalize text-foreground" suppressHydrationWarning>{dateLabel}</p>
        <p className="text-[11px] text-muted" suppressHydrationWarning>{timeLabel}</p>
      </div>
    </div>
  );
}

function HeaderActionButton({ action, fixed = false, preview = false, animationKey }: {
  action: HeaderAction;
  fixed?: boolean;
  preview?: boolean;
  animationKey: string;
}) {
  const navigate = useDashboardHeaderNavigation();
  const Icon = HEADER_ICONS[action.icon ?? "plus"];
  const variantStyle = action.variant === "secondary"
    ? "border border-border bg-white text-foreground hover:border-primary/30 hover:text-primary"
    : "bg-gradient-to-r from-primary to-magenta text-white shadow-[0_12px_30px_rgba(109,40,217,0.22)] hover:brightness-[1.03]";
  const className = `inline-flex h-11 min-w-0 max-w-full items-center justify-center rounded-full px-4 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 disabled:cursor-not-allowed disabled:opacity-60 sm:px-5 ${fixed ? "w-full" : ""} ${variantStyle}`;

  const content = (
    <span key={animationKey} className={`inline-flex min-w-0 items-center gap-2 ${headerReveal}`}>
      <Icon size={16} strokeWidth={2.2} aria-hidden="true" className="shrink-0" />
      <span className="truncate">{action.label}</span>
    </span>
  );

  if (preview) {
    return <button type="button" disabled className={className}>{content}</button>;
  }

  if (action.href !== undefined) {
    const href = action.href;
    return (
      <Link href={href} prefetch={action.prefetch} onClick={action.onClick} onNavigate={(event) => navigate(href, event)} className={className}>
        {content}
      </Link>
    );
  }

  return (
    <button type={action.type ?? "button"} form={action.form} disabled={action.disabled} onClick={action.onClick} className={className}>
      {content}
    </button>
  );
}

function DashboardHeaderView({
  icon,
  eyebrow,
  title,
  action,
  secondaryAction,
  trailing,
  animationKey,
  preview = false,
  headerRef,
  flushContent = false,
}: DashboardPageHeaderProps & { animationKey: string; preview?: boolean; headerRef?: Ref<HTMLElement>; flushContent?: boolean }) {
  const Icon = icon ? HEADER_ICONS[icon] : null;

  return (
    <header ref={headerRef} className={`rounded-none border-x-0 border-t-0 border-border bg-white px-4 py-4 shadow-[0_12px_30px_rgba(16,16,36,0.04)] sm:px-6 lg:px-8 ${flushContent ? "shrink-0 border-b" : "-mx-4 -mt-4 sm:-mx-6 sm:-mt-6 lg:-mx-8 lg:-mt-8"}`}>
      <div className="grid min-w-0 gap-x-4 gap-y-3 lg:grid-cols-[minmax(0,1fr)_auto_200px] lg:items-start">
        <div className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-3 xl:flex-nowrap">
          <div key={animationKey} className={`flex min-w-0 items-center gap-3 ${headerReveal}`}>
            {Icon && (
              <div className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-primary/15 to-magenta/15 text-primary ring-1 ring-primary/10">
                <Icon size={22} strokeWidth={1.8} aria-hidden="true" />
              </div>
            )}
            <div className="min-w-0">
              <p className="truncate text-[10px] font-semibold uppercase tracking-[0.22em] text-primary">{eyebrow}</p>
              <h1 className="mt-1 truncate text-2xl font-bold tracking-[-0.05em] text-foreground sm:text-[1.85rem]">
                {title}
              </h1>
            </div>
          </div>
          {(trailing || secondaryAction) && (
            <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2 lg:ml-auto">
              {trailing}
              {secondaryAction && <HeaderActionButton action={{ ...secondaryAction, variant: "secondary" }} preview={preview} animationKey={animationKey} />}
            </div>
          )}
        </div>

        <div className="flex min-w-0 items-center gap-2 sm:gap-3 lg:min-h-12">
          <NotificationCenter />
          <DashboardHeaderClock />
        </div>
        <div className="min-h-11 w-[200px] max-w-full justify-self-end lg:mt-0.5">
          {action && <HeaderActionButton action={action} fixed preview={preview} animationKey={animationKey} />}
        </div>
      </div>
    </header>
  );
}

export function DashboardPageHeader(props: DashboardPageHeaderProps) {
  const registry = useContext(RegistryContext);
  const pathname = usePathname();
  const [ownerPath] = useState(pathname);
  const owner = useId();

  useLayoutEffect(() => {
    registry?.register(ownerPath, owner, props);
  }, [registry, ownerPath, owner, props]);

  useLayoutEffect(() => {
    return () => registry?.unregister(ownerPath, owner);
  }, [registry, ownerPath, owner]);

  if (registry) return null;
  return <DashboardHeaderView {...props} animationKey={pathname} />;
}

export function DashboardHeaderShell({ children, sidebar }: { children: ReactNode; sidebar: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [pending, startNavigation] = useTransition();
  const [requestedPath, setRequestedPath] = useState(pathname);
  const [registrations, setRegistrations] = useState<Record<string, HeaderRegistration>>({});
  const shellRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLElement>(null);

  const registry = useMemo<HeaderRegistry>(() => ({
    register(path, owner, props) {
      setRegistrations((current) => {
        if (current[path]?.owner === owner && current[path].props === props) return current;
        return { ...current, [path]: { owner, props } };
      });
    },
    unregister(path, owner) {
      setRegistrations((current) => {
        if (current[path]?.owner !== owner) return current;
        const next = { ...current };
        delete next[path];
        return next;
      });
    },
  }), []);

  const navigate: HeaderNavigation = useCallback((href, event) => {
    const target = new URL(href, window.location.href);
    if (target.origin !== window.location.origin || !getDashboardHeaderDefaults(target.pathname)) return;
    if (target.pathname === pathname && !pending) return;
    event.preventDefault();
    setRequestedPath(target.pathname);
    startNavigation(() => router.push(target.pathname + target.search + target.hash));
  }, [pathname, pending, router]);

  const pendingPath = pending && requestedPath !== pathname ? requestedPath : null;
  const headerPath = pendingPath ?? pathname;
  const headerRegistration = pendingPath ? undefined : registrations[pathname];
  const header = headerRegistration?.props ?? getDashboardHeaderDefaults(headerPath);
  const hasHeader = header !== null;
  const flushContent = !pendingPath && pathname === "/dashboard/calendario";
  const fillAvailableHeight = "flex min-h-0 min-w-0 flex-1 flex-col";

  useLayoutEffect(() => {
    const shell = shellRef.current;
    const element = headerRef.current;
    if (!shell || !element) return;
    const updateHeight = () => {
      shell.style.setProperty("--dashboard-header-height", `${element.offsetHeight}px`);
    };
    updateHeight();
    const observer = new ResizeObserver(updateHeight);
    observer.observe(element);
    return () => observer.disconnect();
  }, [hasHeader]);

  return (
    <RegistryContext.Provider value={registry}>
      <NavigationContext.Provider value={navigate}>
        <PendingPathContext.Provider value={pendingPath}>
          <div data-dashboard-shell className={`flex flex-col lg:flex-row ${flushContent ? "h-dvh [&>header]:shrink-0" : "min-h-screen"}`}>
            {sidebar}
            <main ref={shellRef} className={flushContent ? fillAvailableHeight : "min-w-0 flex-1 p-4 sm:p-6 lg:p-8"}>
              {header && <DashboardHeaderView {...header} animationKey={headerPath} preview={!headerRegistration} headerRef={headerRef} flushContent={flushContent} />}
              <div className={flushContent ? fillAvailableHeight : hasHeader ? "min-w-0 pt-5" : "min-w-0"} aria-busy={pendingPath ? true : undefined}>
                {pendingPath && (
                  <section role="status" className="grid gap-2 rounded-2xl border border-border bg-white p-4">
                    <span className="sr-only">Cargando vista…</span>
                    <div className="dashboard-skeleton h-11 rounded-xl motion-reduce:animate-none" />
                    <div className="dashboard-skeleton h-11 rounded-xl motion-reduce:animate-none" />
                    <div className="dashboard-skeleton h-11 rounded-xl motion-reduce:animate-none" />
                  </section>
                )}
                <div className={flushContent ? "contents [&>[data-dashboard-template]]:contents" : undefined} hidden={Boolean(pendingPath)}>{children}</div>
              </div>
            </main>
          </div>
        </PendingPathContext.Provider>
      </NavigationContext.Provider>
    </RegistryContext.Provider>
  );
}
