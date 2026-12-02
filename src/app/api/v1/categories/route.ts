import { NextRequest } from "next/server";
import { ApiError, authApi, readJson, withErrors } from "@/lib/api-v1/shared";
import { requireAdmin } from "@/lib/api-token-auth";
import {
  createCategory,
  listCategoriesWithPublishedCount,
} from "@/lib/services/category.service";
import { createCategorySchema } from "@/validators/category";

// GET /api/v1/categories：分类列表（任意有效令牌）；templateCount 为已发布模板数
export function GET(request: NextRequest) {
  return withErrors(async () => {
    await authApi(request);
    const result = await listCategoriesWithPublishedCount();
    if (!result.success) {
      throw new ApiError(500, result.error.code, result.error.message);
    }
    return Response.json({ data: result.data });
  });
}

// POST /api/v1/categories：创建分类（管理员 + 读写令牌）
export function POST(request: NextRequest) {
  return withErrors(async () => {
    await authApi(request, (u) => requireAdmin(u));
    const validated = createCategorySchema.parse(await readJson(request));
    const result = await createCategory(validated);
    if (!result.success) {
      if (result.error.code === "DUPLICATE_NAME") {
        throw new ApiError(409, "ALREADY_EXISTS", result.error.message);
      }
      throw new ApiError(500, result.error.code, result.error.message);
    }
    return Response.json({ data: result.data }, { status: 201 });
  });
}
