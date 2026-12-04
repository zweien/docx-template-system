"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import { ChevronDown, PanelLeftClose, PanelLeftOpen, Shield } from "lucide-react";
import { useTour } from "@/components/onboarding/use-tour";
import type { Role } from "@/generated/prisma/enums";
import { AppLogo } from "@/components/layout/app-logo";
import { isRouteActive } from "@/components/layout/navigation/matcher";
import { ADMIN_NAV_ITEMS, FOOTER_NAV_ITEMS, NAV_ENTRIES, filterEntriesByRole, type NavItem } from "@/components/layout/navigation/schema";
import { NavGroup, ACTIVE_ITEM_CLASS_NAME, INACTIVE_ITEM_CLASS_NAME } from "@/components/layout/navigation/nav-group";
import { useNavigationState } from "@/components/layout/navigation/state";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type SidebarNavLinkProps = {
  readonly collapsed: boolean;
  readonly item: NavItem;
  readonly pathname: string;
};

function SidebarNavLink({ collapsed, item, pathname }: SidebarNavLinkProps) {
  const isActive = isRouteActive(item.href, pathname);
  const Icon = item.icon;

  return (
    <Link
      href={item.href}
      title={collapsed ? item.label : undefined}
      aria-label={collapsed ? item.label : undefined}
      aria-current={isActive ? "page" : undefined}
      className={cn(
        "flex items-center rounded-md text-sm font-[510] transition-[color,background-color,border-color,transform,opacity] duration-100",
        collapsed ? "justify-center px-0 py-2" : "gap-3 px-3 py-2",
        isActive ? ACTIVE_ITEM_CLASS_NAME : INACTIVE_ITEM_CLASS_NAME
      )}
    >
      <span className={cn("shrink-0 transition-transform duration-100", isActive && "scale-110")}>
        <Icon className="h-4 w-4" />
      </span>
      <span
        className={cn(
          "whitespace-nowrap transition-opacity duration-200",
          collapsed && "w-0 overflow-hidden opacity-0"
        )}
      >
        {item.label}
      </span>
    </Link>
  );
}

