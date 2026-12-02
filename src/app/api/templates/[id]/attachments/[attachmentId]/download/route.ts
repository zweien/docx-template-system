import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import * as attachmentsService from "@/lib/services/template-attachments.service";

// ── GET /api/templates/[id]/attachments/[attachmentId]/download ──
// 下载参考附件；?inline=1 时浏览器内联预览（PDF/图片直接展示）

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; attachmentId: string }> }
) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: "UNAUTHORIZED", message: "未登录" } }, { status: 401 });
  }
  const { id, attachmentId } = await params;

  const result = await attachmentsService.getTemplateAttachmentFile(id, attachmentId);
  if (!result.success) {
    return NextResponse.json({ error: result.error }, { status: 404 });
  }
  const { buffer, mimeType, fileName } = result.data;

  const inline = request.nextUrl.searchParams.get("inline") === "1";
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": mimeType,
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      "Content-Length": String(buffer.length),
    },
  });
}
