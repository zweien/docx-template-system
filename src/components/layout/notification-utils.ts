import type { NotificationItem, NotificationType } from "@/types/notification";

/** 通知已读状态变化时广播，铃铛用它立即刷新未读数 */
export const NOTIFICATIONS_CHANGED_EVENT = "notifications:changed";

export const NOTIFICATION_TYPE_META: Record<
  NotificationType,
  { color: string; label: string }
> = {
  TASK_ASSIGNED: { color: "bg-blue-500", label: "任务分配" },
  DUE_TODAY: { color: "bg-amber-500", label: "今天到期" },
  OVERDUE: { color: "bg-destructive", label: "已到期" },
  MANUAL_REMIND: { color: "bg-amber-500", label: "催办提醒" },
  COMMENT_MENTION: { color: "bg-purple-500", label: "提及通知" },
  COMMENT_REPLY: { color: "bg-green-500", label: "评论回复" },
  AUTOMATION_FAILED: { color: "bg-rose-500", label: "自动化失败" },
};

export function formatNotificationTime(date: Date | string): string {
  const value = typeof date === "string" ? new Date(date) : date;
  const now = Date.now();
  const then = value.getTime();
  const diffSec = Math.floor((now - then) / 1000);
  const diffMin = Math.floor(diffSec / 60);
  const diffHour = Math.floor(diffMin / 60);
  const diffDay = Math.floor(diffHour / 24);

  if (diffSec < 60) return "刚刚";
  if (diffMin < 60) return `${diffMin} 分钟前`;
  if (diffHour < 24) return `${diffHour} 小时前`;
  if (diffDay < 30) return `${diffDay} 天前`;
  return value.toLocaleDateString("zh-CN");
}

/** 通知指向的页面；评论类通知目前没有可跳转的目标 */
export function getNotificationHref(
  notification: Pick<NotificationItem, "automationId" | "runId" | "taskId">
): string | null {
  if (notification.automationId) {
    const query = notification.runId ? `?runId=${notification.runId}` : "";
    return `/automations/${notification.automationId}${query}`;
  }

  if (notification.taskId) {
    return `/collections/${notification.taskId}`;
  }

  return null;
}

export function notifyNotificationsChanged() {
  window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED_EVENT));
}
