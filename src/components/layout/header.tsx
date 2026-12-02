"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { HelpCircle, Search } from "lucide-react";
import { useTour } from "@/components/onboarding/use-tour";
import { cn } from "@/lib/utils";
import { MobileNav } from "@/components/layout/mobile-nav";
import { isRouteActive } from "@/components/layout/navigation/matcher";
import { NAV_ITEMS } from "@/components/layout/navigation/schema";
import { NotificationBell } from "@/components/layout/notification-bell";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { UserNav } from "@/components/layout/user-nav";
import { CommandPalette } from "@/components/layout/command-palette";

const routeTitleOverrides: Record<string, string> = {
  "/ai-agent2": "智能助手",
  "/settings": "个人设置",
  "/templates/new": "上传模板",
};

function getHeaderTitle(pathname: string): string {
  const overrideTitle = routeTitleOverrides[pathname];
  if (overrideTitle) {
    return overrideTitle;
  }

  const matched = NAV_ITEMS.find((item) => isRouteActive(item.href, pathname));
  return matched?.label ?? "IDRL填表系统";
}

function isTypingElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }

  if (target.isContentEditable) {
    return true;
  }

  const tagName = target.tagName.toLowerCase();
  return tagName === "input" || tagName === "textarea" || tagName === "select";
}

function OnboardingTrigger() {
  const { start, isActive } = useTour();
  return (
    <button
      onClick={isActive ? undefined : start}
      disabled={isActive}
      className={cn(
        "flex h-8 w-8 items-center justify-center rounded-md transition-colors",
        "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
        isActive && "opacity-50 pointer-events-none"
      )}
      title="新手引导"
    >
      <HelpCircle className="h-4 w-4" />
    </button>
  );
}

export function Header() {
  const pathname = usePathname();
  const router = useRouter();
  const [searchOpen, setSearchOpen] = useState(false);

  const title = getHeaderTitle(pathname);

  const handleKeyDown = useCallback((e: KeyboardEvent) => {
    if (isTypingElement(e.target)) return;

    const mod = e.metaKey || e.ctrlKey;
    if (!mod) return;

    const key = e.key;

    if (key.toLowerCase() === "k") {
      e.preventDefault();
      setSearchOpen((v) => !v);
      return;
    }

    // Navigation shortcuts
    const navMap: Record<string, string> = {
      "1": "/templates",
      "2": "/data",
      "3": "/records",
      "4": "/collections",
      "5": "/reports/drafts",
    };

    if (navMap[key]) {
      e.preventDefault();
      router.push(navMap[key]);
      return;
    }

    // Help shortcut
    if (key === "/") {
      e.preventDefault();
      setSearchOpen(true);
    }
  }, [router]);

  useEffect(() => {
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [handleKeyDown]);

  return (
    <>
      <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-border/80 bg-background/95 px-3 text-foreground backdrop-blur-xl sm:gap-4 sm:px-6">
        <MobileNav />

        <div className="flex flex-1 items-center min-w-0">
          <h1 className="truncate text-base font-[510] tracking-[-0.13px] text-foreground sm:text-lg">{title}</h1>
        </div>

        <button
          id="header-search"
          onClick={() => setSearchOpen(true)}
          className="hidden h-8 items-center gap-2 rounded-md border border-border bg-muted/20 px-3 text-sm font-[510] text-muted-foreground transition-all hover:border-border hover:bg-accent/60 hover:text-foreground sm:flex"
        >
          <Search className="h-3.5 w-3.5" />
          <span>搜索...</span>
          <kbd className="rounded border border-border bg-muted/50 px-1 py-0.5 font-mono text-[10px] text-muted-foreground">
            ⌘K
          </kbd>
        </button>

        <OnboardingTrigger />
        <div id="user-nav" className="flex items-center gap-2">
          <ThemeToggle />
          <NotificationBell />
          <UserNav />
        </div>
      </header>
      <CommandPalette open={searchOpen} onClose={() => setSearchOpen(false)} />
    </>
  );
}
