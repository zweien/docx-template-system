"use client";

import { useEffect, useState } from "react";
import { useTheme } from "@/components/theme/theme-provider";
import { Sun, Moon, Monitor } from "lucide-react";
import { Button } from "@/components/ui/button";

const themes = ["light", "dark", "system"] as const;

const icons = {
  light: Sun,
  dark: Moon,
  system: Monitor,
};

const labels = {
  light: "浅色",
  dark: "深色",
  system: "跟随系统",
};

export function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const current = themes.includes(theme as typeof themes[number])
    ? (theme as typeof themes[number])
    : "system";

  const Icon = icons[current];

  const toggle = () => {
    const next = themes[(themes.indexOf(current) + themes.length + 1) % themes.length];
    setTheme(next);
  };

  if (!mounted) {
    return (
      <Button variant="ghost" size="icon" aria-label="切换主题" className="shrink-0 text-muted-foreground hover:text-foreground">
        <Monitor className="h-4 w-4" />
      </Button>
    );
  }

  const label = `切换主题（当前：${labels[current]}）`;

  return (
    <Button
      variant="ghost"
      size="icon"
      onClick={toggle}
      aria-label={label}
      title={label}
      className="shrink-0 text-muted-foreground hover:text-foreground"
    >
      <Icon className="h-4 w-4" />
    </Button>
  );
}
