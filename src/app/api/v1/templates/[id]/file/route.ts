import { NextRequest, NextResponse } from "next/server";
import { readFile } from "fs/promises";
import { existsSync } from "fs";
import { basename } from "path";
import { ApiError, authApi, withErrors } from "@/lib/api-v1/shared";
import { db } from "@/lib/db";

// ── GET /api/v1/templates/[id]/file ──
// 下载模板文件：已发布模板给当前发布版本（填表生成型为 docx，文件下载型为 zip 包）；
// 草稿与归档模板仅管理员可取，未发布过的给工作稿。

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  return withErrors(async () => {
    const { id } = await params;
    // 先鉴权再查模板：不给未授权调用方探测模板是否存在的机会
    const user = await authApi(request);

    const template = await db.template.findUnique({
      where: { id },
      select: {
        name: true,
        status: true,
        deliveryMode: true,
        filePath: true,
        originalFileName: true,
        currentVersion: { select: { filePath: true } },
      },
    });
    if (!template) {
      throw new ApiError(404, "NOT_FOUND", "模板不存在");
    }

    const isAdmin = user.role === "ADMIN";
    const isPublished = template.status === "PUBLISHED";
    // 草稿与归档模板不对普通令牌开放，按不存在处理
    if (!isPublished && !isAdmin) {
      throw new ApiError(404, "NOT_FOUND", "模板不存在");
    }

    const filePath =
      template.currentVersion?.filePath ??
      (isAdmin ? template.filePath : null);
    if (!filePath || !existsSync(filePath)) {
      throw new ApiError(404, "FILE_MISSING", "模板文件不存在");
    }

    const buffer = await readFile(filePath);
    const isDownload = template.deliveryMode === "DOWNLOAD";
    const downloadName = isDownload
      ? `${template.name}.zip`
      : template.originalFileName || basename(filePath);
    const contentType = isDownload
      ? "application/zip"
      : "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    const inline = request.nextUrl.searchParams.get("inline") === "1";

    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(downloadName)}`,
        "Content-Length": String(buffer.length),
      },
    });
  });
}
