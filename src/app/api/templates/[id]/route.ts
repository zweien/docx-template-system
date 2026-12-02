import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import * as templateService from "@/lib/services/template.service";
import { updateTemplateSchema } from "@/validators/template";
import { logAudit } from "@/lib/services/audit-log.service";
import { getClientIp, getUserAgent } from "@/lib/request-utils";

// ── GET /api/templates/[id] ──

export async function GET(
  request: NextRequest,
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
  const result = await templateService.getTemplate(id);

  if (!result.success) {
    const status = result.error.code === "NOT_FOUND" ? 404 : 400;
    return NextResponse.json({ error: result.error }, { status });
  }

  return NextResponse.json({ success: true, data: result.data });
}

// ── PUT /api/templates/[id] ──

export async function PUT(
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
    // 兼容 JSON 与 FormData：FormData 携带可选的新模板文件（FILL 型替换文件）
    let body: Record<string, unknown>;
    let fileBuffer: Buffer | undefined;
    let originalName: string | undefined;
    const contentType = request.headers.get("content-type") ?? "";
    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      const file = formData.get("file");
      if (file && typeof file !== "string") {
        fileBuffer = Buffer.from(await file.arrayBuffer());
        originalName = file.name;
      }
      const str = (key: string) => {
        const v = formData.get(key);
        return typeof v === "string" && v !== "" ? v : undefined;
      };
      body = {
        name: str("name"),
        description: str("description"),
        categoryId: str("categoryId") ?? null,
        tagIds: str("tagIds") ? str("tagIds")!.split(",").filter(Boolean) : undefined,
        fillAssistPrompt: str("fillAssistPrompt") ?? null,
        dataTableId: str("dataTableId") ?? null,
        fieldMapping: str("fieldMapping") ? JSON.parse(str("fieldMapping")!) : undefined,
        status: str("status"),
      };
    } else {
      body = await request.json();
    }
    const parsed = updateTemplateSchema.parse(body);

    // Handle status change separately
    if (parsed.status !== undefined) {
      const statusResult = await templateService.changeStatus(id, parsed.status);
      if (!statusResult.success) {
        return NextResponse.json(
          { error: statusResult.error },
          { status: 400 }
        );
      }
    }

    // Build update data including P2 fields
    const updateData: {
      name?: string;
      description?: string;
      dataTableId?: string | null;
      fieldMapping?: Record<string, string | null>;
      categoryId?: string | null;
      tagIds?: string[];
      fillAssistPrompt?: string | null;
      fileBuffer?: Buffer;
      originalFileName?: string;
    } = {};

    if (parsed.name !== undefined) updateData.name = parsed.name;
    if (parsed.description !== undefined) updateData.description = parsed.description;
    // P2: 处理关联字段
    if (parsed.dataTableId !== undefined) updateData.dataTableId = parsed.dataTableId;
    if (parsed.fieldMapping !== undefined) updateData.fieldMapping = parsed.fieldMapping;
    if (parsed.categoryId !== undefined) updateData.categoryId = parsed.categoryId;
    if (parsed.tagIds !== undefined) updateData.tagIds = parsed.tagIds;
    if (parsed.fillAssistPrompt !== undefined) updateData.fillAssistPrompt = parsed.fillAssistPrompt;
    if (fileBuffer && originalName) {
      updateData.fileBuffer = fileBuffer;
      updateData.originalFileName = originalName;
    }

    // Only call updateTemplate if there's something to update
    if (Object.keys(updateData).length > 0) {
      const updateResult = await templateService.updateTemplate(id, updateData);
      if (!updateResult.success) {
        return NextResponse.json(
          { error: updateResult.error },
          { status: 400 }
        );
      }
      await logAudit({
        userId: session.user.id,
        userName: session.user.name,
        userEmail: session.user.email,
        action: "TEMPLATE_UPDATE",
        targetType: "Template",
        targetId: id,
        targetName: updateResult.data.name,
        ipAddress: getClientIp(request),
        userAgent: getUserAgent(request),
      });

      return NextResponse.json({ success: true, data: updateResult.data });
    }

    // If only status was changed, fetch the updated template
    const template = await templateService.getTemplate(id);
    if (!template.success) {
      return NextResponse.json(
        { error: template.error },
        { status: 400 }
      );
    }

    await logAudit({
      userId: session.user.id,
      userName: session.user.name,
      userEmail: session.user.email,
      action: "TEMPLATE_UPDATE",
      targetType: "Template",
      targetId: id,
      targetName: template.data.name,
      ipAddress: getClientIp(request),
      userAgent: getUserAgent(request),
    });

    return NextResponse.json({ success: true, data: template.data });
  } catch (error) {
    if (error instanceof Error && "issues" in error) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: "参数校验失败" } },
        { status: 400 }
      );
    }
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: "更新模板失败" } },
      { status: 500 }
    );
  }
}

// ── DELETE /api/templates/[id]?confirm=1 ──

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
  const confirmed = request.nextUrl.searchParams.get("confirm") === "1";

  // 删除前统计关联数据：未确认时随 409 一并返回，已确认时写入审计日志
  const impactResult = await templateService.getTemplateDeletionImpact(id);
  const impact = impactResult.success ? impactResult.data : null;

  const result = await templateService.deleteTemplate(id, { confirmed });

  if (!result.success) {
    if (result.error.code === "CONFIRM_REQUIRED") {
      return NextResponse.json(
        { error: result.error, impact },
        { status: 409 }
      );
    }
    const status =
      result.error.code === "NOT_FOUND"
        ? 404
        : result.error.code === "TEMPLATE_PUBLISHED"
          ? 409
          : 400;
    return NextResponse.json({ error: result.error }, { status });
  }

  await logAudit({
    userId: session.user.id,
    userName: session.user.name,
    userEmail: session.user.email,
    action: "TEMPLATE_DELETE",
    targetType: "Template",
    targetId: id,
    detail: impact ? { records: impact.records, drafts: impact.drafts } : undefined,
    ipAddress: getClientIp(request),
    userAgent: getUserAgent(request),
  });

  return NextResponse.json({ success: true, data: null });
}
