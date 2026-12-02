import { NextRequest } from "next/server";
import {
  auditApi,
  authApi,
  unwrap,
  withErrors,
} from "@/lib/api-v1/shared";
import { requireAdmin } from "@/lib/api-token-auth";
import {
  getTemplateName,
  listTemplateAttachments,
  uploadTemplateAttachments,
  type TemplateAttachmentItem,
} from "@/lib/services/template-attachments.service";

interface RouteParams {
  params: Promise<{ id: string }>;
}

function toAttachmentItem(item: TemplateAttachmentItem) {
  return {
    id: item.id,
    originalFileName: item.originalFileName,
    mimeType: item.mimeType,
    fileSize: item.fileSize,
    createdAt: item.createdAt,
    uploadedBy: item.uploadedBy,
  };
}

// GET /api/v1/templates/[id]/attachments：列出模板的参考附件（任意有效令牌）
export function GET(request: NextRequest, { params }: RouteParams) {
  return withErrors(async () => {
    await authApi(request);
    const { id } = await params;
    const items = await unwrap(await listTemplateAttachments(id), { LIST_FAILED: 500 });
    return Response.json({ data: items.map(toAttachmentItem) });
  });
}

// POST /api/v1/templates/[id]/attachments：上传参考附件，multipart 字段 files 可多文件（管理员 + 读写令牌）
export function POST(request: NextRequest, { params }: RouteParams) {
  return withErrors(async () => {
    const user = await authApi(request, (u) => requireAdmin(u));
    const { id } = await params;

    const template = await unwrap(await getTemplateName(id), { GET_FAILED: 500 });

    const formData = await request.formData();
    const files = formData.getAll("files").filter((f): f is File => typeof f !== "string" && f.size > 0);
    const uploaded = await Promise.all(
      files.map(async (f) => ({
        name: f.name,
        mimeType: f.type,
        buffer: Buffer.from(await f.arrayBuffer()),
      }))
    );

    const data = await unwrap(await uploadTemplateAttachments(id, user.userId, uploaded), {
      VALIDATION_ERROR: 400,
      INTERNAL_ERROR: 500,
    });

    await auditApi(request, user, "TEMPLATE_ATTACHMENT_UPLOAD", { type: "Template", id, name: template.name });
    return Response.json({ data }, { status: 201 });
  });
}
