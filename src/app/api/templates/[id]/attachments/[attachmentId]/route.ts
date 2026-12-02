import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import * as attachmentsService from "@/lib/services/template-attachments.service";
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

  const result = await attachmentsService.deleteTemplateAttachment(id, attachmentId);
  if (!result.success) {
    return NextResponse.json({ error: result.error }, { status: 404 });
  }

  await logAudit({
    userId: session.user.id,
    userName: session.user.name,
    userEmail: session.user.email,
    action: "TEMPLATE_ATTACHMENT_DELETE",
    targetType: "Template",
    targetId: id,
    targetName: result.data.templateName,
    ipAddress: getClientIp(request),
    userAgent: getUserAgent(request),
  });

  return NextResponse.json({ success: true, data: null });
}
