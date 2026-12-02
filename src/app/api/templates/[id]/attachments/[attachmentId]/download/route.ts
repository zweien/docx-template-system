import { NextRequest, NextResponse } from "next/server";
import { readFile } from "fs/promises";
import { existsSync } from "fs";
import { basename } from "path";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";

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

  const attachment = await db.templateAttachment.findUnique({
    where: { id: attachmentId },
    select: { filePath: true, originalFileName: true, mimeType: true, template: { select: { id: true } } },
  });
  if (!attachment || attachment.template.id !== id || !existsSync(attachment.filePath)) {
    return NextResponse.json({ error: { code: "NOT_FOUND", message: "附件不存在" } }, { status: 404 });
  }

  const buffer = await readFile(attachment.filePath);
  const inline = request.nextUrl.searchParams.get("inline") === "1";
  const downloadName =
    attachment.originalFileName || basename(attachment.filePath);

  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": attachment.mimeType || "application/octet-stream",
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(downloadName)}`,
      "Content-Length": String(buffer.length),
    },
  });
}
