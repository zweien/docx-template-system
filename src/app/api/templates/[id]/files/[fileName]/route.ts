import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import * as filesService from "@/lib/services/template-files.service";

// ── GET /api/templates/[id]/files/[fileName] ──
// 下载 DOWNLOAD 型模板 sources/ 下的单个文件。
// 权限：PUBLISHED 对所有登录用户可见；DRAFT/ARCHIVED 仅管理员可见。

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; fileName: string }> }
) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json(
      { error: { code: "UNAUTHORIZED", message: "未登录" } },
      { status: 401 }
    );
  }

  const { id, fileName } = await params;
  const info = await filesService.getTemplateDeliveryInfo(id);
  if (!info.success) {
    return NextResponse.json({ error: info.error }, { status: 404 });
  }

  if (info.data.deliveryMode !== "DOWNLOAD") {
    return NextResponse.json(
      { error: { code: "BAD_REQUEST", message: "该模板不是文件下载型" } },
      { status: 400 }
    );
  }

  // DRAFT/ARCHIVED 仅管理员可见
  if (info.data.status !== "PUBLISHED" && session.user.role !== "ADMIN") {
    return NextResponse.json(
      { error: { code: "FORBIDDEN", message: "无权访问此模板" } },
      { status: 403 }
    );
  }

  // 防路径穿越：getTemplateSourceFilePath 会校验路径在 sources/ 内
  // 路由参数由框架解码，这里不能再解码一次（文件名含 % 时会出错）
  const result = await filesService.getTemplateFileForDownload(id, fileName);
  if (!result.success) {
    return NextResponse.json({ error: result.error }, { status: 404 });
  }
  const { buffer, mimeType, fileName: downloadName } = result.data;
  const inline = request.nextUrl.searchParams.get("inline") === "1";

  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": mimeType,
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(downloadName)}`,
    },
  });
}
