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
    if (filters.search) {
      where.name = { contains: filters.search, mode: "insensitive" };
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

export async function deleteTemplate(id: string): Promise<ServiceResult<null>> {
  try {
    const template = await db.template.findUnique({ where: { id } });

    if (!template) {
      return {
        success: false,
        error: { code: "NOT_FOUND", message: "模板不存在" },
      };
    }

    // Delete associated records in order of foreign key dependencies
    await db.draft.deleteMany({ where: { templateId: id } });
    await db.record.deleteMany({ where: { templateId: id } });
    await db.placeholder.deleteMany({ where: { templateId: id } });
    await db.templateVersion.deleteMany({ where: { templateId: id } });
    await db.template.delete({ where: { id } });
    await deleteTemplateDir(id);

    return { success: true, data: null };
  } catch (error) {
    const message = error instanceof Error ? error.message : "删除模板失败";
    return { success: false, error: { code: "DELETE_FAILED", message } };
  }
}

export async function changeStatus(
  id: string,
  status: string
): Promise<ServiceResult<TemplateListItem>> {
  try {
    const template = await db.template.update({
      where: { id },
      data: { status: status as "DRAFT" | "PUBLISHED" | "ARCHIVED" },
    });

    return { success: true, data: mapTemplateToListItem(template) };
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
