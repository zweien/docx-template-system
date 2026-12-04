"use client";

import { AlertTriangle, PenLine, RotateCw } from "lucide-react";
import { Button, LinkButton } from "@/components/ui/button";

export default function ReportEditorError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center text-center">
      <div className="flex h-14 w-14 items-center justify-center rounded-xl border border-border bg-card">
        <AlertTriangle className="h-7 w-7 text-destructive" />
      </div>
      <h2 className="mt-5 text-xl font-[510] tracking-tight text-foreground">
        报告加载失败
      </h2>
      <p className="mt-2 max-w-md text-sm text-muted-foreground">
        {error.message || "无法加载报告，请稍后重试。"}
      </p>
      <div className="mt-6 flex items-center gap-3">
        <Button onClick={reset} size="lg">
          <RotateCw className="h-4 w-4" />
          重试
        </Button>
        <LinkButton href="/reports/drafts" variant="outline" size="lg">
          <PenLine className="h-4 w-4" />
          返回报告列表
        </LinkButton>
      </div>
    </div>
  );
}
