import { NextRequest } from "next/server";
import { auditApi, authApi, unwrap, withErrors } from "@/lib/api-v1/shared";
import { requireAdmin } from "@/lib/api-token-auth";
import { deleteTemplateAttachment } from "@/lib/services/template-attachments.service";

interface RouteParams {
  params: Promise<{ id: string; attachmentId: string }>;
}

// DELETE /api/v1/templates/[id]/attachments/[attachmentId]：删除参考附件（管理员 + 读写令牌）
export function DELETE(request: NextRequest, { params }: RouteParams) {
  return withErrors(async () => {
    const user = await authApi(request, (u) => requireAdmin(u));
    const { id, attachmentId } = await params;
    const result = await unwrap(await deleteTemplateAttachment(id, attachmentId), {
      DELETE_FAILED: 500,
    });
    await auditApi(request, user, "TEMPLATE_ATTACHMENT_DELETE", {
      type: "Template",
      id,
      name: result.templateName,
    });
    return Response.json({ data: { deleted: true } });
  });
}
