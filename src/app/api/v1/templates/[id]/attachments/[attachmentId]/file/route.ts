import { NextRequest } from "next/server";
import { ApiError, authApi, unwrap, withErrors } from "@/lib/api-v1/shared";
import {
  attachmentResponseHeaders,
  getTemplateAttachmentFile,
} from "@/lib/services/template-attachments.service";

interface RouteParams {
  params: Promise<{ id: string; attachmentId: string }>;
}

// GET /api/v1/templates/[id]/attachments/[attachmentId]/file：下载参考附件（任意有效令牌）
// 草稿/归档模板的参考附件仅管理员可见；?inline=1 时仅安全的类型内联展示，其余强制下载
export function GET(request: NextRequest, { params }: RouteParams) {
  return withErrors(async () => {
    const user = await authApi(request);
    const { id, attachmentId } = await params;
    const file = await unwrap(await getTemplateAttachmentFile(id, attachmentId));

    if (file.templateStatus !== "PUBLISHED" && user.role !== "ADMIN") {
      throw new ApiError(404, "NOT_FOUND", "附件不存在");
    }

    const inline = request.nextUrl.searchParams.get("inline") === "1";
    return new Response(new Uint8Array(file.buffer), {
      headers: {
        ...attachmentResponseHeaders(file.mimeType, file.fileName, inline),
        "Content-Length": String(file.buffer.length),
      },
    });
  });
}
