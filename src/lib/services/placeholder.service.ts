import { db } from "@/lib/db";
import { parseStructuredPlaceholders } from "@/lib/docx-parser";
import { Prisma } from "@/generated/prisma/client";
import type {
  ChoicePlaceholderConfig,
  PlaceholderItem,
  PlaceholderWithSource,
  TableGridColumn,
} from "@/types/placeholder";
import * as XLSX from "xlsx";

// ── Unified return type ──

type ServiceResult<T> =
  | { success: true; data: T }
  | { success: false; error: { code: string; message: string } };

// ── Helper ──

function toJsonValue(value: unknown): Prisma.InputJsonValue | undefined {
  if (value === undefined) {
    return undefined;
  }

  return value as Prisma.InputJsonValue;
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
  columns: unknown;
  choiceConfig?: unknown;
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
    columns: row.columns as TableGridColumn[] | undefined,
    choiceConfig: row.choiceConfig as ChoicePlaceholderConfig | null | undefined,
    description: row.description,
  };
}

// ── 重新解析按键名合并 ──

/** 解析结果中的一个占位符条目（不含 templateId） */
export interface ParsedPlaceholderEntry {
  key: string;
  label: string;
  inputType: "TEXT" | "TABLE" | "CHOICE_SINGLE" | "CHOICE_MULTI";
  required: boolean;
  sortOrder: number;
  columns?: { key: string; label: string }[];
  choiceConfig?: ChoicePlaceholderConfig;
}

/** 合并输入用的已有占位符行 */
export interface ExistingPlaceholderRow {
  id: string;
  key: string;
  inputType: string;
  sortOrder: number;
  columns?: unknown;
  choiceConfig?: unknown;
}

export interface PlaceholderMergePlan {
  /** 已不存在于解析结果的占位符 ID，需删除 */
  deleteIds: string[];
  /** 键名已存在的占位符：仅更新结构字段（配置保留） */
  updates: Array<{
    id: string;
    data: {
      inputType: string;
      columns: { key: string; label: string }[] | null;
      choiceConfig: ChoicePlaceholderConfig | null;
    };
  }>;
  /** 新键名：按解析默认值创建，sortOrder 接在现有最大值之后 */
  creates: ParsedPlaceholderEntry[];
}

/**
 * 纯函数：计算重新解析后占位符的合并计划（按键名）。
 * - 已有键：保留人工配置（标签、必填、默认值、排序、备注、数据源），
 *   结构字段跟随新解析结果（inputType、明细表列、选项配置）。
 * - 消失的键删除，新增的键创建。
 */
export function planPlaceholderMerge(
  parsed: ParsedPlaceholderEntry[],
  existing: ExistingPlaceholderRow[]
): PlaceholderMergePlan {
  const existingByKey = new Map(existing.map((row) => [row.key, row]));
  const parsedKeys = new Set(parsed.map((entry) => entry.key));

  const deleteIds = existing
    .filter((row) => !parsedKeys.has(row.key))
    .map((row) => row.id);

  // 新键的 sortOrder 接在现有最大值之后，保持解析顺序
  let nextSortOrder = existing.reduce((max, row) => Math.max(max, row.sortOrder), -1) + 1;

  const updates: PlaceholderMergePlan["updates"] = [];
  const creates: ParsedPlaceholderEntry[] = [];

  for (const entry of parsed) {
    const current = existingByKey.get(entry.key);
    if (!current) {
      creates.push({ ...entry, sortOrder: nextSortOrder++ });
      continue;
    }

    // 文本类内部互不覆盖：解析器对普通 {{ key }} 恒给 TEXT，
    // 人工改成的 TEXTAREA（多行）不该被一次重新解析悄悄改回去
    const textLike = new Set(["TEXT", "TEXTAREA"]);
    const inputType =
      textLike.has(current.inputType) && textLike.has(entry.inputType)
        ? current.inputType
        : entry.inputType;

    const data: PlaceholderMergePlan["updates"][number]["data"] = {
      inputType,
      columns: null,
      choiceConfig: null,
    };
    if (inputType === "TABLE") {
      // 列定义跟随新文档：仍存在的列保留原标签，新列以键名为标签，消失的列删除
      const previousColumns = Array.isArray(current.columns)
        ? (current.columns as { key: string; label: string }[])
        : [];
      const labelByColumnKey = new Map(
        previousColumns.map((col) => [col.key, col.label])
      );
      data.columns = (entry.columns ?? []).map((col) => ({
        key: col.key,
        label: labelByColumnKey.get(col.key) ?? col.label,
      }));
    } else if (
      inputType === "CHOICE_SINGLE" ||
      inputType === "CHOICE_MULTI"
    ) {
      // 选项配置整体替换为最新解析结果
      data.choiceConfig = entry.choiceConfig ?? null;
    }
    updates.push({ id: current.id, data });
  }

  return { deleteIds, updates, creates };
}

