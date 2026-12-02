import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/api-token-auth";
import {
  ApiError,
  auditApi,
  authApi,
  readTemplateForm,
  unwrap,
  withErrors,
} from "@/lib/api-v1/shared";
import {
  getTemplateManifest,
  listTemplateSummaries,
} from "@/lib/services/template-manifest.service";
import { createTemplate } from "@/lib/services/template.service";
import { parsePlaceholders } from "@/lib/services/placeholder.service";
import { v1TemplateListQuerySchema } from "@/lib/validators/api-v1";
import { createTemplateSchema } from "@/validators/template";

// ── GET /api/v1/templates ──
// 列出模板。默认只有已发布模板；管理员可用 status 查看草稿与归档模板。

export async function GET(request: NextRequest) {
  return withErrors(async () => {
    const query = v1TemplateListQuerySchema.parse(
      Object.fromEntries(request.nextUrl.searchParams)
    );

    // 按状态筛选仅限管理员：草稿和归档模板不对普通令牌开放
    await authApi(
      request,
      query.status !== undefined
        ? (user) => requireAdmin(user, { write: false })
        : undefined
    );

    const data = unwrap(await listTemplateSummaries(query));
    return Response.json({
      data: data.items,
      page: {
        page: data.page,
        pageSize: data.pageSize,
        total: data.total,
        totalPages: Math.max(1, Math.ceil(data.total / data.pageSize)),
      },
    });
  });
}

// ── POST /api/v1/templates ──
// 新建模板（管理员）。填表生成型必须带 docx 文件，创建后自动解析占位符。

export async function POST(request: NextRequest) {
  return withErrors(async () => {
    const user = await authApi(request, requireAdmin);
    const { meta, file } = await readTemplateForm(request);
    const deliveryMode = meta.deliveryMode ?? "FILL";

    if (!meta.name) {
      throw new ApiError(400, "VALIDATION_ERROR", "模板名称不能为空");
    }
    const parsed = createTemplateSchema.parse({
      name: meta.name,
      description: meta.description,
      deliveryMode,
    });
    if (deliveryMode === "FILL") {
      if (!file) {
        throw new ApiError(400, "VALIDATION_ERROR", "请上传文件");
      }
      if (!file.name.toLowerCase().endsWith(".docx")) {
        throw new ApiError(400, "VALIDATION_ERROR", "仅支持 .docx 格式文件");
      }
    }

    const created = unwrap(
      await createTemplate(
        {
          ...parsed,
          createdById: user.userId,
          categoryId: meta.categoryId,
          tagIds: meta.tagIds,
        },
        file?.buffer ?? Buffer.alloc(0),
        file?.name ?? ""
      )
    );
    await auditApi(request, user, "TEMPLATE_CREATE", {
      type: "Template",
      id: created.id,
      name: created.name,
    });

    // 填表生成型创建后立即解析占位符，调用方不必再调一次解析接口
    let parseWarning: string | undefined;
    if (deliveryMode === "FILL") {
      const parsedPlaceholders = await parsePlaceholders(created.id);
      if (!parsedPlaceholders.success) {
        parseWarning = `解析占位符失败：${parsedPlaceholders.error.message}`;
      }
    }

    const manifest = unwrap(await getTemplateManifest(created.id));
    if (parseWarning) manifest.warnings.push(parseWarning);
    return Response.json({ data: manifest }, { status: 201 });
  });
}
