"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { Bell, CheckCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "sonner";
import type { NotificationItem } from "@/types/notification";
import {
  NOTIFICATIONS_CHANGED_EVENT,
  NOTIFICATION_TYPE_META,
  formatNotificationTime,
  getNotificationHref,
  notifyNotificationsChanged,
} from "@/components/layout/notification-utils";

export function NotificationBell() {
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  const fetchUnreadCount = useCallback(async () => {
    try {
      const res = await fetch("/api/notifications/unread-count");
      const data = await res.json();
      if (data.success) {
        setUnreadCount(data.data);
      }
    } catch {
      // silently ignore
    }
  }, []);

  // Poll unread count every 30s
  useEffect(() => {
    fetchUnreadCount();
    const interval = setInterval(fetchUnreadCount, 30_000);
    return () => clearInterval(interval);
  }, [fetchUnreadCount]);

  // Refresh on route change, and right after notifications were read elsewhere
  useEffect(() => {
    fetchUnreadCount();
  }, [pathname, fetchUnreadCount]);

  useEffect(() => {
    const handleChanged = () => {
      void fetchUnreadCount();
    };
    window.addEventListener(NOTIFICATIONS_CHANGED_EVENT, handleChanged);
    return () => window.removeEventListener(NOTIFICATIONS_CHANGED_EVENT, handleChanged);
  }, [fetchUnreadCount]);

  // Click outside or press Escape to close
  useEffect(() => {
    if (!open) return;
    function handleClickOutside(e: MouseEvent) {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const fetchNotifications = useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await fetch("/api/notifications?pageSize=20");
      const data = await res.json();
      if (data.success) {
        setNotifications(data.data.items);
      }
    } catch {
      // silently ignore
    } finally {
      setLoadingList(false);
    }
  }, []);

  const handleToggle = async () => {
    if (!open) {
      // Opening: fetch fresh list (also triggers lazy-load due-check on backend)
      await fetchNotifications();
    }
    setOpen((prev) => !prev);
  };

  // 标记已读并跳转；已读的通知再次点击仍然跳转
  const handleSelect = async (notification: NotificationItem) => {
    const href = getNotificationHref(notification);

    if (notification.isRead) {
      if (href) {
        setOpen(false);
        router.push(href);
      }
      return;
    }

    try {
      const res = await fetch("/api/notifications/read", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notificationIds: [notification.id] }),
      });
      const data = await res.json();
      if (data.success) {
        setNotifications((prev) =>
          prev.map((n) => (n.id === notification.id ? { ...n, isRead: true } : n))
        );
        setUnreadCount((c) => Math.max(0, c - 1));
        notifyNotificationsChanged();
        setOpen(false);
        if (href) {
          router.push(href);
        }
      } else {
        toast.error(data.error?.message ?? "操作失败");
      }
    } catch {
      toast.error("操作失败");
    }
  };

  const handleMarkAllAsRead = async () => {
    try {
      const res = await fetch("/api/notifications/read-all", { method: "PATCH" });
      const data = await res.json();
      if (data.success) {
        setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
        setUnreadCount(0);
        notifyNotificationsChanged();
        toast.success("已全部标记为已读");
      } else {
        toast.error(data.error?.message ?? "操作失败");
      }
    } catch {
      toast.error("操作失败");
    }
  };

  return (
    <div className="relative" ref={panelRef}>
      <Button
        variant="ghost"
        size="icon"
        onClick={handleToggle}
        aria-label={unreadCount > 0 ? `通知（${unreadCount} 条未读）` : "通知"}
        aria-expanded={open}
        className="relative text-muted-foreground hover:text-foreground"
      >
        <Bell className="h-4 w-4" />
        {unreadCount > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-medium text-destructive-foreground">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </Button>

      {open && (
        <div
          role="dialog"
          aria-label="通知"
          className="absolute right-0 top-full z-50 mt-2 max-h-80 w-80 overflow-y-auto rounded-xl border border-border bg-popover text-popover-foreground shadow-xl"
        >
          <div className="flex items-center justify-between border-b border-border px-3 py-2">
            <span className="text-sm font-[510] text-foreground">通知</span>
            {unreadCount > 0 ? (
              <Button variant="ghost" size="xs" onClick={handleMarkAllAsRead} className="gap-1 text-xs text-muted-foreground hover:text-foreground">
                <CheckCheck className="h-3 w-3" />
                全部已读
              </Button>
            ) : null}
          </div>

          <div className="divide-y">
            {loadingList ? (
              <div className="flex justify-center px-3 py-6">
                <Spinner />
              </div>
            ) : notifications.length === 0 ? (
              <div className="px-3 py-6 text-center text-sm text-muted-foreground">暂无通知</div>
            ) : (
              notifications.map((notification) => {
                const meta = NOTIFICATION_TYPE_META[notification.type];
                const href = getNotificationHref(notification);
                const body = (
                  <div className="flex items-start gap-2">
                    <span className={`mt-1.5 inline-block size-2 shrink-0 rounded-full ${meta.color}`} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-[510] text-muted-foreground">{meta.label}</span>
                        <span className="text-xs text-text-dim">
                          {formatNotificationTime(notification.createdAt)}
                        </span>
                      </div>
                      <p className={`line-clamp-2 break-words text-sm ${notification.isRead ? "text-muted-foreground" : "text-foreground"}`}>
                        {notification.title}
                      </p>
                      <p className="line-clamp-2 break-words text-xs text-muted-foreground">{notification.content}</p>
                    </div>
                  </div>
                );

                // 没有可跳转目标的通知（如评论类）不做成可点击，避免点了没反应
                return href ? (
                  <button
                    key={notification.id}
                    type="button"
                    onClick={() => void handleSelect(notification)}
                    title={`${notification.title} ${notification.content}`.trim()}
                    className={`w-full text-left px-3 py-2.5 transition-colors hover:bg-muted/50 ${
                      !notification.isRead ? "bg-primary/10" : ""
                    }`}
                  >
                    {body}
                  </button>
                ) : (
                  <div
                    key={notification.id}
                    className={`w-full px-3 py-2.5 ${!notification.isRead ? "bg-primary/10" : ""}`}
                  >
                    {body}
                  </div>
                );
              })
            )}
          </div>

          <div className="border-t border-border px-3 py-2 text-center">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                router.push("/notifications");
              }}
              className="py-1 text-xs text-muted-foreground hover:text-foreground"
            >
              查看全部通知
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
