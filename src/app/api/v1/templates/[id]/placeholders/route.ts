import { NextRequest } from "next/server";
import { authApi, readJson, unwrap, withErrors } from "@/lib/api-v1/shared";
import { requireAdmin } from "@/lib/api-token-auth";
import { updatePlaceholders } from "@/lib/services/placeholder.service";
import { updatePlaceholdersSchema } from "@/validators/placeholder";

interface RouteParams {
  params: Promise<{ id: string }>;
}

// PUT /api/v1/templates/[id]/placeholders：批量保存占位符配置（管理员 + 读写令牌）
// 请求体与界面接口一致：{ placeholders: [...] }
export function PUT(request: NextRequest, { params }: RouteParams) {
  return withErrors(async () => {
    await authApi(request, (u) => requireAdmin(u));
    const { id } = await params;
    const body = updatePlaceholdersSchema.parse(await readJson(request));
    const data = await unwrap(await updatePlaceholders(id, body.placeholders), {
      UPDATE_FAILED: 400,
    });
    return Response.json({ data });
  });
}
