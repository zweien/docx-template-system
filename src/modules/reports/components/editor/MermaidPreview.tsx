"use client";

import mermaid from "mermaid";
import { useEffect, useRef, useState } from "react";
import { useTheme } from "@/components/theme/theme-provider";

interface MermaidPreviewProps {
  code: string;
}

export default function MermaidPreview({ code }: MermaidPreviewProps) {
  const { resolvedTheme } = useTheme();
  // mermaid 主题需与应用主题一致：亮色用 default，暗色用 dark
  const theme = resolvedTheme === "light" ? "default" : "dark";
  const containerRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [id] = useState(() => `mermaid-${Math.random().toString(36).slice(2, 10)}`);

  useEffect(() => {
    mermaid.initialize({
      startOnLoad: false,
      theme,
      securityLevel: "loose",
    });

    if (!code.trim()) {
      setError("图表内容为空");
      return;
    }

    let cancelled = false;

    mermaid
      .render(id, code)
      .then(({ svg }) => {
        if (cancelled) return;
        setError(null);
        if (containerRef.current) {
          containerRef.current.innerHTML = svg;
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err.message || "Mermaid 语法无效");
        if (containerRef.current) {
          containerRef.current.innerHTML = "";
        }
      });

    return () => {
      cancelled = true;
    };
  }, [code, id, theme]);

  if (error) {
    return (
      <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
        {error}
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="overflow-auto rounded-lg border border-border bg-background p-4"
    />
  );
}
