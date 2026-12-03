import type { PlaceholderItem } from "@/types/placeholder";

/**
 * 表单数据校验：生成前检查填写内容是否满足模板约束。
 * 界面填表、开放接口、站内智能助手共用这一处实现。
 */

export type NormalizedFormData = Record<
  string,
  string | string[] | Record<string, string>[]
>;

export type FieldErrorCode =
  | "REQUIRED"
  | "UNKNOWN_KEY"
  | "INVALID_TYPE"
  | "INVALID_OPTION"
  | "INVALID_ROW"
  | "UNKNOWN_COLUMN";

export interface FieldError {
  /** 出错的占位符键名；整体性错误（如表单数据不是对象）为空串 */
  key: string;
  code: FieldErrorCode;
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: FieldError[];
  /** 规范化后的表单数据：每个占位符都有取值，缺失的可选项为空值 */
  data: NormalizedFormData;
}

type PlaceholderLike = Pick<
  PlaceholderItem,
  "key" | "label" | "inputType" | "required"
> & Partial<Pick<PlaceholderItem, "columns" | "choiceConfig">>;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** 显示名：标签与键名不同时带上键名，方便调用方定位 */
function displayName(ph: PlaceholderLike): string {
  return ph.label && ph.label !== ph.key ? `${ph.label}（${ph.key}）` : ph.key;
}

/** 选项的全部合法取值（value 与 label 都算）；没有选项配置时返回 null 表示无法校验 */
function optionValues(ph: PlaceholderLike): Set<string> | null {
  const options = ph.choiceConfig?.options;
  if (!Array.isArray(options) || options.length === 0) return null;
  const values = new Set<string>();
  for (const option of options) {
    if (option?.value != null) values.add(String(option.value));
    if (option?.label != null) values.add(String(option.label));
  }
  return values;
}

function optionLabels(ph: PlaceholderLike): string[] {
  return (ph.choiceConfig?.options ?? []).map((o) => o.label);
}

/** 单元格/文本取值：只接受字符串和有限数字；其它类型返回 null 表示非法 */
function toText(value: unknown): string | null {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

function isEmptyScalar(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    (typeof value === "string" && value.trim() === "")
  );
}

