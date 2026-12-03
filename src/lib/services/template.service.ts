import { db } from "@/lib/db";
import { saveTemplateDraft, deleteTemplateDir, deleteFile, type FilePathMeta } from "@/lib/file.service";
import { UPLOAD_DIR } from "@/lib/constants/upload";
import type { TemplateListItem, TemplateWithRelation } from "@/types/template";
import type { PlaceholderItem } from "@/types/placeholder";
import { join } from "path";

// ── Unified return type ──

type ServiceResult<T> =
  | { success: true; data: T }
  | { success: false; error: { code: string; message: string } };

// ── Helpers ──

function mapTemplateToListItem(row: {
  id: string;
  name: string;
  fileName: string;
  originalFileName: string;
  fileSize: number;
  status: string;
  deliveryMode: string;
  createdAt: Date;
  screenshot?: string | null;
  category?: { name: string } | null;
  tags?: { tag: { id: string; name: string } }[] | null;
}): TemplateListItem {
  return {
    id: row.id,
    name: row.name,
    fileName: row.fileName,
    originalFileName: row.originalFileName,
    fileSize: row.fileSize,
    status: row.status,
    deliveryMode: row.deliveryMode,
    createdAt: row.createdAt.toISOString(),
    screenshot: row.screenshot ?? null,
    categoryName: row.category?.name ?? null,
    tags: (row.tags ?? []).map((t) => ({ id: t.tag.id, name: t.tag.name })),
  };
}

function mapPlaceholderItem(row: {
  id: string;
  key: string;
  label: string;
  inputType: string;
  required: boolean;
  defaultValue: string | null;
  sortOrder: number;
  sourceTableId: string | null;
  sourceField: string | null;
  enablePicker: boolean;
  columns?: unknown;
  description: string | null;
}): PlaceholderItem {
  return {
    id: row.id,
    key: row.key,
    label: row.label,
    inputType: row.inputType,
    required: row.required,
    defaultValue: row.defaultValue,
    sortOrder: row.sortOrder,
    sourceTableId: row.sourceTableId,
    sourceField: row.sourceField,
    enablePicker: row.enablePicker,
    columns: row.columns as PlaceholderItem["columns"],
    description: row.description,
  };
}

// ── Public API ──

