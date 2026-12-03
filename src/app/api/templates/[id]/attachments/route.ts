import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import * as attachmentsService from "@/lib/services/template-attachments.service";
import { logAudit } from "@/lib/services/audit-log.service";
import { getClientIp, getUserAgent } from "@/lib/request-utils";

// ── GET /api/templates/[id]/attachments ── 参考附件列表

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: "UNAUTHORIZED", message: "未登录" } }, { status: 401 });
  }
  const { id } = await params;

  // 草稿/归档模板的参考附件仅管理员可见（与模板本身的可见性一致）
  const template = await attachmentsService.getTemplateName(id);
  if (!template.success) {
    return NextResponse.json({ error: template.error }, { status: 404 });
  }
  if (template.data.status !== "PUBLISHED" && session.user.role !== "ADMIN") {
    return NextResponse.json({ error: { code: "NOT_FOUND", message: "模板不存在或未发布" } }, { status: 404 });
  }

  const result = await attachmentsService.listTemplateAttachments(id);
  if (!result.success) {
    return NextResponse.json({ error: result.error }, { status: 500 });
  }
  return NextResponse.json({ success: true, data: result.data });
}

// ── POST /api/templates/[id]/attachments ── 上传参考附件（仅管理员）

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth();
  if (!session?.user || session.user.role !== "ADMIN") {
    return NextResponse.json(
      { error: { code: "FORBIDDEN", message: "仅管理员可上传参考附件" } },
      { status: 403 }
    );
  }
  const { id } = await params;

  const template = await attachmentsService.getTemplateName(id);
  if (!template.success) {
    return NextResponse.json({ error: template.error }, { status: 404 });
  }

  try {
    const formData = await request.formData();
    const files = formData.getAll("files").filter((f): f is File => typeof f !== "string" && f.size > 0);
    const buffers = await Promise.all(
      files.map(async (f) => ({ name: f.name, mimeType: f.type, buffer: Buffer.from(await f.arrayBuffer()) }))
    );
    const result = await attachmentsService.uploadTemplateAttachments(id, session.user.id, buffers);

    if (!result.success) {
      const status = result.error.code === "VALIDATION_ERROR" ? 400 : result.error.code === "NOT_FOUND" ? 404 : 500;
      return NextResponse.json({ error: result.error }, { status });
    }

    await logAudit({
      userId: session.user.id,
      userName: session.user.name,
      userEmail: session.user.email,
      action: "TEMPLATE_ATTACHMENT_UPLOAD",
      targetType: "Template",
      targetId: id,
      targetName: template.data.name,
      ipAddress: getClientIp(request),
      userAgent: getUserAgent(request),
    });

    return NextResponse.json({ success: true, data: result.data }, { status: 201 });
  } catch {
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: "上传参考附件失败" } },
      { status: 500 }
    );
  }
}
