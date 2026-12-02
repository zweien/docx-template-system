import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import * as screenshotService from "@/lib/services/template-screenshot.service";

// ── POST /api/templates/[id]/screenshot ──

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
    const file = formData.get("screenshot") as File | null;

    if (!file) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: "请选择图片文件" } },
        { status: 400 }
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const result = await screenshotService.saveTemplateScreenshot(id, {
      name: file.name,
      mimeType: file.type,
      buffer,
    });

    if (!result.success) {
      const status = result.error.code === "NOT_FOUND" ? 404 : 400;
      return NextResponse.json({ error: result.error }, { status });
    }

    return NextResponse.json({ success: true, data: { path: result.data.path } });
  } catch (_error) {
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: "上传截图失败" } },
      { status: 500 }
    );
  }
}

// ── DELETE /api/templates/[id]/screenshot ──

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
  const result = await screenshotService.removeTemplateScreenshot(id);

  if (!result.success) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }

  return NextResponse.json({ success: true, data: null });
}