// ── Public API ──

export interface ExcelPlaceholderRow {
  key: string;
  label: string;
  inputType?: string;
  required?: string;
  defaultValue?: string | null;
}

export function importPlaceholdersFromExcel(
  buffer: ArrayBuffer
): { success: true; data: ExcelPlaceholderRow[] } | { success: false; error: { code: string; message: string } } {
  try {
    const workbook = XLSX.read(buffer, { type: "array" });
    const sheetName = workbook.SheetNames[0];
    if (!sheetName) {
      return { success: false, error: { code: "PARSE_FAILED", message: "Excel 文件中没有工作表" } };
    }

    const sheet = workbook.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });

    if (rows.length === 0) {
      return { success: false, error: { code: "PARSE_FAILED", message: "Excel 文件中没有数据行" } };
    }

    const validInputTypes = new Set(["TEXT", "TEXTAREA", "TABLE", "CHOICE_SINGLE", "CHOICE_MULTI"]);
    const errors: string[] = [];

    const result: ExcelPlaceholderRow[] = rows.map((row, index) => {
      const key = String(row["key"] ?? "").trim();
      const label = String(row["label"] ?? "").trim();

      if (!key) errors.push(`第 ${index + 2} 行: key 不能为空`);
      if (!label) errors.push(`第 ${index + 2} 行: label 不能为空`);

      let inputType = String(row["inputType"] ?? "TEXT").trim().toUpperCase();
      if (!validInputTypes.has(inputType)) inputType = "TEXT";

      const required = String(row["required"] ?? "").trim();
      const defaultValue = String(row["defaultValue"] ?? "").trim() || null;

      return { key, label, inputType, required, defaultValue };
    });

    if (errors.length > 0) {
      return { success: false, error: { code: "VALIDATION_ERROR", message: errors.join("; ") } };
    }

    return { success: true, data: result };
  } catch (error) {
    const message = error instanceof Error ? error.message : "解析 Excel 文件失败";
    return { success: false, error: { code: "PARSE_FAILED", message } };
  }
}

