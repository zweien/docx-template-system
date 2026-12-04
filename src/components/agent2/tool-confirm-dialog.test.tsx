import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { ToolConfirmDialog } from "./tool-confirm-dialog"

const { fetchMock, onConfirmMock, onRejectMock } = vi.hoisted(() => ({
  fetchMock: vi.fn(),
  onConfirmMock: vi.fn(),
  onRejectMock: vi.fn(),
}))

vi.stubGlobal("fetch", fetchMock)

function renderDialog() {
  return render(
    <ToolConfirmDialog
      open
      onOpenChange={vi.fn()}
      toolName="createRecord"
      toolInput={{ name: "测试" }}
      riskMessage="此操作将创建新记录"
      token="token-1"
      toolCallId="call-1"
      onConfirm={onConfirmMock}
      onReject={onRejectMock}
    />
  )
}

describe("ToolConfirmDialog", () => {
  beforeEach(() => {
    fetchMock.mockReset()
    onConfirmMock.mockReset()
    onRejectMock.mockReset()
  })

  it("确认成功后应回调 onConfirm", async () => {
    fetchMock.mockResolvedValue({
      json: async () => ({ success: true, data: { id: "record-1" } }),
    })

    renderDialog()

    fireEvent.click(screen.getByRole("button", { name: "确认执行" }))

    await waitFor(() => {
      expect(onConfirmMock).toHaveBeenCalledWith({ id: "record-1" })
    })
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
  })

  it("执行失败时应保持弹窗打开并显示错误，不触发 onReject", async () => {
    fetchMock.mockResolvedValue({
      json: async () => ({ error: { code: "EXECUTION_FAILED", message: "执行失败" } }),
    })

    renderDialog()

    fireEvent.click(screen.getByRole("button", { name: "确认执行" }))

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("执行失败")
    })
    expect(onRejectMock).not.toHaveBeenCalled()
    expect(onConfirmMock).not.toHaveBeenCalled()
    // 弹窗仍可重试或取消
    expect(screen.getByRole("button", { name: "确认执行" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "拒绝" })).toBeInTheDocument()
  })

  it("网络异常时应显示错误并保留重试入口", async () => {
    fetchMock.mockRejectedValue(new Error("network error"))

    renderDialog()

    fireEvent.click(screen.getByRole("button", { name: "确认执行" }))

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("网络异常")
    })
    expect(onRejectMock).not.toHaveBeenCalled()
    expect(screen.getByRole("button", { name: "确认执行" })).toBeInTheDocument()
  })

  it("拒绝失败时应保持弹窗打开并显示错误", async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      json: async () => ({ error: { code: "ALREADY_USED", message: "该确认令牌已非待处理状态" } }),
    })

    renderDialog()

    fireEvent.click(screen.getByRole("button", { name: "拒绝" }))

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("该确认令牌已非待处理状态")
    })
    expect(onRejectMock).not.toHaveBeenCalled()
  })
})
