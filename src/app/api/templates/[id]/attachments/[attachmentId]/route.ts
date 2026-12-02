import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { deleteFile } from "@/lib/file.service";
import { logAudit } from "@/lib/services/audit-log.service";
import { getClientIp, getUserAgent } from "@/lib/request-utils";

// ── DELETE /api/templates/[id]/attachments/[attachmentId] ── 删除参考附件（仅管理员）

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; attachmentId: string }> }
) {
  const session = await auth();
  if (!session?.user || session.user.role !== "ADMIN") {
    return NextResponse.json(
      { error: { code: "FORBIDDEN", message: "仅管理员可删除参考附件" } },
      { status: 403 }
    );
  }
  const { id, attachmentId } = await params;

  const attachment = await db.templateAttachment.findUnique({
    where: { id: attachmentId },
    select: { filePath: true, originalFileName: true, template: { select: { id: true, name: true } } },
  });
  if (!attachment || attachment.template.id !== id) {
    return NextResponse.json({ error: { code: "NOT_FOUND", message: "附件不存在" } }, { status: 404 });
  }

  await db.templateAttachment.delete({ where: { id: attachmentId } });
  await deleteFile(attachment.filePath).catch(() => {});

  await logAudit({
    userId: session.user.id,
    userName: session.user.name,
    userEmail: session.user.email,
    action: "TEMPLATE_ATTACHMENT_DELETE",
    targetType: "Template",
    targetId: id,
    targetName: attachment.template.name,
    ipAddress: getClientIp(request),
    userAgent: getUserAgent(request),
  });

  return NextResponse.json({ success: true, data: null });
}
