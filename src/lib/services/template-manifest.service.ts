import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import type { DeliveryMode, TemplateStatus } from "@/generated/prisma/enums";
import type { ServiceResult } from "@/types/data-table";
import { listTemplateSourceFiles } from "@/lib/file.service";

/**
 * 模板说明书：足以让非人类调用方正确选用并填写某份模板的全部信息。
 * 开放接口的列表与详情都以这里产出的结构返回。
 */

export interface ManifestPlaceholder {
  key: string;
  label: string;
  inputType: string;
  required: boolean;
  defaultValue: string | null;
  sortOrder: number;
  description: string | null;
  /** 单选 / 多选的可选值；取值就是显示文字 */
  options?: { value: string; label: string }[];
  /** 明细表的列 */
  columns?: { key: string; label: string }[];
  /** 取值来源：关联的数据表与字段 */
  source: { dataTableId: string; field: string | null } | null;
  enablePicker: boolean;
}

export interface TemplateSummary {
  id: string;
  name: string;
  description: string | null;
  deliveryMode: string;
  status: string;
  category: { id: string; name: string } | null;
  tags: { id: string; name: string }[];
  /** 当前发布版本号；从未发布时为 null */
  version: number | null;
  publishedAt: string | null;
  placeholderCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface TemplateManifest extends TemplateSummary {
  placeholders: ManifestPlaceholder[];
  /** 模板作者写给 AI 的专属填写指引 */
  fillAssistPrompt: string | null;
  dataTable: { id: string; name: string } | null;
  /** 参考附件 */
  attachments: {
    id: string;
    originalFileName: string;
    mimeType: string;
    fileSize: number;
  }[];
  /** 文件下载型的文件清单 */
  files: { fileName: string; fileSize: number }[];
  /** 相对路径，拼在系统地址之后即可调用 */
  endpoints: {
    file: string;
    validate?: string;
    generate?: string;
  };
  /** 配置上会让调用方踩坑的地方 */
  warnings: string[];
}

type PlaceholderRow = {
  key: string;
  label: string;
  inputType: string;
  required: boolean;
  defaultValue: string | null;
  sortOrder: number;
  description: string | null;
  enablePicker: boolean;
  sourceTableId: string | null;
  sourceField: string | null;
  columns: unknown;
  choiceConfig: unknown;
};

function toManifestPlaceholder(row: PlaceholderRow): ManifestPlaceholder {
  const choice = row.choiceConfig as
    | { options?: { value: string; label: string }[] }
    | null;
  return {
    key: row.key,
    label: row.label,
    inputType: row.inputType,
    required: row.required,
    defaultValue: row.defaultValue,
    sortOrder: row.sortOrder,
    description: row.description,
    options:
      row.inputType === "CHOICE_SINGLE" || row.inputType === "CHOICE_MULTI"
        ? (choice?.options ?? [])
        : undefined,
    columns:
      row.inputType === "TABLE" && Array.isArray(row.columns)
        ? (row.columns as { key: string; label: string }[])
        : undefined,
    source: row.sourceTableId
      ? { dataTableId: row.sourceTableId, field: row.sourceField }
      : null,
    enablePicker: row.enablePicker,
  };
}

function buildWarnings(placeholders: ManifestPlaceholder[]): string[] {
  const warnings: string[] = [];
  for (const ph of placeholders) {
    if (
      (ph.inputType === "CHOICE_SINGLE" || ph.inputType === "CHOICE_MULTI") &&
      (ph.options?.length ?? 0) === 0
    ) {
      warnings.push(`占位符「${ph.key}」是${ph.inputType === "CHOICE_SINGLE" ? "单选" : "多选"}，但没有配置可选项`);
    }
    if (ph.inputType === "TABLE" && (ph.columns?.length ?? 0) === 0) {
      warnings.push(`占位符「${ph.key}」是明细表，但没有配置列`);
    }
  }
  return warnings;
}

export async function listTemplateSummaries(filters: {
  page: number;
  pageSize: number;
  status?: string;
  categoryId?: string;
  tagId?: string;
  deliveryMode?: string;
  search?: string;
}): Promise<
  ServiceResult<{
    items: TemplateSummary[];
    total: number;
    page: number;
    pageSize: number;
  }>
> {
  try {
    const where: Prisma.TemplateWhereInput = {
      status: (filters.status ?? "PUBLISHED") as TemplateStatus,
    };
    if (filters.categoryId) where.categoryId = filters.categoryId;
    if (filters.deliveryMode) {
      where.deliveryMode = filters.deliveryMode as DeliveryMode;
    }
    if (filters.tagId) where.tags = { some: { tagId: filters.tagId } };
    if (filters.search) {
      where.OR = [
        { name: { contains: filters.search, mode: "insensitive" } },
        { description: { contains: filters.search, mode: "insensitive" } },
      ];
    }

    const [rows, total] = await Promise.all([
      db.template.findMany({
        where,
        skip: (filters.page - 1) * filters.pageSize,
        take: filters.pageSize,
        orderBy: { updatedAt: "desc" },
        select: {
          id: true,
          name: true,
          description: true,
          deliveryMode: true,
          status: true,
          createdAt: true,
          updatedAt: true,
          category: { select: { id: true, name: true } },
          tags: { include: { tag: { select: { id: true, name: true } } } },
          currentVersion: { select: { version: true, publishedAt: true } },
          _count: { select: { placeholders: true } },
        },
      }),
      db.template.count({ where }),
    ]);

    return {
      success: true,
      data: {
        items: rows.map((row) => ({
          id: row.id,
          name: row.name,
          description: row.description,
          deliveryMode: row.deliveryMode,
          status: row.status,
          category: row.category,
          tags: row.tags.map((t) => ({ id: t.tag.id, name: t.tag.name })),
          version: row.currentVersion?.version ?? null,
          publishedAt: row.currentVersion?.publishedAt.toISOString() ?? null,
          placeholderCount: row._count.placeholders,
          createdAt: row.createdAt.toISOString(),
          updatedAt: row.updatedAt.toISOString(),
        })),
        total,
        page: filters.page,
        pageSize: filters.pageSize,
      },
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "获取模板列表失败";
    return { success: false, error: { code: "LIST_FAILED", message } };
  }
}

export async function getTemplateManifest(
  templateId: string
): Promise<ServiceResult<TemplateManifest>> {
  try {
    const template = await db.template.findUnique({
      where: { id: templateId },
      include: {
        placeholders: { orderBy: { sortOrder: "asc" } },
        dataTable: { select: { id: true, name: true } },
        category: { select: { id: true, name: true } },
        tags: { include: { tag: { select: { id: true, name: true } } } },
        currentVersion: { select: { version: true, publishedAt: true } },
        refAttachments: { orderBy: { sortOrder: "asc" } },
      },
    });
    if (!template) {
      return { success: false, error: { code: "NOT_FOUND", message: "模板不存在" } };
    }

    const placeholders = template.placeholders.map(toManifestPlaceholder);
    const isFill = template.deliveryMode === "FILL";

    return {
      success: true,
      data: {
        id: template.id,
        name: template.name,
        description: template.description,
        deliveryMode: template.deliveryMode,
        status: template.status,
        category: template.category,
        tags: template.tags.map((t) => ({ id: t.tag.id, name: t.tag.name })),
        version: template.currentVersion?.version ?? null,
        publishedAt: template.currentVersion?.publishedAt.toISOString() ?? null,
        placeholderCount: placeholders.length,
        createdAt: template.createdAt.toISOString(),
        updatedAt: template.updatedAt.toISOString(),
        placeholders,
        fillAssistPrompt: template.fillAssistPrompt,
        dataTable: template.dataTable,
        attachments: template.refAttachments.map((a) => ({
          id: a.id,
          originalFileName: a.originalFileName,
          mimeType: a.mimeType,
          fileSize: a.fileSize,
        })),
        files: isFill ? [] : await listTemplateSourceFiles(template.id),
        endpoints: {
          file: `/api/v1/templates/${template.id}/file`,
          validate: isFill ? `/api/v1/templates/${template.id}/validate` : undefined,
          generate: isFill ? `/api/v1/templates/${template.id}/generate` : undefined,
        },
        warnings: buildWarnings(placeholders),
      },
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "获取模板详情失败";
    return { success: false, error: { code: "GET_FAILED", message } };
  }
}

/** 文件下载型的文件下载地址 */
export function templateFileUrl(templateId: string, fileName: string): string {
  return `/api/v1/templates/${templateId}/files/${encodeURIComponent(fileName)}`;
}