export function Sidebar({ version }: { version?: string }) {
  const pathname = usePathname();
  const { data: session } = useSession();
  const { collapsed, toggleCollapsed } = useNavigationState();
  const { start: startTour, isActive: tourActive } = useTour();
  const role = session?.user?.role as Role | undefined;
  // 管理后台分组默认收起，但进入 /admin 路由时要展开，否则当前页在侧边栏里没有高亮
  const [adminExpanded, setAdminExpanded] = useState(() => pathname.startsWith("/admin"));
  const navRef = useRef<HTMLElement>(null);
  const [hasMoreBelow, setHasMoreBelow] = useState(false);
  const filteredEntries = filterEntriesByRole(NAV_ENTRIES, role);
  const adminItems: readonly NavItem[] = ADMIN_NAV_ITEMS.filter((item: NavItem) => role === "ADMIN" || !item.roles?.length);
  const footerItems = FOOTER_NAV_ITEMS;

  useEffect(() => {
    if (pathname.startsWith("/admin")) {
      setAdminExpanded(true);
    }
  }, [pathname]);

  // 当前项落在可见区外时（例如 768px 高的屏幕）滚动到可见
  useEffect(() => {
    const active = navRef.current?.querySelector<HTMLElement>('[aria-current="page"]');
    if (active && typeof active.scrollIntoView === "function") {
      active.scrollIntoView({ block: "nearest" });
    }
  }, [pathname, adminExpanded]);

  // 导航区还能往下滚时在底部渐隐，提示下面还有入口
  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const update = () => {
      setHasMoreBelow(nav.scrollTop + nav.clientHeight < nav.scrollHeight - 4);
    };
    update();
    nav.addEventListener("scroll", update, { passive: true });
    if (typeof ResizeObserver === "undefined") {
      return () => nav.removeEventListener("scroll", update);
    }
    const observer = new ResizeObserver(update);
    observer.observe(nav);
    return () => {
      nav.removeEventListener("scroll", update);
      observer.disconnect();
    };
  }, [collapsed]);

  // Split entries: home (0) | groups (1-3) | standalone tools (4-6)
  const homeEntry = filteredEntries.find((e) => e.type === "item" && e.item.id === "home");
  const groupEntries = filteredEntries.filter((e) => e.type === "group");
  const standaloneEntries = filteredEntries.filter(
    (e) => e.type === "item" && e.item.id !== "home"
  );

  return (
    <aside
      id="sidebar-nav"
      className={cn(
        "hidden h-screen shrink-0 flex-col border-r border-border-subtle bg-sidebar backdrop-blur-xl transition-[width] duration-100 md:flex",
        collapsed ? "w-16" : "w-60"
      )}
    >
      <div className="flex h-14 shrink-0 items-center border-b border-border-subtle px-4">
        <Link href="/" className="group flex items-center gap-2.5">
          <AppLogo className="transition-transform group-hover:scale-110" priority />
          <span
            className={cn(
              "whitespace-nowrap text-base font-[510] tracking-tight text-foreground transition-opacity duration-100",
              collapsed && "w-0 overflow-hidden opacity-0"
            )}
          >
            IDRL填表系统
          </span>
        </Link>
      </div>

      {/* 可滚动时在底部加阴影：浅色侧边栏上单靠渐隐看不出来 */}
      <div
        className={cn(
          "relative min-h-0 flex-1",
          hasMoreBelow && "shadow-[inset_0_-12px_8px_-8px_rgb(0_0_0_/_0.14)] dark:shadow-[inset_0_-12px_8px_-8px_rgb(0_0_0_/_0.7)]"
        )}
      >
        <nav ref={navRef} aria-label="主导航" className="h-full overflow-y-auto px-3 py-3">
          {/* Home */}
          <div className="space-y-1.5">
            {homeEntry && homeEntry.type === "item" && (
              <SidebarNavLink key={homeEntry.item.id} item={homeEntry.item} pathname={pathname} collapsed={collapsed} />
            )}
          </div>

          {/* Navigation groups */}
          <div className={cn("mt-3 border-t border-border-subtle pt-3", collapsed ? "space-y-3" : "space-y-1.5")}>
            {groupEntries.map((entry) =>
              entry.type === "group" ? (
                <NavGroup key={entry.group.id} group={entry.group} collapsed={collapsed} />
              ) : null
            )}
          </div>

          {/* Standalone tools */}
          {standaloneEntries.length > 0 ? (
            <div className="mt-3 border-t border-border-subtle pt-3 space-y-1.5">
              {standaloneEntries.map((entry) =>
                entry.type === "item" ? (
                  <SidebarNavLink key={entry.item.id} item={entry.item} pathname={pathname} collapsed={collapsed} />
                ) : null
              )}
            </div>
          ) : null}

          {/* Admin section */}
          {adminItems.length > 0 ? (
            <div className="mt-3 border-t border-border-subtle pt-3">
              {collapsed ? (
                <div className="space-y-1.5">
                  {adminItems.map((item) => (
                    <SidebarNavLink key={item.id} item={item} pathname={pathname} collapsed={collapsed} />
                  ))}
                </div>
              ) : (
                <div>
                  <button
                    type="button"
                    onClick={() => setAdminExpanded((prev) => !prev)}
                    className="flex w-full items-center gap-2 rounded-md px-3 py-1.5 text-xs font-[510] uppercase tracking-wider text-text-dim transition-colors hover:text-foreground"
                    aria-expanded={adminExpanded}
                  >
                    <Shield className="h-4 w-4 shrink-0" />
                    <span className="flex-1 text-left">管理后台</span>
                    <ChevronDown
                      className={cn(
                        "h-3.5 w-3.5 shrink-0 transition-transform duration-200",
                        adminExpanded && "rotate-180"
                      )}
                    />
                  </button>
                  {adminExpanded && (
                    <div className="mt-0.5 space-y-1.5">
                      {adminItems.map((item) => (
                        <SidebarNavLink key={item.id} item={item} pathname={pathname} collapsed={collapsed} />
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : null}
        </nav>
        {hasMoreBelow && (
          <>
            <div
              aria-hidden
              className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-linear-to-t from-sidebar to-transparent"
            />
            {/* 深色下阴影不明显，用箭头明确提示下面还有入口 */}
            <ChevronDown
              aria-hidden
              className="pointer-events-none absolute bottom-0.5 left-1/2 h-3 w-3 -translate-x-1/2 text-text-dim"
            />
          </>
        )}
      </div>

      <div className="shrink-0 px-3 pt-1">
        {footerItems.length > 0 && (
          <div className={collapsed ? "space-y-1" : "space-y-0.5"}>
            {footerItems.map((item) =>
              item.id === "onboarding" ? (
                <button
                  key={item.id}
                  type="button"
                  onClick={tourActive ? undefined : startTour}
                  disabled={tourActive}
                  aria-label="新手引导"
                  className={cn(
                    "flex w-full items-center rounded-md text-sm font-[510] text-left transition-colors",
                    collapsed ? "justify-center px-0 py-2" : "gap-3 px-3 py-2",
                    INACTIVE_ITEM_CLASS_NAME,
                    tourActive && "opacity-50 pointer-events-none"
                  )}
                >
                  <item.icon className="h-4 w-4 shrink-0" />
                  <span className={cn("whitespace-nowrap", collapsed && "w-0 overflow-hidden opacity-0")}>
                    {item.label}
                  </span>
                </button>
              ) : (
                <SidebarNavLink key={item.id} item={item} pathname={pathname} collapsed={collapsed} />
              )
            )}
          </div>
        )}
      </div>

      <div className={cn("flex shrink-0 items-center border-t border-border-subtle p-2", !collapsed && "gap-2 pl-3")}>
        {!collapsed && (
          <span className="min-w-0 flex-1 truncate text-xs text-text-dim">
            IDRL填表系统 v{version ?? process.env.NEXT_PUBLIC_APP_VERSION}
          </span>
        )}
        <Button
          variant="ghost"
          size="icon"
          onClick={toggleCollapsed}
          aria-label={collapsed ? "展开侧边栏" : "折叠侧边栏"}
          className={cn(
            "shrink-0 text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground",
            collapsed && "mx-auto"
          )}
        >
          {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
        </Button>
      </div>
    </aside>
  );
}
