import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import * as filesService from "@/lib/services/template-files.service";

// ── GET /api/templates/[id]/files ──
// 列出 DOWNLOAD 型模板 sources/ 下的文件清单（登录用户均可，PUBLISHED 才对外可见由前端控制）

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json(
      { error: { code: "UNAUTHORIZED", message: "未登录" } },
      { status: 401 }
    );
  }

  const { id } = await params;
  const result = await filesService.listTemplateFiles(id);
  if (!result.success) {
    const status = result.error.code === "NOT_FOUND" ? 404 : result.error.code === "INVALID_MODE" ? 400 : 500;
    return NextResponse.json({ error: result.error }, { status });
  }
  return NextResponse.json({ success: true, data: result.data });
}

// ── POST /api/templates/[id]/files ──
// 上传一个文件到 sources/ 并重新打包 bundle.zip（仅管理员）

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth();
  if (!session?.user || session.user.role !== "ADMIN") {
    return NextResponse.json(
      { error: { code: "FORBIDDEN", message: "仅管理员可执行此操作" } },
      { status: 403 }
    );
  }

  const { id } = await params;

  try {
    const formData = await request.formData();
    const file = formData.get("file") as File | null;

    if (!file) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: "请上传文件" } },
        { status: 400 }
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const result = await filesService.addTemplateFile(id, { name: file.name, buffer });

    if (!result.success) {
      const status = result.error.code === "NOT_FOUND" ? 404 : result.error.code === "INVALID_MODE" ? 400 : 500;
      return NextResponse.json({ error: result.error }, { status });
    }

    return NextResponse.json(
      { success: true, data: { fileName: result.data.fileName, bundleSize: result.data.bundleSize } },
      { status: 201 }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "上传文件失败";
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message } },
      { status: 500 }
    );
  }
}

// ── DELETE /api/templates/[id]/files ──
// 删除 sources/ 下指定文件并重新打包（仅管理员）

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth();
  if (!session?.user || session.user.role !== "ADMIN") {
    return NextResponse.json(
      { error: { code: "FORBIDDEN", message: "仅管理员可执行此操作" } },
      { status: 403 }
    );
  }

  const { id } = await params;

  try {
    const { fileName } = await request.json();
    if (typeof fileName !== "string" || !fileName) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: "缺少 fileName" } },
        { status: 400 }
      );
    }

    const result = await filesService.removeTemplateFile(id, fileName);
    if (!result.success) {
      const status = result.error.code === "NOT_FOUND" ? 404 : result.error.code === "INVALID_MODE" ? 400 : 500;
      return NextResponse.json({ error: result.error }, { status });
    }

    return NextResponse.json({ success: true, data: { bundleSize: result.data.bundleSize } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "删除文件失败";
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message } },
      { status: 500 }
    );
  }
}
