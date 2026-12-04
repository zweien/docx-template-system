import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NotificationBell } from "./notification-bell";

const mockPush = vi.fn();

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ push: mockPush, replace: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const fetchMock = vi.fn();

function jsonResponse(body: unknown, ok = true) {
  return { ok, json: async () => body } as Response;
}

describe("NotificationBell", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    mockPush.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("铃铛按钮的无障碍名称应是通知和未读数", async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url === "/api/notifications/unread-count") return jsonResponse({ success: true, data: 2 });
      return jsonResponse({ success: true, data: { items: [] } });
    });

    render(<NotificationBell />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "通知（2 条未读）" })).toBeInTheDocument();
    });
  });

  it("按 Escape 应关闭通知面板", async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url === "/api/notifications/unread-count") return jsonResponse({ success: true, data: 0 });
      return jsonResponse({ success: true, data: { items: [] } });
    });

    render(<NotificationBell />);
    fireEvent.click(screen.getByRole("button", { name: "通知" }));

    await waitFor(() => {
      expect(screen.getByRole("dialog", { name: "通知" })).toBeInTheDocument();
    });

    fireEvent.keyDown(document, { key: "Escape" });

    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "通知" })).not.toBeInTheDocument();
    });
  });

  it("点击有跳转目标的通知应标记已读并跳转", async () => {
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url === "/api/notifications/unread-count") return jsonResponse({ success: true, data: 1 });
      if (url === "/api/notifications/read" && init?.method === "PATCH") {
        return jsonResponse({ success: true });
      }
      return jsonResponse({
        success: true,
        data: {
          items: [
            {
              id: "n1",
              type: "TASK_ASSIGNED",
              title: "新收集任务",
              content: "Admin 发起了收集任务",
              taskId: "task-1",
              automationId: null,
              runId: null,
              isRead: false,
              createdAt: new Date().toISOString(),
            },
          ],
        },
      });
    });

    render(<NotificationBell />);
    fireEvent.click(await screen.findByRole("button", { name: "通知（1 条未读）" }));

    const item = await screen.findByRole("button", { name: /新收集任务/ });
    fireEvent.click(item);

    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith("/collections/task-1");
    });
    const readCall = fetchMock.mock.calls.find(([url]) => url === "/api/notifications/read");
    expect(readCall?.[1]?.method).toBe("PATCH");
  });
});
