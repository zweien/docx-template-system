import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { DynamicForm } from "./dynamic-form";

const pushMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock }),
}));

const fetchMock = vi.fn();

function jsonResponse(ok: boolean, body: unknown) {
  return { ok, json: async () => body } as unknown as Response;
}

const scrollIntoViewMock = vi.fn();

const textPlaceholder = {
  id: "p1",
  key: "name",
  label: "姓名",
  inputType: "TEXT" as const,
  required: true,
  defaultValue: null,
  sortOrder: 1,
  sourceTableId: null,
  sourceField: null,
  enablePicker: false,
  choiceConfig: null,
  description: null,
};

const tablePlaceholder = {
  id: "p2",
  key: "detail",
  label: "明细表",
  inputType: "TABLE" as const,
  required: true,
  defaultValue: null,
  sortOrder: 2,
  sourceTableId: null,
  sourceField: null,
  enablePicker: false,
  columns: [{ key: "item", label: "项目" }],
  choiceConfig: null,
  description: null,
};

describe("dynamic-form", () => {
  beforeAll(() => {
    // jsdom 未实现 scrollIntoView
    Element.prototype.scrollIntoView = scrollIntoViewMock;
  });

  beforeEach(() => {
    vi.clearAllMocks();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/agent2/")) {
        return Promise.resolve(jsonResponse(true, { success: false }));
      }
      if (url.includes("/api/drafts")) {
        return Promise.resolve(jsonResponse(true, { success: true, data: { id: "d1" } }));
      }
      if (url.includes("/api/records")) {
        return Promise.resolve(jsonResponse(true, { data: { id: "r1" } }));
      }
      return Promise.resolve(jsonResponse(true, { success: true, data: [] }));
    });
  });

  it("保存草稿不做必填校验，半填表单也能保存", async () => {
    render(<DynamicForm templateId="t1" placeholders={[textPlaceholder]} />);

    // 必填字段留空，直接保存草稿
    fireEvent.click(screen.getByRole("button", { name: "保存草稿" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/drafts",
        expect.objectContaining({ method: "POST" })
      );
    });
    // 不应出现校验错误提示
    expect(screen.queryByText("姓名不能为空")).not.toBeInTheDocument();
  });

  it("必填明细表无数据时确认生成应校验失败", async () => {
    render(<DynamicForm templateId="t1" placeholders={[textPlaceholder, tablePlaceholder]} />);

    fireEvent.click(screen.getByRole("button", { name: "确认生成" }));

    expect(await screen.findByText("明细表不能为空")).toBeInTheDocument();
    // 校验失败不应创建记录
    expect(fetchMock).not.toHaveBeenCalledWith(
      "/api/records",
      expect.objectContaining({ method: "POST" })
    );
  });

  it("校验失败后滚动并聚焦第一个出错字段，并标记 aria-invalid", async () => {
    render(<DynamicForm templateId="t1" placeholders={[textPlaceholder, tablePlaceholder]} />);

    fireEvent.click(screen.getByRole("button", { name: "确认生成" }));

    const input = document.getElementById("name") as HTMLInputElement;
    expect(screen.getByText("姓名不能为空")).toBeInTheDocument();
    expect(scrollIntoViewMock).toHaveBeenCalled();
    expect(document.activeElement).toBe(input);
    expect(input).toHaveAttribute("aria-invalid", "true");
  });
});
