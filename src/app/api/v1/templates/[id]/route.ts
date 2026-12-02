import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/api-token-auth";
import {
  ApiError,
  auditApi,
  authApi,
  readJson,
  readTemplateForm,
  unwrap,
  withErrors,
} from "@/lib/api-v1/shared";
import {
  getTemplateManifest,
  type TemplateManifest,
} from "@/lib/services/template-manifest.service";
import {
  deleteTemplate,
  getTemplateDeletionImpact,
  updateTemplate,
} from "@/lib/services/template.service";
import { parsePlaceholders } from "@/lib/services/placeholder.service";
import { v1TemplatePatchSchema } from "@/lib/validators/api-v1";
import { createTemplateSchema } from "@/validators/template";

interface RouteParams {
  params: Promise<{ id: string }>;
}

// ── GET /api/v1/templates/[id] ──
// 模板说明书：选用并填写这份模板所需的全部信息。
// 已发布模板对所有令牌可见；草稿与归档模板仅管理员可见。

export async function GET(request: NextRequest, { params }: RouteParams) {
  return withErrors(async () => {
    const { id } = await params;
    const user = await authApi(request);

    const manifest = unwrap(await getTemplateManifest(id));
    if (manifest.status !== "PUBLISHED" && user.role !== "ADMIN") {
      throw new ApiError(404, "NOT_FOUND", "模板不存在或未发布");
    }
    return Response.json({ data: manifest });
  });
}

// ── PATCH /api/v1/templates/[id] ──
// 修改模板的基本信息（管理员）。状态不在这里改。

export async function PATCH(request: NextRequest, { params }: RouteParams) {
  return withErrors(async () => {
    const user = await authApi(request, requireAdmin);
    const { id } = await params;
    const body = await readJson(request);
    if (body && typeof body === "object" && "status" in body) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "状态不能直接修改：发布、归档、取消归档请使用对应接口"
      );
    }
    const parsed = v1TemplatePatchSchema.parse(body);

    const updated = unwrap(await updateTemplate(id, parsed));
    await auditApi(request, user, "TEMPLATE_UPDATE", {
      type: "Template",
      id,
      name: updated.name,
    }, { fields: Object.keys(parsed) });

    return Response.json({ data: unwrap(await getTemplateManifest(id)) });
  });
}

// ── PUT /api/v1/templates/[id] ──
// 替换工作稿文件（管理员，仅填表生成型）。替换后模板回到未发布状态，
// 并按新文件重新解析占位符（按键名合并，保留已有配置）。

export async function PUT(request: NextRequest, { params }: RouteParams) {
  return withErrors(async () => {
    const user = await authApi(request, requireAdmin);
    const { id } = await params;
    const { meta, file } = await readTemplateForm(request);

    if (!file) {
      throw new ApiError(400, "VALIDATION_ERROR", "请上传文件");
    }
    if (!file.name.toLowerCase().endsWith(".docx")) {
      throw new ApiError(400, "VALIDATION_ERROR", "仅支持 .docx 格式文件");
    }
    const current = unwrap(await getTemplateManifest(id));
    if (current.deliveryMode !== "FILL") {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "文件下载型模板的文件请通过 files 接口管理"
      );
    }

    // 可顺带修改基本信息
    const patch: Record<string, unknown> = {};
    if (meta.name !== undefined) {
      patch.name = createTemplateSchema.shape.name.parse(meta.name);
    }
    if (meta.description !== undefined) patch.description = meta.description;
    if (meta.categoryId !== undefined) patch.categoryId = meta.categoryId;
    if (meta.tagIds !== undefined) patch.tagIds = meta.tagIds;
    if (meta.fillAssistPrompt !== undefined) patch.fillAssistPrompt = meta.fillAssistPrompt;

    const updated = unwrap(
      await updateTemplate(id, {
        fileBuffer: file.buffer,
        originalFileName: file.name,
        ...patch,
      })
    );

    const reparsed = await parsePlaceholders(id);
    await auditApi(request, user, "TEMPLATE_UPDATE", {
      type: "Template",
      id,
      name: updated.name,
    }, {
      action: "replace-file",
      originalFileName: file.name,
      parseSucceeded: reparsed.success,
    });

    const manifest: TemplateManifest = unwrap(await getTemplateManifest(id));
    if (!reparsed.success) {
      manifest.warnings.push(`解析占位符失败：${reparsed.error.message}`);
    }
    return Response.json({ data: manifest });
  });
}

// ── DELETE /api/v1/templates/[id] ──
// 删除模板（管理员）。已发布的模板必须先归档；不带 confirm 时只返回将被连带删除的数量。

export async function DELETE(request: NextRequest, { params }: RouteParams) {
  return withErrors(async () => {
    const user = await authApi(request, requireAdmin);
    const { id } = await params;
    const confirmed = ["1", "true"].includes(
      request.nextUrl.searchParams.get("confirm") ?? ""
    );

    const impact = unwrap(await getTemplateDeletionImpact(id));
    if (impact.status === "PUBLISHED") {
      throw new ApiError(409, "TEMPLATE_PUBLISHED", "已发布的模板需先归档才能删除");
    }
    if (!confirmed) {
      // 不带确认标志时服务会拒绝并给出带数量的说明，这里原样转述
      const probe = await deleteTemplate(id);
      throw new ApiError(
        409,
        "CONFIRM_REQUIRED",
        probe.success ? "请确认后重试" : probe.error.message,
        { impact }
      );
    }

    const name = unwrap(await getTemplateManifest(id)).name;
    unwrap(await deleteTemplate(id, { confirmed: true }), { TEMPLATE_PUBLISHED: 409 });
    await auditApi(request, user, "TEMPLATE_DELETE", { type: "Template", id, name }, {
      records: impact.records,
      drafts: impact.drafts,
    });
    return Response.json({ data: { deleted: true } });
  });
}