export async function listTemplates(filters: {
  page: number;
  pageSize: number;
  status?: string;
  categoryId?: string;
  tagIds?: string[];
  search?: string;
  deliveryMode?: string;
}): Promise<ServiceResult<{
  items: TemplateListItem[];
  total: number;
  page: number;
  pageSize: number;
}>> {
  try {
    const where: Record<string, unknown> = {};
    if (filters.status) {
      where.status = filters.status;
    }
    if (filters.categoryId) {
      where.categoryId = filters.categoryId;
    }
    if (filters.deliveryMode) {
      where.deliveryMode = filters.deliveryMode;
    }
    if (filters.search) {
      // 搜索同时匹配名称与简介（不区分大小写）
      where.OR = [
        { name: { contains: filters.search, mode: "insensitive" } },
        { description: { contains: filters.search, mode: "insensitive" } },
      ];
    }
    if (filters.tagIds && filters.tagIds.length > 0) {
      where.tags = { some: { tagId: { in: filters.tagIds } } };
    }

    const [rows, total] = await Promise.all([
      db.template.findMany({
        where,
        skip: (filters.page - 1) * filters.pageSize,
        take: filters.pageSize,
        orderBy: { createdAt: "desc" },
        include: {
          createdBy: { select: { name: true } },
          category: { select: { name: true } },
          tags: { include: { tag: { select: { id: true, name: true } } } },
        },
      }),
      db.template.count({ where }),
    ]);

    return {
      success: true,
      data: {
        items: rows.map((r) => mapTemplateToListItem(r)),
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

export async function getTemplate(
  id: string
): Promise<ServiceResult<TemplateWithRelation>> {
  try {
    const template = await db.template.findUnique({
      where: { id },
      include: {
        placeholders: { orderBy: { sortOrder: "asc" } },
        createdBy: { select: { name: true } },
        // P2: 包含关联的数据表信息
        dataTable: { select: { id: true, name: true } },
        category: { select: { name: true } },
        tags: { include: { tag: { select: { id: true, name: true } } } },
        currentVersion: {
          select: {
            id: true,
            version: true,
            publishedAt: true,
            publishedBy: { select: { name: true } },
          },
        },
      },
    });

    if (!template) {
      return {
        success: false,
        error: { code: "NOT_FOUND", message: "模板不存在" },
      };
    }

    return {
      success: true,
      data: {
        ...mapTemplateToListItem(template),
        categoryId: template.categoryId,
        description: template.description,
        screenshot: template.screenshot,
        createdById: template.createdById,
        placeholders: template.placeholders.map(mapPlaceholderItem),
        // P2: 返回关联信息
        dataTableId: template.dataTableId,
        dataTable: template.dataTable ?? undefined,
        fieldMapping: template.fieldMapping as Record<string, string | null> | null,
        currentVersion: template.currentVersion
          ? {
              id: template.currentVersion.id,
              version: template.currentVersion.version,
              publishedAt: template.currentVersion.publishedAt.toISOString(),
              publishedByName: template.currentVersion.publishedBy.name,
            }
          : null,
      },
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "获取模板详情失败";
    return { success: false, error: { code: "GET_FAILED", message } };
  }
}

export async function createTemplate(
  data: { name: string; description?: string; createdById: string; categoryId?: string; tagIds?: string[]; deliveryMode?: "FILL" | "DOWNLOAD" },
  fileBuffer: Buffer,
  originalName: string
): Promise<ServiceResult<TemplateListItem>> {
  try {
    const id = crypto.randomUUID();
    const deliveryMode = data.deliveryMode ?? "FILL";

    if (deliveryMode === "DOWNLOAD") {
      // DOWNLOAD 型：不接收单文件，filePath/fileSize 占位，后续由 files API 填充 sources/ 并打包
      const template = await db.template.create({
        data: {
          id,
          name: data.name,
          description: data.description ?? null,
          fileName: "bundle.zip",
          originalFileName: `${data.name}.zip`,
          filePath: join(process.cwd(), UPLOAD_DIR, "templates", id, "bundle.zip"),
          fileSize: 0,
          status: "DRAFT",
          deliveryMode: "DOWNLOAD",
          createdById: data.createdById,
          categoryId: data.categoryId ?? null,
        },
        include: {
          category: { select: { name: true } },
          tags: { include: { tag: { select: { id: true, name: true } } } },
        },
      });

      if (data.tagIds && data.tagIds.length > 0) {
        await db.tagOnTemplate.createMany({
          data: data.tagIds.map((tagId) => ({ templateId: id, tagId })),
        });
        const templateWithTags = await db.template.findUnique({
          where: { id },
          include: {
            category: { select: { name: true } },
            tags: { include: { tag: { select: { id: true, name: true } } } },
          },
        });
        return { success: true, data: mapTemplateToListItem(templateWithTags!) };
      }

      return { success: true, data: mapTemplateToListItem(template) };
    }

    // FILL 型：原有逻辑
    const fileMeta: FilePathMeta = await saveTemplateDraft(id, fileBuffer, originalName);

    const template = await db.template.create({
      data: {
        id,
        name: data.name,
        description: data.description ?? null,
        fileName: fileMeta.fileName,
        originalFileName: originalName,
        filePath: fileMeta.filePath,
        fileSize: fileBuffer.length,
        status: "DRAFT",
        deliveryMode: "FILL",
        createdById: data.createdById,
        categoryId: data.categoryId ?? null,
      },
      include: {
        category: { select: { name: true } },
        tags: { include: { tag: { select: { id: true, name: true } } } },
      },
    });

    if (data.tagIds && data.tagIds.length > 0) {
      await db.tagOnTemplate.createMany({
        data: data.tagIds.map((tagId) => ({ templateId: id, tagId })),
      });
      // Re-fetch to include the newly created tags
      const templateWithTags = await db.template.findUnique({
        where: { id },
        include: {
          category: { select: { name: true } },
          tags: { include: { tag: { select: { id: true, name: true } } } },
        },
      });
      return { success: true, data: mapTemplateToListItem(templateWithTags!) };
    }

    return { success: true, data: mapTemplateToListItem(template) };
  } catch (error) {
    const message = error instanceof Error ? error.message : "创建模板失败";
    return { success: false, error: { code: "CREATE_FAILED", message } };
  }
}

export async function updateTemplate(
  id: string,
  data: {
    name?: string;
    description?: string;
    // P2: 新增字段
    dataTableId?: string | null;
    fieldMapping?: Record<string, string | null>;
    categoryId?: string | null;
    tagIds?: string[];
    fillAssistPrompt?: string | null;
    // FILL 型替换模板文件：新文件内容与原始文件名
    fileBuffer?: Buffer;
    originalFileName?: string;
  }
): Promise<ServiceResult<TemplateListItem>> {
  try {
    const updateData: Record<string, unknown> = {};
    if (data.name !== undefined) updateData.name = data.name;
    if (data.description !== undefined) updateData.description = data.description;

    // 替换模板文件：保存新文件并更新引用（预览/下载/解析跟随新文件）。
    // 状态回到 DRAFT：currentVersion 仍指向旧版本，需重新发布后生成才会使用新文件。
    if (data.fileBuffer && data.originalFileName) {
      const template = await db.template.findUnique({ where: { id }, select: { deliveryMode: true } });
      if (template?.deliveryMode === "FILL") {
        const fileMeta = await saveTemplateDraft(id, data.fileBuffer, data.originalFileName);
        updateData.fileName = fileMeta.fileName;
        updateData.filePath = fileMeta.filePath;
        updateData.fileSize = data.fileBuffer.length;
        updateData.originalFileName = data.originalFileName;
        updateData.status = "DRAFT";
      }
    }
    // P2: 处理关联字段
    if (data.dataTableId !== undefined) updateData.dataTableId = data.dataTableId;
    if (data.fieldMapping !== undefined) {
      updateData.fieldMapping = data.fieldMapping;
    }
    if (data.categoryId !== undefined) updateData.categoryId = data.categoryId;
    if (data.fillAssistPrompt !== undefined) updateData.fillAssistPrompt = data.fillAssistPrompt;

    const template = await db.template.update({
      where: { id },
      data: updateData,
      include: {
        category: { select: { name: true } },
        tags: { include: { tag: { select: { id: true, name: true } } } },
      },
    });

    // Handle tag updates: delete existing then create new ones
    if (data.tagIds !== undefined) {
      await db.tagOnTemplate.deleteMany({ where: { templateId: id } });
      if (data.tagIds.length > 0) {
        await db.tagOnTemplate.createMany({
          data: data.tagIds.map((tagId) => ({ templateId: id, tagId })),
        });
      }
      // Re-fetch to get updated tags
      const templateWithTags = await db.template.findUnique({
        where: { id },
        include: {
          category: { select: { name: true } },
          tags: { include: { tag: { select: { id: true, name: true } } } },
        },
      });
      return { success: true, data: mapTemplateToListItem(templateWithTags!) };
    }

    return { success: true, data: mapTemplateToListItem(template) };
  } catch (error) {
    const message = error instanceof Error ? error.message : "更新模板失败";
    return { success: false, error: { code: "UPDATE_FAILED", message } };
  }
}

export async function deleteTemplate(
  id: string,
  options?: { confirmed?: boolean }
): Promise<ServiceResult<null>> {
  try {
    // 状态复核、统计与全部删除放进同一事务，并锁定模板行：
    // 防止检查与删除之间被并发取消归档（或再次修改状态）钻空子
    const result = await db.$transaction(async (tx) => {
      const lockedRows = await tx.$queryRaw<{ status: string }[]>`
        SELECT status FROM "Template" WHERE id = ${id} FOR UPDATE
      `;
      const template = lockedRows[0];

      if (!template) {
        return {
          success: false as const,
          error: { code: "NOT_FOUND", message: "模板不存在" },
        };
      }

      // 已发布的模板需先归档才能删除
      if (template.status === "PUBLISHED") {
        return {
          success: false as const,
          error: { code: "TEMPLATE_PUBLISHED", message: "已发布的模板需先归档才能删除" },
        };
      }

      // 删除前必须确认，并告知会一并移除多少关联数据
      if (options?.confirmed !== true) {
        const [records, drafts, batches] = await Promise.all([
          tx.record.count({ where: { templateId: id } }),
          tx.draft.count({ where: { templateId: id } }),
          tx.batchGeneration.count({ where: { templateId: id } }),
        ]);
        const parts: string[] = [];
        if (records > 0) parts.push(`${records} 条生成记录`);
        if (drafts > 0) parts.push(`${drafts} 份草稿`);
        if (batches > 0) parts.push(`${batches} 个批量任务`);
        const message =
          parts.length > 0
            ? `删除将同时移除 ${parts.join("、")}，请确认后重试`
            : "该模板没有关联的生成记录或草稿，请确认后重试";
        return {
          success: false as const,
          error: { code: "CONFIRM_REQUIRED", message },
        };
      }

      // Delete associated records in order of foreign key dependencies
      await tx.draft.deleteMany({ where: { templateId: id } });
      await tx.record.deleteMany({ where: { templateId: id } });
      await tx.batchGeneration.deleteMany({ where: { templateId: id } });
      await tx.placeholder.deleteMany({ where: { templateId: id } });
      await tx.templateVersion.deleteMany({ where: { templateId: id } });
      await tx.template.delete({ where: { id } });
      return { success: true as const, data: null };
    });

    // 文件目录清理放在事务提交之后：删除失败只留孤儿文件，不影响数据一致性
    if (result.success) {
      await deleteTemplateDir(id).catch(() => {});
    }
    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message : "删除模板失败";
    return { success: false, error: { code: "DELETE_FAILED", message } };
  }
}

export interface TemplateDeletionImpact {
  records: number;
  drafts: number;
  versions: number;
  batches: number;
  status: string;
}

/** 删除模板将一并移除的关联数据统计（生成记录、填表草稿、模板版本、批量任务） */
export async function getTemplateDeletionImpact(
  id: string
): Promise<ServiceResult<TemplateDeletionImpact>> {
  try {
    const template = await db.template.findUnique({
      where: { id },
      select: {
        status: true,
        _count: { select: { records: true, drafts: true, versions: true, batchGenerations: true } },
      },
    });

    if (!template) {
      return {
        success: false,
        error: { code: "NOT_FOUND", message: "模板不存在" },
      };
    }

    return {
      success: true,
      data: {
        records: template._count.records,
        drafts: template._count.drafts,
        versions: template._count.versions,
        batches: template._count.batchGenerations,
        status: template.status,
      },
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "获取模板删除影响失败";
    return { success: false, error: { code: "GET_FAILED", message } };
  }
}

// ── 归档 / 取消归档 ──

/** 归档：把已发布的模板下架（对填表人不可见、不能生成，历史生成记录保留） */
export async function archiveTemplate(id: string): Promise<ServiceResult<TemplateListItem>> {
  try {
    const template = await db.template.findUnique({ where: { id } });

    if (!template) {
      return {
        success: false,
        error: { code: "NOT_FOUND", message: "模板不存在" },
      };
    }

    if (template.status !== "PUBLISHED") {
      return {
        success: false,
        error: { code: "INVALID_STATUS", message: "只有已发布的模板可以归档" },
      };
    }

    const updated = await db.template.update({
      where: { id },
      data: { status: "ARCHIVED" },
      include: {
        category: { select: { name: true } },
        tags: { include: { tag: { select: { id: true, name: true } } } },
      },
    });

    return { success: true, data: mapTemplateToListItem(updated) };
  } catch (error) {
    const message = error instanceof Error ? error.message : "归档模板失败";
    return { success: false, error: { code: "UPDATE_FAILED", message } };
  }
}

/** 取消归档：已归档的模板沿用原发布版本恢复为已发布 */
export async function unarchiveTemplate(id: string): Promise<ServiceResult<TemplateListItem>> {
  try {
    const template = await db.template.findUnique({ where: { id } });

    if (!template) {
      return {
        success: false,
        error: { code: "NOT_FOUND", message: "模板不存在" },
      };
    }

    if (template.status !== "ARCHIVED") {
      return {
        success: false,
        error: { code: "INVALID_STATUS", message: "只有已归档的模板可以取消归档" },
      };
    }

    if (!template.currentVersionId) {
      return {
        success: false,
        error: { code: "INVALID_STATUS", message: "该模板没有可恢复的发布版本" },
      };
    }

    const updated = await db.template.update({
      where: { id },
      data: { status: "PUBLISHED" },
      include: {
        category: { select: { name: true } },
        tags: { include: { tag: { select: { id: true, name: true } } } },
      },
    });

    return { success: true, data: mapTemplateToListItem(updated) };
  } catch (error) {
    const message = error instanceof Error ? error.message : "取消归档模板失败";
    return { success: false, error: { code: "UPDATE_FAILED", message } };
  }
}

export async function changeStatus(
  id: string,
  status: string
): Promise<ServiceResult<TemplateListItem>> {
  try {
    // 状态机守卫：与 archiveTemplate/unarchiveTemplate 同一语义，
    // 防止通用更新接口绕过“已发布才能归档、归档才能恢复”的前置条件
    const template = await db.template.findUnique({
      where: { id },
      select: { status: true, currentVersionId: true },
    });
    if (!template) {
      return {
        success: false,
        error: { code: "NOT_FOUND", message: "模板不存在" },
      };
    }

    if (status === "ARCHIVED" && template.status !== "PUBLISHED") {
      return {
        success: false,
        error: { code: "INVALID_STATUS", message: "只有已发布的模板可以归档" },
      };
    }
    if (status === "PUBLISHED") {
      if (template.status !== "ARCHIVED") {
        return {
          success: false,
          error: { code: "INVALID_STATUS", message: "只有已归档的模板可以取消归档" },
        };
      }
      if (!template.currentVersionId) {
        return {
          success: false,
          error: { code: "INVALID_STATUS", message: "该模板没有可恢复的发布版本" },
        };
      }
    }
    if (status === "DRAFT") {
      return {
        success: false,
        error: {
          code: "INVALID_STATUS",
          message: "不能直接改回草稿状态：替换模板文件会自动回到未发布",
        },
      };
    }

    const updated = await db.template.update({
      where: { id },
      data: { status: status as "DRAFT" | "PUBLISHED" | "ARCHIVED" },
      include: {
        category: { select: { name: true } },
        tags: { include: { tag: { select: { id: true, name: true } } } },
      },
    });

    return { success: true, data: mapTemplateToListItem(updated) };
  } catch (error) {
    const message = error instanceof Error ? error.message : "更新模板状态失败";
    return { success: false, error: { code: "STATUS_CHANGE_FAILED", message } };
  }
}

export async function updateScreenshot(
  id: string,
  screenshotPath: string
): Promise<ServiceResult<TemplateListItem>> {
  try {
    const template = await db.template.update({
      where: { id },
      data: { screenshot: screenshotPath },
      include: {
        category: { select: { name: true } },
        tags: { include: { tag: { select: { id: true, name: true } } } },
      },
    });
    return { success: true, data: mapTemplateToListItem(template) };
  } catch (error) {
    const message = error instanceof Error ? error.message : "更新截图失败";
    return { success: false, error: { code: "UPDATE_SCREENSHOT_FAILED", message } };
  }
}

export async function deleteScreenshot(id: string): Promise<ServiceResult<TemplateListItem>> {
  try {
    const template = await db.template.findUnique({ where: { id } });
    if (template?.screenshot) {
      // 删除物理文件
      const filePath = join(process.cwd(), "public", template.screenshot);
      await deleteFile(filePath).catch(() => {});
    }

    const updated = await db.template.update({
      where: { id },
      data: { screenshot: null },
      include: {
        category: { select: { name: true } },
        tags: { include: { tag: { select: { id: true, name: true } } } },
      },
    });
    return { success: true, data: mapTemplateToListItem(updated) };
  } catch (error) {
    const message = error instanceof Error ? error.message : "删除截图失败";
    return { success: false, error: { code: "DELETE_SCREENSHOT_FAILED", message } };
  }
}
