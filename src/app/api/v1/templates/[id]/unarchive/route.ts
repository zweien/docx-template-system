import { NextRequest } from "next/server";
import { auditApi, authApi, unwrap, withErrors } from "@/lib/api-v1/shared";
import { requireAdmin } from "@/lib/api-token-auth";
import { unarchiveTemplate } from "@/lib/services/template.service";

interface RouteParams {
  params: Promise<{ id: string }>;
}

// POST /api/v1/templates/[id]/unarchive：取消归档，沿用原发布版本恢复为已发布（管理员 + 读写令牌）
export function POST(request: NextRequest, { params }: RouteParams) {
  return withErrors(async () => {
    const user = await authApi(request, (u) => requireAdmin(u));
    const { id } = await params;
    const template = await unwrap(await unarchiveTemplate(id), {
      INVALID_STATUS: 409,
      UPDATE_FAILED: 400,
    });
    await auditApi(request, user, "TEMPLATE_UPDATE", { type: "Template", id, name: template.name }, {
      action: "unarchive",
    });
    return Response.json({ data: { id: template.id, status: template.status } });
  });
}
