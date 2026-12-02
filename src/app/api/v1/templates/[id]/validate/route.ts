import { NextRequest } from "next/server";
import { ApiError, authApi, readJson, unwrap, withErrors } from "@/lib/api-v1/shared";
import { loadFillTemplate } from "@/lib/services/generation.service";
import { validateFormData } from "@/lib/services/form-validation.service";
import { v1FormDataSchema } from "@/lib/validators/api-v1";

// ── POST /api/v1/templates/[id]/validate ──
// 只校验不生成：返回与生成接口相同的字段级错误，供调用方在生成前自查。
// 已发布模板对所有令牌开放；管理员还可校验草稿模板。

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  return withErrors(async () => {
    const { id } = await params;
    const user = await authApi(request);
    const body = v1FormDataSchema.parse(await readJson(request));

    const template = unwrap(await loadFillTemplate(id, user.role === "ADMIN"), {
      NOT_FOUND: 404,
      NOT_FILL_TYPE: 400,
    });

    const result = validateFormData(template.placeholders, body.formData);
    if (!result.valid) {
      throw new ApiError(400, "VALIDATION_ERROR", "表单数据未通过校验", {
        details: result.errors,
      });
    }
    return Response.json({ data: { valid: true, normalized: result.data } });
  });
}
