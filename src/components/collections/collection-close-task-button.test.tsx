import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { CollectionCloseTaskButton } from "./collection-close-task-button";

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

const refreshMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh: refreshMock,
  }),
}));

describe("CollectionCloseTaskButton", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("点击后先弹出确认框，确认后调用关闭任务接口并刷新页面", async () => {
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      json: async () => ({ data: { id: "task-1", status: "CLOSED" } }),
    } as Response);

    render(<CollectionCloseTaskButton taskId="task-1" />);

    fireEvent.click(screen.getByRole("button", { name: "关闭任务" }));
    expect(fetch).not.toHaveBeenCalled();

    fireEvent.click(await screen.findByRole("button", { name: "确认关闭" }));

    await waitFor(() => {
      expect(fetch).toHaveBeenCalledWith("/api/collections/task-1", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ action: "close" }),
      });
      expect(refreshMock).toHaveBeenCalledTimes(1);
    });
  });

  it("关闭失败时应提示错误且不刷新页面", async () => {
    vi.mocked(fetch).mockResolvedValue({
      ok: false,
      json: async () => ({ error: { message: "任务状态不允许关闭" } }),
    } as Response);

    render(<CollectionCloseTaskButton taskId="task-1" />);

    fireEvent.click(screen.getByRole("button", { name: "关闭任务" }));
    fireEvent.click(await screen.findByRole("button", { name: "确认关闭" }));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("任务状态不允许关闭");
    });
    expect(refreshMock).not.toHaveBeenCalled();
  });
});
