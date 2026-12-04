"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Bell, CheckCheck, RotateCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { ContentCard, EmptyState, PageHeader } from "@/components/shared";
import {
  NOTIFICATION_TYPE_META,
  formatNotificationTime,
  getNotificationHref,
  notifyNotificationsChanged,
} from "@/components/layout/notification-utils";
import type { NotificationItem } from "@/types/notification";

const PAGE_SIZE = 20;

type LoadState = "loading" | "error" | "ready";

export default function NotificationsPage() {
  const router = useRouter();
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [state, setState] = useState<LoadState>("loading");
  const [loadingMore, setLoadingMore] = useState(false);
  const [markingAll, setMarkingAll] = useState(false);

  const load = useCallback(async (nextPage: number) => {
    const appending = nextPage > 1;
    if (appending) {
      setLoadingMore(true);
    } else {
      setState("loading");
    }
    try {
      const res = await fetch(`/api/notifications?page=${nextPage}&pageSize=${PAGE_SIZE}`);
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error?.message || "加载失败");
      }
      setItems((prev) => (appending ? [...prev, ...data.data.items] : data.data.items));
      setTotal(data.data.total);
      setPage(nextPage);
      setState("ready");
    } catch {
      // 加载失败不能显示成"暂无通知"
      if (appending) {
        toast.error("加载更多失败，请重试");
      } else {
        setState("error");
      }
    } finally {
      if (appending) {
        setLoadingMore(false);
      }
    }
  }, []);

  useEffect(() => {
    void load(1);
  }, [load]);

  const handleSelect = async (notification: NotificationItem) => {
    const href = getNotificationHref(notification);

    if (!notification.isRead) {
      try {
        const res = await fetch("/api/notifications/read", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ notificationIds: [notification.id] }),
        });
        const data = await res.json();
        if (!data.success) {
          toast.error(data.error?.message ?? "操作失败");
          return;
        }
        setItems((prev) =>
          prev.map((n) => (n.id === notification.id ? { ...n, isRead: true } : n))
        );
        notifyNotificationsChanged();
      } catch {
        toast.error("操作失败");
        return;
      }
    }

    if (href) {
      router.push(href);
    }
  };

  const handleMarkAllAsRead = async () => {
    setMarkingAll(true);
    try {
      const res = await fetch("/api/notifications/read-all", { method: "PATCH" });
      const data = await res.json();
      if (data.success) {
        setItems((prev) => prev.map((n) => ({ ...n, isRead: true })));
        notifyNotificationsChanged();
        toast.success("已全部标记为已读");
      } else {
        toast.error(data.error?.message ?? "操作失败");
      }
    } catch {
      toast.error("操作失败");
    } finally {
      setMarkingAll(false);
    }
  };

  const unreadCount = items.filter((n) => !n.isRead).length;
  const hasMore = items.length < total;

  return (
    <div className="space-y-6">
      <PageHeader
        title="通知"
        description={
          state === "ready" && total > 0
            ? `共 ${total} 条通知`
            : "任务分配、催办、评论回复和自动化失败会显示在这里"
        }
        actions={
          unreadCount > 0 ? (
            <Button variant="outline" onClick={handleMarkAllAsRead} disabled={markingAll}>
              <CheckCheck />
              全部已读
            </Button>
          ) : undefined
        }
      />

      <ContentCard className="p-0">
        {state === "loading" && (
          <div className="flex justify-center py-12">
            <Spinner className="size-5" />
          </div>
        )}

        {state === "error" && (
          <EmptyState
            icon={RotateCw}
            title="通知加载失败"
            description="请检查网络连接后重试"
            action={
              <Button variant="outline" onClick={() => void load(1)}>
                重试
              </Button>
            }
          />
        )}

        {state === "ready" && items.length === 0 && (
          <EmptyState icon={Bell} title="暂无通知" />
        )}

        {state === "ready" && items.length > 0 && (
          <ul className="divide-y divide-border">
            {items.map((notification) => {
              const meta = NOTIFICATION_TYPE_META[notification.type];
              const href = getNotificationHref(notification);
              const body = (
                <div className="flex min-w-0 items-start gap-3">
                  <span
                    aria-hidden
                    className={`mt-1.5 inline-block size-2 shrink-0 rounded-full ${
                      notification.isRead ? "border border-border" : meta.color
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="text-xs font-[510] text-muted-foreground">{meta.label}</span>
                      <span className="text-xs text-text-dim">
                        {formatNotificationTime(notification.createdAt)}
                      </span>
                    </div>
                    <p
                      className={`mt-0.5 break-words text-sm ${
                        notification.isRead ? "text-muted-foreground" : "font-[510] text-foreground"
                      }`}
                    >
                      {notification.title}
                    </p>
                    <p className="mt-0.5 break-words text-sm text-muted-foreground">
                      {notification.content}
                    </p>
                  </div>
                </div>
              );

              // 没有可跳转目标的通知（如评论类）不做成可点击，避免点了没反应
              return (
                <li key={notification.id}>
                  {href ? (
                    <button
                      type="button"
                      onClick={() => void handleSelect(notification)}
                      className="w-full px-4 py-3 text-left transition-colors hover:bg-muted/50"
                    >
                      {body}
                    </button>
                  ) : (
                    <div className="px-4 py-3">{body}</div>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {hasMore && (
          <div className="border-t border-border p-3 text-center">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void load(page + 1)}
              disabled={loadingMore}
            >
              {loadingMore ? "加载中..." : "加载更多"}
            </Button>
          </div>
        )}
      </ContentCard>
    </div>
  );
}
