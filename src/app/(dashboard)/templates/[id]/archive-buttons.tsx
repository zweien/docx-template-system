"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Archive, ArchiveRestore, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * 归档按钮：把已发布的模板下架（对填表人不可见、不能生成，历史生成记录保留）。
 * 点击后调用 /api/templates/[id]/archive 并刷新页面。
 */
export function ArchiveTemplateButton({ templateId }: { templateId: string }) {
  const [archiving, setArchiving] = useState(false);
  const router = useRouter();

  const handleArchive = async () => {
    setArchiving(true);
    try {
      const res = await fetch(`/api/templates/${templateId}/archive`, {
        method: "POST",
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        toast.error(data?.error?.message || "归档失败");
        return;
      }
      toast.success("模板已归档");
      router.refresh();
    } catch {
      toast.error("归档失败，请重试");
    } finally {
      setArchiving(false);
    }
  };

  return (
    <Button
      variant="outline"
      size="sm"
      onClick={handleArchive}
      disabled={archiving}
      className="gap-1.5"
    >
      {archiving ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : (
        <Archive className="h-4 w-4" />
      )}
      <span className="sr-only sm:not-sr-only">
        {archiving ? "归档中..." : "归档"}
      </span>
    </Button>
  );
}

/**
 * 取消归档按钮：已归档的模板沿用原发布版本恢复为已发布。
 * 点击后调用 /api/templates/[id]/unarchive 并刷新页面。
 */
export function UnarchiveTemplateButton({ templateId }: { templateId: string }) {
  const [unarchiving, setUnarchiving] = useState(false);
  const router = useRouter();

  const handleUnarchive = async () => {
    setUnarchiving(true);
    try {
      const res = await fetch(`/api/templates/${templateId}/unarchive`, {
        method: "POST",
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        toast.error(data?.error?.message || "取消归档失败");
        return;
      }
      toast.success("模板已恢复为已发布");
      router.refresh();
    } catch {
      toast.error("取消归档失败，请重试");
    } finally {
      setUnarchiving(false);
    }
  };

  return (
    <Button
      variant="outline"
      size="sm"
      onClick={handleUnarchive}
      disabled={unarchiving}
      className="gap-1.5"
    >
      {unarchiving ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : (
        <ArchiveRestore className="h-4 w-4" />
      )}
      <span className="sr-only sm:not-sr-only">
        {unarchiving ? "恢复中..." : "取消归档"}
      </span>
    </Button>
  );
}
