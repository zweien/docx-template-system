import { NextRequest } from "next/server";
import { ApiError, authApi, unwrap, withErrors } from "@/lib/api-v1/shared";
import { requireAdmin } from "@/lib/api-token-auth";
import {
  addTemplateFile,
  getTemplateDeliveryInfo,
  listTemplateFiles,
} from "@/lib/services/template-files.service";

interface RouteParams {
  params: Promise<{ id: string }>;
}

// GET /api/v1/templates/[id]/files：列出文件下载型模板的文件清单（任意有效令牌）
// 已发布模板对任意令牌可见；工作稿 / 已归档仅管理员令牌可见
export function GET(request: NextRequest, { params }: RouteParams) {
  return withErrors(async () => {
    const user = await authApi(request);
    const { id } = await params;

    const info = await unwrap(await getTemplateDeliveryInfo(id), { GET_FAILED: 500 });
    if (info.deliveryMode !== "DOWNLOAD") {
      throw new ApiError(400, "BAD_REQUEST", "该模板不是文件下载型");
    }
    if (info.status !== "PUBLISHED" && user.role !== "ADMIN") {
      throw new ApiError(403, "FORBIDDEN", "无权访问此模板");
    }

    const data = await unwrap(await listTemplateFiles(id), { INVALID_MODE: 400 });
    return Response.json({ data });
  });
}

// POST /api/v1/templates/[id]/files：上传一个文件到 sources/ 并重新打包（管理员 + 读写令牌）
export function POST(request: NextRequest, { params }: RouteParams) {
  return withErrors(async () => {
    await authApi(request, (u) => requireAdmin(u));
    const { id } = await params;

    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      throw new ApiError(400, "VALIDATION_ERROR", "请求应为 multipart/form-data 格式");
    }
    const file = formData.get("file");
    if (!file || typeof file === "string") {
      throw new ApiError(400, "VALIDATION_ERROR", "请上传文件");
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    await unwrap(await addTemplateFile(id, { name: file.name, buffer }), {
      INVALID_MODE: 400,
      INTERNAL_ERROR: 500,
    });

    // 返回上传后的完整文件清单
    const data = await unwrap(await listTemplateFiles(id), { INVALID_MODE: 400 });
    return Response.json({ data }, { status: 201 });
  });
}
