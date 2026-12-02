"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

interface DeletionImpact {
  records: number;
  drafts: number;
  versions: number;
  status: string;
}

export function TemplateListDeleteButton({
  templateId,
  templateName,
}: {
  templateId: string;
  templateName: string;
}) {
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [impact, setImpact] = useState<DeletionImpact | null>(null);
  const router = useRouter();

  // 打开确认弹窗时先查询删除影响，让管理员知道会一并删除多少数据
  const handleOpenChange = async (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (nextOpen) {
      setImpact(null);
      try {
        const res = await fetch(`/api/templates/${templateId}/deletion-impact`);
        if (res.ok) {
          const data = await res.json();
          setImpact(data.data as DeletionImpact);
        }
      } catch {
        // 统计失败时退回通用提示，删除仍由服务端兜底拦截
      }
    }
  };

  const impactParts: string[] = [];
  if (impact) {
    if (impact.records > 0) impactParts.push(`${impact.records} 条生成记录`);
    if (impact.drafts > 0) impactParts.push(`${impact.drafts} 份草稿`);
  }

  const handleDelete = async () => {
    setDeleting(true);
    try {
      const res = await fetch(`/api/templates/${templateId}?confirm=1`, {
        method: "DELETE",
      });

      if (res.ok) {
        toast.success("模板已删除");
        setOpen(false);
        router.refresh();
      } else {
        const data = await res.json().catch(() => null);
        if (data?.error?.code === "TEMPLATE_PUBLISHED") {
          toast.error(data?.error?.message || "已发布的模板需先归档才能删除");
        } else {
          toast.error(data?.error?.message || "删除失败");
        }
      }
    } catch {
      toast.error("删除失败，请重试");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger
        render={
          <Button
            variant="ghost"
            size="icon-xs"
            className="text-destructive hover:text-destructive"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span className="sr-only">删除</span>
          </Button>
        }
      />
      <DialogContent>
        <DialogHeader>
          <DialogTitle>确认删除</DialogTitle>
          <DialogDescription>
            {impact === null
              ? `确定要删除模板「${templateName}」吗？正在统计关联的生成记录与草稿…`
              : impactParts.length > 0
                ? `确定删除模板「${templateName}」？将同时删除 ${impactParts.join("、")}，此操作不可撤销。`
                : `确定删除模板「${templateName}」？该模板没有关联的生成记录或草稿，此操作不可撤销。`}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)} disabled={deleting}>
            取消
          </Button>
          <Button variant="destructive" onClick={handleDelete} disabled={deleting}>
            {deleting ? "删除中..." : "确认删除"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
