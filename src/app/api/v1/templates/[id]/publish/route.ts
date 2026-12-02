import { NextRequest } from "next/server";
import { auditApi, authApi, unwrap, withErrors } from "@/lib/api-v1/shared";
import { requireAdmin } from "@/lib/api-token-auth";
import { publishTemplate } from "@/lib/services/template-version.service";
import { getTemplateManifest } from "@/lib/services/template-manifest.service";

interface RouteParams {
  params: Promise<{ id: string }>;
}

// POST /api/v1/templates/[id]/publish：把工作稿固定为新版本并发布（管理员 + 读写令牌）
export function POST(request: NextRequest, { params }: RouteParams) {
  return withErrors(async () => {
    const user = await authApi(request, (u) => requireAdmin(u));
    const { id } = await params;
    const name = unwrap(await getTemplateManifest(id)).name;
    const data = await unwrap(await publishTemplate(id, user.userId), {
      NO_PLACEHOLDERS: 409,
      NO_FILES: 409,
    });
    await auditApi(request, user, "TEMPLATE_PUBLISH", { type: "Template", id, name }, {
      version: data.version,
    });
    return Response.json({ data });
  });
}
