import { NextRequest } from "next/server";
import { auditApi, authApi, unwrap, withErrors } from "@/lib/api-v1/shared";
import { requireAdmin } from "@/lib/api-token-auth";
import { archiveTemplate } from "@/lib/services/template.service";

interface RouteParams {
  params: Promise<{ id: string }>;
}

// POST /api/v1/templates/[id]/archive：归档已发布的模板（管理员 + 读写令牌）
export function POST(request: NextRequest, { params }: RouteParams) {
  return withErrors(async () => {
    const user = await authApi(request, (u) => requireAdmin(u));
    const { id } = await params;
    const template = await unwrap(await archiveTemplate(id), {
      INVALID_STATUS: 409,
      UPDATE_FAILED: 400,
    });
    await auditApi(request, user, "TEMPLATE_UPDATE", { type: "Template", id, name: template.name }, {
      action: "archive",
    });
    return Response.json({ data: { id: template.id, status: template.status } });
  });
}
