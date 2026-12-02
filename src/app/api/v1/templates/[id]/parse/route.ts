import { NextRequest } from "next/server";
import { authApi, unwrap, withErrors } from "@/lib/api-v1/shared";
import { requireAdmin } from "@/lib/api-token-auth";
import { parsePlaceholders } from "@/lib/services/placeholder.service";

interface RouteParams {
  params: Promise<{ id: string }>;
}

// POST /api/v1/templates/[id]/parse：从工作稿文件重新解析占位符（管理员 + 读写令牌）
export function POST(request: NextRequest, { params }: RouteParams) {
  return withErrors(async () => {
    await authApi(request, (u) => requireAdmin(u));
    const { id } = await params;
    const data = await unwrap(await parsePlaceholders(id), { PARSE_FAILED: 400 });
    return Response.json({ data });
  });
}
