import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { saveTemplateRefAttachment } from "@/lib/file.service";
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
  const attachments = await db.templateAttachment.findMany({
    where: { templateId: id },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    select: {
      id: true,
      originalFileName: true,
      fileName: true,
      mimeType: true,
      fileSize: true,
      createdAt: true,
      uploadedBy: { select: { name: true } },
    },
  });
  return NextResponse.json({ success: true, data: attachments });
}

// ── POST /api/templates/[id]/attachments ── 上传参考附件（仅管理员）

const MAX_REF_ATTACHMENT_SIZE = 50 * 1024 * 1024; // 50MB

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

  const template = await db.template.findUnique({ where: { id }, select: { id: true, name: true } });
  if (!template) {
    return NextResponse.json({ error: { code: "NOT_FOUND", message: "模板不存在" } }, { status: 404 });
  }

  try {
    const formData = await request.formData();
    const files = formData.getAll("files").filter((f): f is File => typeof f !== "string" && f.size > 0);
    if (files.length === 0) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: "请选择文件" } },
        { status: 400 }
      );
    }

    const created: Array<{ id: string; originalFileName: string; mimeType: string; fileSize: number }> = [];
    for (const file of files) {
      if (file.size > MAX_REF_ATTACHMENT_SIZE) {
        return NextResponse.json(
          { error: { code: "VALIDATION_ERROR", message: `文件「${file.name}」超过 50MB 限制` } },
          { status: 400 }
        );
      }
      const buffer = Buffer.from(await file.arrayBuffer());
      const attachmentId = randomUUID();
      const meta = await saveTemplateRefAttachment(buffer, file.name, id, attachmentId);
      const count = await db.templateAttachment.count({ where: { templateId: id } });
      const record = await db.templateAttachment.create({
        data: {
          id: attachmentId,
          templateId: id,
          fileName: meta.fileName,
          originalFileName: file.name,
          mimeType: file.type || "application/octet-stream",
          fileSize: buffer.length,
          filePath: meta.filePath,
          uploadedById: session.user.id,
          sortOrder: count,
        },
      });
      created.push({
        id: record.id,
        originalFileName: record.originalFileName,
        mimeType: record.mimeType,
        fileSize: record.fileSize,
      });
    }

    await logAudit({
      userId: session.user.id,
      userName: session.user.name,
      userEmail: session.user.email,
      action: "TEMPLATE_ATTACHMENT_UPLOAD",
      targetType: "Template",
      targetId: id,
      targetName: template.name,
      ipAddress: getClientIp(request),
      userAgent: getUserAgent(request),
    });

    return NextResponse.json({ success: true, data: created }, { status: 201 });
  } catch {
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: "上传参考附件失败" } },
      { status: 500 }
    );
  }
}
