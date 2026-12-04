"use client";

import { useState, useCallback, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Separator } from "@/components/ui/separator";
import { Bot } from "lucide-react";
import { toast } from "sonner";
import { Breadcrumbs, PageHeader } from "@/components/shared";
import { RecordTable } from "@/components/data/record-table";
import { RecordDetailDrawer } from "@/components/data/record-detail-drawer";
import { ChatArea } from "@/components/agent2/chat-area";
import {
  Sheet,
  SheetContent,
} from "@/components/ui/sheet";
import type { DataTableDetail } from "@/types/data-table";

interface TableDetailContentProps {
  tableId: string;
  table: DataTableDetail;
  isAdmin: boolean;
}

export function TableDetailContent({ tableId, table, isAdmin }: TableDetailContentProps) {
  const searchParams = useSearchParams();
  const [detailRecordId, setDetailRecordId] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailMode, setDetailMode] = useState<"view" | "edit">("view");
  const [recordRefreshSignal, setRecordRefreshSignal] = useState(0);
  const [recordIds, setRecordIds] = useState<string[]>([]);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [isDeletingRecord, setIsDeletingRecord] = useState(false);

  const handleDeleteRecord = useCallback(async () => {
    if (!pendingDeleteId) return;
    setIsDeletingRecord(true);
    try {
      const response = await fetch(
        `/api/data-tables/${tableId}/records/${pendingDeleteId}`,
        { method: "DELETE" }
      );
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      setDetailOpen(false);
      setDetailRecordId(null);
      setDetailMode("view");
      setRecordRefreshSignal((current) => current + 1);
      toast.success("记录已删除");
    } catch {
      toast.error("删除失败，请重试");
    } finally {
      setIsDeletingRecord(false);
      setDeleteDialogOpen(false);
      setPendingDeleteId(null);
    }
  }, [pendingDeleteId, tableId]);

  // Auto-open record detail from search params
  useEffect(() => {
    const rid = searchParams.get("recordId");
    if (rid) {
      setDetailRecordId(rid);
      setDetailMode("view");
      setDetailOpen(true);
    }
  }, [searchParams]);

  // AI Sheet state
  const [aiOpen, setAiOpen] = useState(false);
  const [conversationId, setConversationId] = useState<string | null>(null);

  const handleAiOpen = useCallback(() => {
    if (!aiOpen) {
      // Opening: create new conversation
      void fetch("/api/agent2/conversations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: `数据表: ${table.name}` }),
      })
        .then((res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.json();
        })
        .then((data) => {
          if (data.success) {
            setConversationId(data.data.id);
            setAiOpen(true);
          }
        })
        .catch(() => {
          toast.error("创建会话失败，请稍后重试");
        });
    }
  }, [aiOpen, table.name]);

  const handleAiClose = useCallback((open: boolean) => {
    if (!open) {
      setAiOpen(false);
      setConversationId(null);
    }
  }, []);

  return (
    <div className="flex flex-col flex-1 min-h-0 gap-6">
      <Breadcrumbs items={[
        { label: "主数据", href: "/data" },
        { label: table.name },
      ]} />

      <PageHeader
        className="flex-wrap gap-y-3"
        title={`${table.icon ? `${table.icon} ` : ""}${table.name}`}
        description={table.description || undefined}
        actions={
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={handleAiOpen}>
              <Bot className="h-4 w-4 mr-2" />
              AI 助手
            </Button>

            {isAdmin && (
              <>
                <Link href={`/data/${tableId}/import`}>
                  <Button variant="outline" size="sm">
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="mr-1"
                    >
                      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                      <polyline points="17 8 12 3 7 8" />
                      <line x1="12" x2="12" y1="3" y2="15" />
                    </svg>
                    导入
                  </Button>
                </Link>
                <Link href={`/data/${tableId}/fields`}>
                  <Button variant="outline" size="sm">
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="mr-1"
                    >
                      <rect width="18" height="18" x="3" y="3" rx="2" />
                      <line x1="3" x2="21" y1="9" y2="9" />
                      <line x1="9" x2="9" y1="21" y2="9" />
                    </svg>
                    配置字段
                  </Button>
                </Link>
              </>
            )}
          </div>
        }
      />

      <div className="flex items-center justify-between">
        <div className="flex gap-4 text-sm">
          <div className="flex items-center gap-1 text-muted-foreground">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect width="18" height="18" x="3" y="3" rx="2" />
              <line x1="3" x2="21" y1="9" y2="9" />
              <line x1="9" x2="9" y1="21" y2="9" />
            </svg>
            {table.fieldCount} 个字段
          </div>
          <div className="flex items-center gap-1 text-muted-foreground">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M3 3v18h18" />
              <path d="M18 17V9" />
              <path d="M13 17V5" />
              <path d="M8 17v-3" />
            </svg>
            {table.recordCount} 条记录
          </div>
        </div>
      </div>

      <Separator />

      <RecordTable
        tableId={tableId}
        fields={table.fields}
        isAdmin={isAdmin}
        onOpenDetail={(recordId) => {
          setDetailRecordId(recordId);
          setDetailMode("view");
          setDetailOpen(true);
        }}
        onOpenEdit={(recordId) => {
          setDetailRecordId(recordId);
          setDetailMode("edit");
          setDetailOpen(true);
        }}
        onRecordIdsChange={setRecordIds}
        refreshSignal={recordRefreshSignal}
      />

      <RecordDetailDrawer
        open={detailOpen}
        onOpenChange={(open) => {
          if (!open) {
            setDetailOpen(false);
            setDetailRecordId(null);
            setDetailMode("view");
          }
        }}
        recordId={detailRecordId}
        tableId={tableId}
        fields={table.fields}
        isAdmin={isAdmin}
        onDelete={(recordId) => {
          setPendingDeleteId(recordId);
          setDeleteDialogOpen(true);
        }}
        recordIds={recordIds}
        initialMode={detailMode}
        onNavigate={(id) => {
          setDetailMode("view");
          setDetailRecordId(id);
        }}
        onRecordSaved={() => {
          setRecordRefreshSignal((current) => current + 1);
        }}
      />

      <AlertDialog
        open={deleteDialogOpen}
        onOpenChange={(open) => {
          setDeleteDialogOpen(open);
          if (!open) setPendingDeleteId(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认删除</AlertDialogTitle>
            <AlertDialogDescription>
              确定要删除这条记录吗？删除后无法恢复。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={isDeletingRecord}
              onClick={() => void handleDeleteRecord()}
            >
              {isDeletingRecord ? "删除中..." : "删除"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Sheet open={aiOpen} onOpenChange={handleAiClose}>
        <SheetContent side="right" className="sm:max-w-lg w-full p-0" showCloseButton={false}>
          {conversationId && (
            <ChatArea
              conversationId={conversationId}
              tableId={tableId}
            />
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
