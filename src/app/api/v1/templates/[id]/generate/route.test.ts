import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { join } from "path";
import { tmpdir } from "os";
import { writeFile } from "fs/promises";

const authenticateApiTokenMock = vi.fn();
const loadFillTemplateMock = vi.fn();
const generateFromTemplateMock = vi.fn();

vi.mock("@/lib/api-token-auth", () => ({
  authenticateApiToken: authenticateApiTokenMock,
  requireGenerateAccess: (user: { permission: string }) =>
    user.permission === "READ_ONLY" ? new Response("{}", { status: 403 }) : null,
  requireAdmin: () => null,
}));

vi.mock("@/lib/services/generation.service", () => ({
  loadFillTemplate: loadFillTemplateMock,
  generateFromTemplate: generateFromTemplateMock,
}));

vi.mock("fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("fs")>();
  // 只有本测试生成的临时文件视为存在；其余交给真实实现
  return {
    ...actual,
    existsSync: (path: Parameters<typeof actual.existsSync>[0]) =>
      typeof path === "string" && path === OUTPUT_PATH ? true : actual.existsSync(path),
  };
});

// 生成成功后路由会读取文件，这里用一个真实的临时文件
const OUTPUT_PATH = join(tmpdir(), `v1-generate-${process.pid}.docx`);
await writeFile(OUTPUT_PATH, "docx-bytes");

const USER = {
  userId: "user-1",
  role: "USER",
  permission: "READ_WRITE",
  tokenId: "token-1",
  tokenName: "测试令牌",
};

const PLACEHOLDERS = [
  {
    id: "p1",
    key: "请假人",
    label: "请假人",
    inputType: "TEXT",
    required: true,
    defaultValue: null,
    sortOrder: 0,
    sourceTableId: null,
    sourceField: null,
    enablePicker: false,
    description: null,
  },
];

function post(id: string, body: unknown) {
  return new NextRequest(`http://localhost/api/v1/templates/${id}/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("api/v1 generate route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authenticateApiTokenMock.mockResolvedValue({ success: true, data: USER });
    // 路由在生成前做模板可见性预检
    loadFillTemplateMock.mockResolvedValue({
      success: true,
      data: { id: "t1", status: "PUBLISHED", placeholders: PLACEHOLDERS },
    });
  });

  it("未带令牌时返回 401", async () => {
    authenticateApiTokenMock.mockResolvedValue({
      success: false,
      error: { code: "UNAUTHORIZED", message: "缺少 Authorization 头" },
    });
    const { POST } = await import("./route");

    const response = await POST(post("t1", { formData: {} }), {
      params: Promise.resolve({ id: "t1" }),
    });

    expect(response.status).toBe(401);
  });

  it("普通用户的读写令牌可以生成，只读令牌被拒绝", async () => {
    const { POST } = await import("./route");

    authenticateApiTokenMock.mockResolvedValue({
      success: true,
      data: { ...USER, permission: "READ_ONLY" },
    });
    const denied = await POST(post("t1", { formData: {} }), {
      params: Promise.resolve({ id: "t1" }),
    });
    expect(denied.status).toBe(403);
    expect(generateFromTemplateMock).not.toHaveBeenCalled();

    authenticateApiTokenMock.mockResolvedValue({ success: true, data: USER });
    generateFromTemplateMock.mockResolvedValue({
      success: true,
      data: { recordId: "r1", status: "COMPLETED", fileName: "请假申请单.docx", filePath: OUTPUT_PATH },
    });
    const ok = await POST(post("t1", { formData: { 请假人: "张三" } }), {
      params: Promise.resolve({ id: "t1" }),
    });

    expect(ok.status).toBe(200);
    expect(generateFromTemplateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "user-1",
        templateId: "t1",
        formData: { 请假人: "张三" },
        audit: expect.objectContaining({ via: "api", tokenName: "测试令牌" }),
      })
    );
    expect(ok.headers.get("X-Record-Id")).toBe("r1");
    expect(ok.headers.get("Content-Type")).toContain("wordprocessingml");
    expect(Buffer.from(await ok.arrayBuffer()).toString()).toBe("docx-bytes");
  });

  it("表单数据未通过校验时返回 400 与字段级明细", async () => {
    const { POST } = await import("./route");
    generateFromTemplateMock.mockResolvedValue({
      success: false,
      error: {
        code: "VALIDATION_ERROR",
        message: "表单数据未通过校验",
        details: [{ key: "请假人", code: "REQUIRED", message: "请假人不能为空" }],
      },
    });

    const response = await POST(post("t1", { formData: {} }), {
      params: Promise.resolve({ id: "t1" }),
    });
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body.error.code).toBe("VALIDATION_ERROR");
    expect(body.error.details).toEqual([
      { key: "请假人", code: "REQUIRED", message: "请假人不能为空" },
    ]);
  });

  it("模板未发布时返回 409，渲染失败时返回 500 并带上记录编号", async () => {
    const { POST } = await import("./route");

    generateFromTemplateMock.mockResolvedValue({
      success: false,
      error: { code: "TEMPLATE_NOT_PUBLISHED", message: "模板未发布，无法生成文档" },
    });
    const notPublished = await POST(post("t1", { formData: {} }), {
      params: Promise.resolve({ id: "t1" }),
    });
    expect(notPublished.status).toBe(409);

    generateFromTemplateMock.mockResolvedValue({
      success: false,
      recordId: "r9",
      error: { code: "GENERATE_FAILED", message: "Python 服务返回错误: 500" },
    });
    const failed = await POST(post("t1", { formData: {} }), {
      params: Promise.resolve({ id: "t1" }),
    });
    expect(failed.status).toBe(500);
    expect((await failed.json()).error.recordId).toBe("r9");
  });
});

describe("api/v1 validate route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authenticateApiTokenMock.mockResolvedValue({ success: true, data: USER });
    loadFillTemplateMock.mockResolvedValue({
      success: true,
      data: { id: "t1", status: "PUBLISHED", placeholders: PLACEHOLDERS },
    });
  });

  it("校验通过时返回规范化后的数据", async () => {
    const { POST } = await import("../validate/route");

    const response = await POST(post("t1", { formData: { 请假人: 42 } }), {
      params: Promise.resolve({ id: "t1" }),
    });

    expect(response.status).toBe(200);
    expect((await response.json()).data).toEqual({ valid: true, normalized: { 请假人: "42" } });
  });

  it("校验不通过时返回 400 与字段级明细，不会调用生成", async () => {
    const { POST } = await import("../validate/route");

    const response = await POST(post("t1", { formData: { 部门: "办公室" } }), {
      params: Promise.resolve({ id: "t1" }),
    });
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body.error.details.map((d: { code: string }) => d.code)).toEqual(["UNKNOWN_KEY", "REQUIRED"]);
    expect(generateFromTemplateMock).not.toHaveBeenCalled();
  });

  it("模板不可见或不是填表生成型时给出对应状态", async () => {
    const { POST } = await import("../validate/route");

    loadFillTemplateMock.mockResolvedValue({
      success: false,
      error: { code: "NOT_FOUND", message: "模板不存在或未发布" },
    });
    const hidden = await POST(post("t1", { formData: {} }), {
      params: Promise.resolve({ id: "t1" }),
    });
    expect(hidden.status).toBe(404);

    loadFillTemplateMock.mockResolvedValue({
      success: false,
      error: { code: "NOT_FILL_TYPE", message: "文件下载型模板无需填写，请直接获取文件" },
    });
    const downloadType = await POST(post("t1", { formData: {} }), {
      params: Promise.resolve({ id: "t1" }),
    });
    expect(downloadType.status).toBe(400);
  });
});