export async function parsePlaceholders(
  templateId: string
): Promise<ServiceResult<PlaceholderItem[]>> {
  try {
    const template = await db.template.findUnique({
      where: { id: templateId },
    });

    if (!template) {
      return {
        success: false,
        error: { code: "NOT_FOUND", message: "模板不存在" },
      };
    }

    const result = await parseStructuredPlaceholders(template.filePath);

    // Build placeholder entries: simple placeholders + table blocks
    const placeholderData: Array<{
      key: string;
      label: string;
      inputType: "TEXT" | "TABLE" | "CHOICE_SINGLE" | "CHOICE_MULTI";
      required: boolean;
      sortOrder: number;
      templateId: string;
      columns?: { key: string; label: string }[];
      choiceConfig?: ChoicePlaceholderConfig;
    }> = [];

    let sortOrder = 0;

    for (const key of result.simplePlaceholders) {
      placeholderData.push({
        key,
        label: key, // default label = key; user will configure later
        inputType: "TEXT",
        required: false,
        sortOrder,
        templateId,
      });
      sortOrder++;
    }

    for (const block of result.tableBlocks) {
      placeholderData.push({
        key: block.name,
        label: block.name,
        inputType: "TABLE",
        required: false,
        sortOrder,
        templateId,
        columns: block.columns.map((col) => ({ key: col, label: col })),
      });
      sortOrder++;
    }

    for (const block of result.choiceBlocks ?? []) {
      placeholderData.push({
        key: block.key,
        label: block.key,
        inputType: block.mode === "single" ? "CHOICE_SINGLE" : "CHOICE_MULTI",
        required: false,
        sortOrder,
        templateId,
        choiceConfig: {
          mode: block.mode,
          options: block.options.map((option) => ({
            value: option.value,
            label: option.label,
          })),
          marker: {
            template: "□",
            checked: "☑",
            unchecked: "☐",
          },
        },
      });
      sortOrder++;
    }

    // 按键名合并：保留已有占位符的人工配置，只同步结构字段；消失的键删除，新键创建
    const existingPlaceholders = await db.placeholder.findMany({
      where: { templateId },
    });

    const plan = planPlaceholderMerge(placeholderData, existingPlaceholders);

    // 删除、更新、新建放进同一事务：合并中途失败不留下改了一半的占位符
    await db.$transaction(async (tx) => {
      if (plan.deleteIds.length > 0) {
        await tx.placeholder.deleteMany({
          where: { id: { in: plan.deleteIds } },
        });
      }

      for (const update of plan.updates) {
        await tx.placeholder.update({
          where: { id: update.id },
          data: {
            inputType: update.data
              .inputType as "TEXT" | "TABLE" | "CHOICE_SINGLE" | "CHOICE_MULTI",
            columns: toJsonValue(update.data.columns),
            choiceConfig: toJsonValue(update.data.choiceConfig),
          },
        });
      }

      if (plan.creates.length > 0) {
        await tx.placeholder.createMany({
          data: plan.creates.map((item) => ({
            key: item.key,
            label: item.label,
            inputType: item.inputType,
            required: item.required,
            sortOrder: item.sortOrder,
            templateId,
            columns: toJsonValue(item.columns),
            choiceConfig: toJsonValue(item.choiceConfig),
          })),
        });
      }
    });

    // Retrieve the created placeholders to return full objects
    const placeholders = await db.placeholder.findMany({
      where: { templateId },
      orderBy: { sortOrder: "asc" },
    });

    return { success: true, data: placeholders.map(mapPlaceholderItem) };
  } catch (error) {
    const message = error instanceof Error ? error.message : "解析占位符失败";
    return { success: false, error: { code: "PARSE_FAILED", message } };
  }
}

export interface UpdatePlaceholderInput {
  key: string;
  label: string;
  inputType: string;
  required: boolean;
  defaultValue: string | null;
  sortOrder: number;
  enablePicker?: boolean;
  sourceTableId?: string | null;
  sourceField?: string | null;
  columns?: { key: string; label: string }[] | null;
  choiceConfig?: ChoicePlaceholderConfig | null;
  description?: string | null;
}

export async function updatePlaceholders(
  templateId: string,
  items: UpdatePlaceholderInput[]
): Promise<ServiceResult<PlaceholderItem[]>> {
  try {
    // Validate all labels are non-empty
    const errors: string[] = [];
    for (const item of items) {
      if (!item.label.trim()) {
        errors.push(`占位符 "${item.key}" 的标签不能为空`);
      }
    }

    if (errors.length > 0) {
      return {
        success: false,
        error: { code: "VALIDATION_ERROR", message: errors.join("; ") },
      };
    }

    const existingPlaceholders = await db.placeholder.findMany({
      where: { templateId },
    });
    const existingTableColumns = new Map(
      existingPlaceholders
        .filter((item) => item.inputType === "TABLE")
        .map((item) => [item.key, item.columns as { key: string; label: string }[] | undefined])
    );
    const existingChoiceConfigs = new Map(
      existingPlaceholders
        .filter((item) => item.inputType === "CHOICE_SINGLE" || item.inputType === "CHOICE_MULTI")
        .map((item) => [
          item.key,
          (item.choiceConfig as ChoicePlaceholderConfig | null | undefined) ?? undefined,
        ])
    );

    // Delete all existing placeholders
    await db.placeholder.deleteMany({ where: { templateId } });

    // Create new placeholders from the items array
    await db.placeholder.createMany({
      data: items.map((item) => ({
        key: item.key,
        label: item.label.trim(),
        inputType: item.inputType as "TEXT" | "TEXTAREA" | "TABLE" | "CHOICE_SINGLE" | "CHOICE_MULTI",
        required: item.required,
        defaultValue: item.defaultValue,
        sortOrder: item.sortOrder,
        templateId,
        enablePicker: item.enablePicker ?? false,
        sourceTableId: item.sourceTableId ?? null,
        sourceField: item.sourceField ?? null,
        columns:
          item.inputType === "TABLE"
            ? toJsonValue(item.columns ?? existingTableColumns.get(item.key) ?? undefined)
            : undefined,
        choiceConfig:
          item.inputType === "CHOICE_SINGLE" || item.inputType === "CHOICE_MULTI"
            ? toJsonValue(item.choiceConfig ?? existingChoiceConfigs.get(item.key) ?? undefined)
            : undefined,
        description: item.description ?? null,
      })),
    });

    // Retrieve the created placeholders
    const placeholders = await db.placeholder.findMany({
      where: { templateId },
      orderBy: { sortOrder: "asc" },
    });

    return { success: true, data: placeholders.map(mapPlaceholderItem) };
  } catch (error) {
    const message = error instanceof Error ? error.message : "更新占位符失败";
    return { success: false, error: { code: "UPDATE_FAILED", message } };
  }
}

