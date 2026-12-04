"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PageHeader, FilterBar, EmptyState } from "@/components/shared";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { FileText } from "lucide-react";

interface ReportDraft {
  id: string;
  title: string;
  templateName: string;
  status: string;
  updatedAt: string;
}

type Tab = "owned" | "shared";

const DRAFT_TABS = [
  { value: "owned", label: "我所有的" },
  { value: "shared", label: "别人共享给我的" },
] as const;

export default function ReportDraftsPage() {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("owned");
  const [drafts, setDrafts] = useState<ReportDraft[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");

  const loadDrafts = useCallback((currentTab: Tab) => {
    setLoading(true);
    setLoadError(false);
    fetch(`/api/reports/drafts?filter=${currentTab}`)
      .then((r) => r.json())
      .then((json) => {
        if (!json.success) throw new Error(json.error?.message || "加载失败");
        setDrafts(json.data);
      })
      .catch(() => setLoadError(true))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadDrafts(tab);
  }, [tab, loadDrafts]);

  const handleDelete = async (id: string) => {
    if (!confirm("确定删除此草稿？")) return;
    try {
      const res = await fetch(`/api/reports/drafts/${id}`, { method: "DELETE" });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        toast.error(json?.error?.message || "删除失败，请重试");
        return;
      }
      setDrafts((prev) => prev.filter((d) => d.id !== id));
    } catch {
      toast.error("删除失败，请重试");
    }
  };

  const startRename = (d: ReportDraft) => {
    setEditingId(d.id);
    setEditTitle(d.title);
  };

  const confirmRename = async (id: string) => {
    if (!editTitle.trim()) return;
    const res = await fetch(`/api/reports/drafts/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: editTitle.trim() }),
    });
    const json = await res.json();
    if (json.success) {
      setDrafts((prev) => prev.map((d) => (d.id === id ? { ...d, title: editTitle.trim() } : d)));
    }
    setEditingId(null);
  };

  if (loading) return <div className="p-8 text-center text-muted-foreground">加载中...</div>;

  return (
    <div className="space-y-6">
      <PageHeader
        title="报告草稿"
        actions={
          <Link href="/reports/templates" className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90">
            从模板创建
          </Link>
        }
      />

      <FilterBar
        options={DRAFT_TABS}
        value={tab}
        onChange={(v) => setTab(v as Tab)}
      />

      {loadError ? (
        <div className="flex flex-col items-center gap-3 rounded-lg border border-border bg-card p-8 text-center">
          <p className="text-sm text-destructive">加载报告草稿失败，请稍后重试</p>
          <Button variant="outline" onClick={() => loadDrafts(tab)}>重试</Button>
        </div>
      ) : drafts.length === 0 ? (
        <EmptyState
          icon={FileText}
          title={tab === "owned" ? "暂无报告草稿" : "暂无能查看的共享草稿"}
          description={tab === "owned" ? "请从模板创建" : undefined}
        />
      ) : (
        <div className="space-y-3">
          {drafts.map((d) => (
            <div key={d.id} className="flex items-center justify-between rounded-lg border border-border bg-card p-4">
              <div className="flex-1 min-w-0">
                {editingId === d.id ? (
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") confirmRename(d.id); if (e.key === "Escape") setEditingId(null); }}
                      className="flex-1 rounded border border-border bg-transparent px-2 py-1 text-sm"
                      autoFocus
                    />
                    <button onClick={() => confirmRename(d.id)} className="rounded bg-primary px-2 py-1 text-xs text-primary-foreground hover:bg-primary/90">保存</button>
                    <button onClick={() => setEditingId(null)} className="rounded border border-border px-2 py-1 text-xs hover:bg-muted">取消</button>
                  </div>
                ) : (
                  <>
                    <span className="font-medium cursor-pointer hover:text-primary hover:underline" onClick={() => router.push(`/reports/drafts/${d.id}`)}>{d.title}</span>
                    <p className="mt-0.5 text-sm text-muted-foreground">
                      模板：{d.templateName} · 更新于 {new Date(d.updatedAt).toLocaleString()}
                    </p>
                  </>
                )}
              </div>
              {tab === "owned" && (
                <div className="ml-4 flex gap-2">
                  <button onClick={() => startRename(d)} className="rounded border border-border px-3 py-1 text-xs hover:bg-muted">
                    重命名
                  </button>
                  <button onClick={() => handleDelete(d.id)} className="rounded border border-border px-3 py-1 text-xs text-destructive hover:bg-destructive/10">
                    删除
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
