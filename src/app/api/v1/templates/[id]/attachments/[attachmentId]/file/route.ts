import { NextRequest } from "next/server";
import { authApi, unwrap, withErrors } from "@/lib/api-v1/shared";
import { getTemplateAttachmentFile } from "@/lib/services/template-attachments.service";

interface RouteParams {
  params: Promise<{ id: string; attachmentId: string }>;
}

// GET /api/v1/templates/[id]/attachments/[attachmentId]/file：下载参考附件（任意有效令牌）
// ?inline=1 时内联展示（PDF/图片直接在浏览器中预览）
export function GET(request: NextRequest, { params }: RouteParams) {
  return withErrors(async () => {
    await authApi(request);
    const { id, attachmentId } = await params;
    const file = await unwrap(await getTemplateAttachmentFile(id, attachmentId));

    const inline = request.nextUrl.searchParams.get("inline") === "1";
    return new Response(new Uint8Array(file.buffer), {
      headers: {
        "Content-Type": file.mimeType,
        "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
        "Content-Length": String(file.buffer.length),
      },
    });
  });
}
