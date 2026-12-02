import { NextRequest, NextResponse } from "next/server";
import type { AuditAction } from "@/generated/prisma/enums";
import type { ServiceErrorDetail, ServiceResult } from "@/types/data-table";
import {
  authenticateApiToken,
  type AuthenticatedUser,
} from "@/lib/api-token-auth";
import { logAudit } from "@/lib/services/audit-log.service";
import { getClientIp, getUserAgent } from "@/lib/request-utils";

/**
 * 开放接口（/api/v1）的公共工具：鉴权、统一响应、审计。
 * 成功响应为 `{ data }`，失败响应为 `{ error: { code, message, details? } }`。
 */

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public extra?: Record<string, unknown>
  ) {
    super(message);
  }
}

/** 把权限检查返回的 Response 统一转成 ApiError */
async function deny(response: Response): Promise<never> {
  const body = (await response.json().catch(() => null)) as
    | { error?: { code?: string; message?: string } }
    | null;
  throw new ApiError(
    response.status,
    body?.error?.code ?? "FORBIDDEN",
    body?.error?.message ?? "权限不足"
  );
}

/** 用 API Token 鉴权；可附加权限检查（requireAdmin / requireGenerateAccess 等） */
export async function authApi(
  request: NextRequest,
  check?: (user: AuthenticatedUser) => Response | null
): Promise<AuthenticatedUser> {
  const result = await authenticateApiToken(request);
  if (!result.success) {
    throw new ApiError(
      result.error.code === "INTERNAL_ERROR" ? 500 : 401,
      result.error.code,
      result.error.message
    );
  }
  const denied = check?.(result.data);
  if (denied) await deny(denied);
  return result.data;
}

export function errorResponse(
  status: number,
  code: string,
  message: string,
  extra?: Record<string, unknown>
): NextResponse {
  return NextResponse.json(
    { error: { code, message }, ...extra },
    { status }
  );
}

/** 把异常转成响应：ApiError 原样返回，参数校验失败返回 400，其余返回 500。
 *  ApiError 的扩展信息（字段级明细、待确认的影响范围等）都合并在 error 对象内。 */
export function handleError(error: unknown): NextResponse {
  if (error instanceof ApiError) {
    return NextResponse.json(
      { error: { code: error.code, message: error.message, ...(error.extra ?? {}) } },
      { status: error.status }
    );
  }
  if (error instanceof Error && "issues" in error) {
    const issues = (error as { issues: Array<{ path: PropertyKey[]; message: string }> }).issues;
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: "参数校验失败",
          details: issues.map((issue) => ({
            key: issue.path.map(String).join("."),
            code: "INVALID_INPUT",
            message: issue.message,
          })),
        },
      },
      { status: 400 }
    );
  }
  console.error("[api/v1] Unhandled error:", error);
  return errorResponse(500, "INTERNAL_ERROR", "服务器内部错误");
}

/** 读取 JSON 请求体；不是合法 JSON 时报 400 */
export async function readJson(request: Request): Promise<unknown> {
  let text: string;
  try {
    text = await request.text();
  } catch {
    throw new ApiError(400, "VALIDATION_ERROR", "请求体格式错误");
  }
  if (!text.trim()) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiError(400, "VALIDATION_ERROR", "请求体格式错误");
  }
}

/**
 * 把 service 的结果转成数据，失败时按错误码映射成 HTTP 状态并抛出。
 * 未映射的错误码：NOT_FOUND → 404，VALIDATION_ERROR → 400，其余 → 500。
 */
export function unwrap<T>(
  result: ServiceResult<T>,
  statusByCode: Record<string, number> = {},
  extraFor: Record<string, Record<string, unknown> | undefined> = {}
): T {
  if (result.success) return result.data;
  const status =
    statusByCode[result.error.code] ??
    (result.error.code === "NOT_FOUND"
      ? 404
      : result.error.code === "VALIDATION_ERROR"
        ? 400
        : 500);
  const details = result.error.details as ServiceErrorDetail[] | undefined;
  const extra = extraFor[result.error.code];
  const payload: Record<string, unknown> | undefined =
    details || extra
      ? { ...(details ? { details } : {}), ...(extra ?? {}) }
      : undefined;
  throw new ApiError(status, result.error.code, result.error.message, payload);
}

/** 写审计：注明经哪个 API Token 调用 */
export async function auditApi(
  request: Request,
  user: AuthenticatedUser,
  action: AuditAction,
  target: { type?: string; id?: string; name?: string | null },
  detail: Record<string, unknown> = {}
): Promise<void> {
  await logAudit({
    userId: user.userId,
    action,
    targetType: target.type,
    targetId: target.id,
    targetName: target.name ?? null,
    detail: { via: "api", tokenName: user.tokenName, ...detail },
    ipAddress: getClientIp(request as NextRequest),
    userAgent: getUserAgent(request as NextRequest),
  });
}

/** 包装一个路由处理函数：把抛出的 ApiError 转成响应 */
export function withErrors(fn: () => Promise<Response>): Promise<Response> {
  return fn().catch(handleError);
}

export interface TemplateFormMeta {
  name?: string;
  description?: string;
  categoryId?: string;
  tagIds?: string[];
  deliveryMode?: "FILL" | "DOWNLOAD";
  fillAssistPrompt?: string;
}

/** 从 multipart 表单读取模板的元数据与可选文件（新建、替换文件共用）。tagIds 可重复出现，也可逗号分隔 */
export async function readTemplateForm(request: Request): Promise<{
  meta: TemplateFormMeta;
  file?: { buffer: Buffer; name: string };
}> {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw new ApiError(400, "VALIDATION_ERROR", "请求应为 multipart/form-data 格式");
  }
  const str = (key: string) => {
    const value = form.get(key);
    return typeof value === "string" && value !== "" ? value : undefined;
  };
  const tagIds = form
    .getAll("tagIds")
    .flatMap((value) => (typeof value === "string" ? value.split(",") : []))
    .map((value) => value.trim())
    .filter(Boolean);
  const file = form.get("file");

  return {
    meta: {
      name: str("name"),
      description: str("description"),
      categoryId: str("categoryId"),
      tagIds: tagIds.length > 0 ? tagIds : undefined,
      deliveryMode: str("deliveryMode") === "DOWNLOAD" ? "DOWNLOAD" : undefined,
      fillAssistPrompt: str("fillAssistPrompt"),
    },
    file:
      file && typeof file !== "string"
        ? { buffer: Buffer.from(await file.arrayBuffer()), name: file.name }
        : undefined,
  };
}