export async function validatePlaceholders(
  templateId: string
): Promise<ServiceResult<{ valid: boolean; errors: string[] }>> {
  try {
    const placeholders = await db.placeholder.findMany({
      where: { templateId },
      orderBy: { sortOrder: "asc" },
    });

    const errors: string[] = [];

    for (const p of placeholders) {
      if (!p.label.trim()) {
        errors.push(`占位符 "${p.key}" 的标签不能为空`);
      }
    }

    return {
      success: true,
      data: { valid: errors.length === 0, errors },
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "验证占位符失败";
    return { success: false, error: { code: "VALIDATE_FAILED", message } };
  }
}

export async function updatePlaceholder(
  id: string,
  data: {
    label?: string;
    inputType?: string;
    required?: boolean;
    defaultValue?: string | null;
    sortOrder?: number;
    sourceTableId?: string | null;
    sourceField?: string | null;
    enablePicker?: boolean;
    description?: string | null;
  }
): Promise<ServiceResult<PlaceholderWithSource>> {
  try {
    const updateData: Record<string, unknown> = {};
    if (data.label !== undefined) updateData.label = data.label;
    if (data.inputType !== undefined) updateData.inputType = data.inputType;
    if (data.required !== undefined) updateData.required = data.required;
    if (data.defaultValue !== undefined) updateData.defaultValue = data.defaultValue;
    if (data.sortOrder !== undefined) updateData.sortOrder = data.sortOrder;
    if (data.sourceTableId !== undefined) updateData.sourceTableId = data.sourceTableId;
    if (data.sourceField !== undefined) updateData.sourceField = data.sourceField;
    if (data.enablePicker !== undefined) updateData.enablePicker = data.enablePicker;
    if (data.description !== undefined) updateData.description = data.description;

    const placeholder = await db.placeholder.update({
      where: { id },
      data: updateData,
    });
    return { success: true, data: placeholder as PlaceholderWithSource };
  } catch (error) {
    const message = error instanceof Error ? error.message : "更新占位符失败";
    return { success: false, error: { code: "UPDATE_FAILED", message } };
  }
}

export async function updatePlaceholderSource(
  id: string,
  data: { sourceTableId?: string | null; sourceField?: string | null; enablePicker?: boolean }
): Promise<ServiceResult<PlaceholderWithSource>> {
  try {
    const placeholder = await db.placeholder.update({
      where: { id },
      data: {
        sourceTableId: data.sourceTableId,
        sourceField: data.sourceField,
        enablePicker: data.enablePicker,
      },
    });
    return { success: true, data: placeholder as PlaceholderWithSource };
  } catch (error) {
    const message = error instanceof Error ? error.message : "更新占位符数据源失败";
    return { success: false, error: { code: "UPDATE_FAILED", message } };
  }
}

export async function getPlaceholderById(id: string): Promise<PlaceholderWithSource | null> {
  return db.placeholder.findUnique({
    where: { id },
  }) as Promise<PlaceholderWithSource | null>;
}
