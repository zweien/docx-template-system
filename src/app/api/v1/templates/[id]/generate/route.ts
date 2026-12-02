import { NextRequest, NextResponse } from "next/server";
import { readFile } from "fs/promises";
import { existsSync } from "fs";
import { requireGenerateAccess } from "@/lib/api-token-auth";
import { ApiError, authApi, readJson, withErrors } from "@/lib/api-v1/shared";
import { generateFromTemplate } from "@/lib/services/generation.service";
import { getClientIp, getUserAgent } from "@/lib/request-utils";
import { v1FormDataSchema } from "@/lib/validators/api-v1";

// ── POST /api/v1/templates/[id]/generate ──
// 按模板生成文档，直接返回 docx 字节。
// 任何读写令牌都可调用（令牌代表持有人，界面上人人可填表生成）。
// 表单数据先严格校验，不通过时返回 400 与字段级明细，不会留下生成记录。

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  return withErrors(async () => {
    const user = await authApi(request, requireGenerateAccess);
    const { id } = await params;
    const body = v1FormDataSchema.parse(await readJson(request));

    const result = await generateFromTemplate({
      userId: user.userId,
      templateId: id,
      formData: body.formData,
      customSuffix: body.customSuffix,
      audit: {
        via: "api",
        tokenName: user.tokenName,
        ipAddress: getClientIp(request),
        userAgent: getUserAgent(request),
      },
    });

    if (!result.success) {
      const statusByCode: Record<string, number> = {
        NOT_FOUND: 404,
        NOT_FILL_TYPE: 400,
        VALIDATION_ERROR: 400,
        TEMPLATE_NOT_PUBLISHED: 409,
      };
      throw new ApiError(
        statusByCode[result.error.code] ?? 500,
        result.error.code,
        result.error.message,
        {
          ...(result.error.details ? { details: result.error.details } : {}),
          ...(result.recordId ? { recordId: result.recordId } : {}),
        }
      );
    }

    const filePath = result.data.filePath;
    if (!existsSync(filePath)) {
      throw new ApiError(500, "FILE_MISSING", "生成的文档不存在");
    }
    const buffer = await readFile(filePath);

    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(result.data.fileName)}`,
        "Content-Length": String(buffer.length),
        // 生成记录编号：可用于后续查询或重新下载
        "X-Record-Id": result.data.recordId,
        "X-File-Name": encodeURIComponent(result.data.fileName),
      },
    });
  });
}