export function validateFormData(
  placeholders: PlaceholderLike[],
  formData: unknown
): ValidationResult {
  const errors: FieldError[] = [];
  const data: NormalizedFormData = {};

  if (!isPlainObject(formData)) {
    return {
      valid: false,
      errors: [
        { key: "", code: "INVALID_TYPE", message: "表单数据必须是对象" },
      ],
      data,
    };
  }

  const byKey = new Map(placeholders.map((ph) => [ph.key, ph]));

  // 模板里没有的键：直接拒绝，避免调用方以为填上了实际被忽略
  for (const key of Object.keys(formData)) {
    if (!byKey.has(key)) {
      errors.push({
        key,
        code: "UNKNOWN_KEY",
        message: `表单数据含模板中不存在的字段「${key}」`,
      });
    }
  }

  for (const ph of placeholders) {
    const raw = formData[ph.key];
    const name = displayName(ph);

    if (ph.inputType === "CHOICE_SINGLE" || ph.inputType === "CHOICE_MULTI") {
      const allowed = optionValues(ph);
      const isMulti = ph.inputType === "CHOICE_MULTI";

      if (isMulti && !isEmptyScalar(raw) && !Array.isArray(raw)) {
        errors.push({
          key: ph.key,
          code: "INVALID_TYPE",
          message: `${name}应提交为数组（多选取值列表）`,
        });
        data[ph.key] = [];
        continue;
      }
      if (!isMulti && Array.isArray(raw)) {
        errors.push({
          key: ph.key,
          code: "INVALID_TYPE",
          message: `${name}应提交为单个取值（单选）`,
        });
        data[ph.key] = "";
        continue;
      }

      let selected: string[];
      if (isMulti) {
        const items = (raw as unknown[] | undefined) ?? [];
        selected = [];
        for (const item of items) {
          // 空串视为未选择
          if (isEmptyScalar(item)) continue;
          const text = toText(item);
          if (text === null) {
            errors.push({
              key: ph.key,
              code: "INVALID_TYPE",
              message: `${name}的取值应为文本`,
            });
            continue;
          }
          selected.push(text);
        }
      } else {
        selected = [];
        if (!isEmptyScalar(raw)) {
          const text = toText(raw);
          if (text === null) {
            errors.push({
              key: ph.key,
              code: "INVALID_TYPE",
              message: `${name}应提交为单个取值（单选）`,
            });
          } else {
            selected.push(text);
          }
        }
      }

      // 取值就是选项的显示文字，没有另外的编码
      for (const value of selected) {
        if (allowed && !allowed.has(value)) {
          errors.push({
            key: ph.key,
            code: "INVALID_OPTION",
            message: `${name}的取值「${value}」不在可选范围内，可选：${optionLabels(ph).join("、")}`,
          });
        }
      }
      if (ph.required && selected.length === 0) {
        errors.push({
          key: ph.key,
          code: "REQUIRED",
          message: `请选择${name}`,
        });
      }

      data[ph.key] = isMulti ? selected : (selected[0] ?? "");
      continue;
    }

    if (ph.inputType === "TABLE") {
      // 空串/空白串按“没有填写”处理，与文本字段一致（否则会当成非数组报 500）
      const normalizedRaw = isEmptyScalar(raw) ? [] : raw;
      if (!Array.isArray(normalizedRaw)) {
        errors.push({
          key: ph.key,
          code: "INVALID_TYPE",
          message: `${name}应提交为明细表（行数组）`,
        });
        data[ph.key] = [];
        continue;
      }

      const rows = normalizedRaw;
      const columns = Array.isArray(ph.columns) ? ph.columns : null;
      const columnKeys = columns ? new Set(columns.map((c) => c.key)) : null;
      const normalizedRows: Record<string, string>[] = [];

      rows.forEach((row, index) => {
        const position = `${name}第 ${index + 1} 行`;
        if (!isPlainObject(row)) {
          errors.push({
            key: ph.key,
            code: "INVALID_ROW",
            message: `${position}不是对象`,
          });
          return;
        }

        const normalized: Record<string, string> = {};
        for (const column of columns ?? []) {
          const cell = toText(row[column.key]);
          if (cell === null) {
            errors.push({
              key: ph.key,
              code: "INVALID_TYPE",
              message: `${position}的「${column.label}」应为文本`,
            });
          } else {
            normalized[column.key] = cell;
          }
        }
        if (!columns) {
          for (const [k, v] of Object.entries(row)) {
            const cell = toText(v);
            if (cell !== null) normalized[k] = cell;
          }
        }

        for (const k of Object.keys(row)) {
          if (columnKeys && !columnKeys.has(k)) {
            errors.push({
              key: ph.key,
              code: "UNKNOWN_COLUMN",
              message: `${position}含明细表中不存在的列「${k}」`,
            });
          }
        }
        normalizedRows.push(normalized);
      });

      if (ph.required && rows.length === 0) {
        errors.push({
          key: ph.key,
          code: "REQUIRED",
          message: `${name}至少需要填写一行`,
        });
      }

      data[ph.key] = normalizedRows;
      continue;
    }

    // TEXT / TEXTAREA 及未知类型一律按文本处理
    if (isEmptyScalar(raw)) {
      if (ph.required) {
        errors.push({ key: ph.key, code: "REQUIRED", message: `${name}不能为空` });
      }
      data[ph.key] = "";
      continue;
    }
    const text = toText(raw);
    if (text === null) {
      errors.push({
        key: ph.key,
        code: "INVALID_TYPE",
        message: `${name}应为文本`,
      });
      data[ph.key] = "";
    } else {
      data[ph.key] = text;
    }
  }

  return { valid: errors.length === 0, errors, data };
}

/** 把字段级错误合并成一句话，用于记录的失败原因 */
export function summarizeFieldErrors(errors: FieldError[]): string {
  return errors.map((e) => e.message).join("；");
}
