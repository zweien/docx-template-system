import { NextRequest } from "next/server";
import { ApiError, authApi, unwrap, withErrors } from "@/lib/api-v1/shared";
import { requireAdmin } from "@/lib/api-token-auth";
import {
  getTemplateDeliveryInfo,
  getTemplateFileForDownload,
  removeTemplateFile,
} from "@/lib/services/template-files.service";

interface RouteParams {
  params: Promise<{ id: string; fileName: string }>;
}

// GET /api/v1/templates/[id]/files/[fileName]：下载文件下载型模板的单个文件（任意有效令牌）
// 已发布模板对任意令牌可见；工作稿 / 已归档仅管理员令牌可见；?inline=1 时内联展示
export function GET(request: NextRequest, { params }: RouteParams) {
  return withErrors(async () => {
    const user = await authApi(request);
    const { id, fileName } = await params;

    const info = await unwrap(await getTemplateDeliveryInfo(id), { GET_FAILED: 500 });
    if (info.deliveryMode !== "DOWNLOAD") {
      throw new ApiError(400, "BAD_REQUEST", "该模板不是文件下载型");
    }
    if (info.status !== "PUBLISHED" && user.role !== "ADMIN") {
      throw new ApiError(403, "FORBIDDEN", "无权访问此模板");
    }

    // 防路径穿越：getTemplateSourceFilePath 会校验路径在 sources/ 内
    // 路由参数由框架解码，这里不能再解码一次（文件名含 % 时会出错）
    const file = await unwrap(await getTemplateFileForDownload(id, fileName), {
      FILE_MISSING: 404,
    });

    const inline = request.nextUrl.searchParams.get("inline") === "1";
    return new Response(new Uint8Array(file.buffer), {
      headers: {
        "Content-Type": file.mimeType,
        "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
      },
    });
  });
}

// DELETE /api/v1/templates/[id]/files/[fileName]：删除单个文件并重新打包（管理员 + 读写令牌）
export function DELETE(request: NextRequest, { params }: RouteParams) {
  return withErrors(async () => {
    await authApi(request, (u) => requireAdmin(u));
    const { id, fileName } = await params;
    await unwrap(await removeTemplateFile(id, fileName), {
      INVALID_MODE: 400,
      INTERNAL_ERROR: 500,
    });
    return Response.json({ data: { deleted: true } });
  });
}
