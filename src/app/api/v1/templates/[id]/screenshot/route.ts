import { NextRequest } from "next/server";
import { ApiError, auditApi, authApi, unwrap, withErrors } from "@/lib/api-v1/shared";
import { requireAdmin } from "@/lib/api-token-auth";
import {
  removeTemplateScreenshot,
  saveTemplateScreenshot,
} from "@/lib/services/template-screenshot.service";

interface RouteParams {
  params: Promise<{ id: string }>;
}

// POST /api/v1/templates/[id]/screenshot：上传模板截图，multipart 字段 file（管理员 + 读写令牌）
export function POST(request: NextRequest, { params }: RouteParams) {
  return withErrors(async () => {
    const user = await authApi(request, (u) => requireAdmin(u));
    const { id } = await params;

    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      throw new ApiError(400, "VALIDATION_ERROR", "请求应为 multipart/form-data 格式");
    }
    const file = formData.get("file");
    if (!file || typeof file === "string") {
      throw new ApiError(400, "VALIDATION_ERROR", "请选择图片文件");
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const data = await unwrap(
      await saveTemplateScreenshot(id, { name: file.name, mimeType: file.type, buffer }),
      { UPDATE_SCREENSHOT_FAILED: 400 }
    );

    await auditApi(request, user, "TEMPLATE_UPDATE", { type: "Template", id }, {
      action: "screenshot",
    });
    return Response.json({ data: { screenshot: data.path } });
  });
}

// DELETE /api/v1/templates/[id]/screenshot：删除模板截图（管理员 + 读写令牌）
export function DELETE(request: NextRequest, { params }: RouteParams) {
  return withErrors(async () => {
    const user = await authApi(request, (u) => requireAdmin(u));
    const { id } = await params;
    await unwrap(await removeTemplateScreenshot(id), { DELETE_SCREENSHOT_FAILED: 400 });
    await auditApi(request, user, "TEMPLATE_UPDATE", { type: "Template", id }, {
      action: "screenshot-delete",
    });
    return Response.json({ data: { deleted: true } });
  });
}
