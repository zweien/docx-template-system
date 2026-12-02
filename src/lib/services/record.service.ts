import { db } from "@/lib/db";
import { RecordStatus } from "@/generated/prisma/enums";
import { PYTHON_SERVICE_URL } from "@/lib/constants";
import { UPLOAD_DIR } from "@/lib/constants/upload";
import { writeFile, mkdir } from "fs/promises";
import { join } from "path";
import { existsSync } from "fs";
import type { ServiceResult } from "@/types/data-table";
import type { PlaceholderItem } from "@/types/placeholder";
import { logAudit } from "@/lib/services/audit-log.service";
import {
  validateFormData,
  summarizeFieldErrors,
} from "@/lib/services/form-validation.service";

// ── Return type: 共享的 ServiceResult，错误可带字段级 details ──

/** 生成来源，写入审计日志 */
export interface GenerateAuditMeta {
  via: "web" | "api" | "assistant";
  /** 经 API Token 调用时的令牌名称 */
  tokenName?: string;
  ipAddress?: string;
  userAgent?: string;
}

interface RecordItem {
  id: string;
  templateId: string;
  userId: string;
  formData: unknown;
  status: string;
  fileName: string | null;
  filePath: string | null;
  errorMessage: string | null;
  createdAt: Date;
  updatedAt: Date;
}

// ── Public API ──

export async function listRecords(
  userId: string,
  filters: { page: number; pageSize: number; status?: string; templateId?: string }
): Promise<
  ServiceResult<{
    items: {
      id: string;
      templateId: string;
      formData: unknown;
      status: string;
      fileName: string | null;
      filePath: string | null;
      errorMessage: string | null;
      createdAt: Date;
      updatedAt: Date;
      template: { name: string };
    }[];
    total: number;
    page: number;
    pageSize: number;
  }>
> {
  try {
    const where: Record<string, unknown> = { userId };
    if (filters.status) {
      where.status = filters.status;
    }
    if (filters.templateId) {
      where.templateId = filters.templateId;
    }

    const [items, total] = await Promise.all([
      db.record.findMany({
        where,
        skip: (filters.page - 1) * filters.pageSize,
        take: filters.pageSize,
        orderBy: { createdAt: "desc" },
        include: { template: { select: { name: true } } },
      }),
      db.record.count({ where }),
    ]);

    return {
      success: true,
      data: { items, total, page: filters.page, pageSize: filters.pageSize },
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "获取记录列表失败";
    return { success: false, error: { code: "LIST_FAILED", message } };
  }
}

export async function getRecord(
  id: string
): Promise<
  ServiceResult<{
    id: string;
    templateId: string;
    userId: string;
    formData: unknown;
    status: string;
    fileName: string | null;
    filePath: string | null;
    errorMessage: string | null;
    createdAt: Date;
    updatedAt: Date;
    template: { name: string };
  } | null>
> {
  try {
    const record = await db.record.findUnique({
      where: { id },
      include: { template: { select: { name: true } } },
    });

    if (!record) {
      return {
        success: false,
        error: { code: "NOT_FOUND", message: "记录不存在" },
      };
    }

    return { success: true, data: record };
  } catch (error) {
    const message = error instanceof Error ? error.message : "获取记录失败";
    return { success: false, error: { code: "GET_FAILED", message } };
  }
}

/**
 * 创建生成记录。创建前先校验表单数据，不通过时不留记录。
 * 校验以模板现有的占位符配置为准，与填表页面同源。
 */
export async function createRecord(
  userId: string,
  templateId: string,
  formData: unknown
): Promise<ServiceResult<RecordItem>> {
  try {
    const template = await db.template.findUnique({
      where: { id: templateId },
      select: { status: true, deliveryMode: true, placeholders: true },
    });

    if (!template) {
      return {
        success: false,
        error: { code: "NOT_FOUND", message: "模板不存在" },
      };
    }
    if (template.deliveryMode !== "FILL") {
      return {
        success: false,
        error: { code: "NOT_FILL_TYPE", message: "文件下载型模板无需填写，请直接获取文件" },
      };
    }
    if (template.status !== "PUBLISHED") {
      return {
        success: false,
        error: { code: "TEMPLATE_NOT_PUBLISHED", message: "模板未发布，无法生成文档" },
      };
    }

    const validation = validateFormData(
      template.placeholders as unknown as PlaceholderItem[],
      formData
    );
    if (!validation.valid) {
      return {
        success: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "表单数据未通过校验",
          details: validation.errors,
        },
      };
    }

    const record = await db.record.create({
      data: {
        templateId,
        userId,
        formData: validation.data,
        status: RecordStatus.PENDING,
      },
    });

    return { success: true, data: record };
  } catch (error) {
    const message = error instanceof Error ? error.message : "创建记录失败";
    return { success: false, error: { code: "CREATE_FAILED", message } };
  }
}

interface GenerationRecord {
  id: string;
  templateId: string;
  userId: string;
  formData: unknown;
  user: { name: string | null; email: string | null } | null;
  template: {
    name: string;
    placeholders: unknown[];
    currentVersion: { filePath: string } | null;
  };
}

type GenerationOutcome = ServiceResult<{
  id: string;
  status: string;
  fileName: string | null;
  filePath: string | null;
  errorMessage: string | null;
}>;

/**
 * 渲染一条生成记录。所有入口（界面、开放接口、站内智能助手）都走这里，
 * 传入 audit 时写一条生成审计，记录成功或失败。
 */
export async function generateDocument(
  recordId: string,
  options?: { customSuffix?: string; audit?: GenerateAuditMeta }
): Promise<GenerationOutcome> {
  let record: GenerationRecord | null;
  try {
    record = await db.record.findUnique({
      where: { id: recordId },
      include: {
        user: { select: { name: true, email: true } },
        template: {
          select: {
            name: true,
            placeholders: true,
            currentVersion: { select: { filePath: true } },
          },
        },
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "文档生成失败";
    return { success: false, error: { code: "GENERATE_FAILED", message } };
  }

  if (!record) {
    return {
      success: false,
      error: { code: "NOT_FOUND", message: "记录不存在" },
    };
  }

  const outcome = await renderRecord(record, options?.customSuffix);

  if (options?.audit) {
    await logAudit({
      userId: record.userId,
      userName: record.user?.name,
      userEmail: record.user?.email,
      action: "DOCUMENT_GENERATE",
      targetType: "Record",
      targetId: record.id,
      targetName: record.template.name,
      detail: {
        templateId: record.templateId,
        via: options.audit.via,
        tokenName: options.audit.tokenName,
        result: outcome.success ? "COMPLETED" : "FAILED",
        ...(!outcome.success
          ? { errorCode: outcome.error.code, error: outcome.error.message }
          : {}),
      },
      ipAddress: options.audit.ipAddress,
      userAgent: options.audit.userAgent,
    });
  }

  return outcome;
}

async function renderRecord(
  record: GenerationRecord,
  customSuffix?: string
): Promise<GenerationOutcome> {
  try {
    // a. 模板必须已发布
    const templatePath = record.template.currentVersion?.filePath;
    if (!templatePath) {
      return {
        success: false,
        error: { code: "NO_VERSION", message: "模板尚未发布，无法生成文档" },
      };
    }

    // b. 生成前再校验一次：记录可能建于配置变更之前
    const validation = validateFormData(
      record.template.placeholders as unknown as PlaceholderItem[],
      record.formData
    );
    if (!validation.valid) {
      await db.record.update({
        where: { id: record.id },
        data: {
          status: RecordStatus.FAILED,
          errorMessage: `表单数据未通过校验：${summarizeFieldErrors(validation.errors)}`,
        },
      });
      return {
        success: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "表单数据未通过校验",
          details: validation.errors,
        },
      };
    }

    // c. Update record status to PENDING
    await db.record.update({
      where: { id: record.id },
      data: { status: RecordStatus.PENDING },
    });

    // d. Generate output filename
    const now = new Date();
    const yyyy = now.getFullYear().toString().padStart(4, "0");
    const MM = (now.getMonth() + 1).toString().padStart(2, "0");
    const dd = now.getDate().toString().padStart(2, "0");
    const HH = now.getHours().toString().padStart(2, "0");
    const mm = now.getMinutes().toString().padStart(2, "0");
    const ss = now.getSeconds().toString().padStart(2, "0");

    // 可选自定义后缀（清理非法文件名字符）
    const rawSuffix = customSuffix?.trim();
    const safeSuffix = rawSuffix
      ? rawSuffix.replace(/[<>:"/\\|?*]/g, "_").slice(0, 80)
      : "";
    const suffixPart = safeSuffix ? `_${safeSuffix}` : "";
    const newFileName = `${record.template.name}_${yyyy}${MM}${dd}_${HH}${mm}${ss}${suffixPart}.docx`;

    // e. Call Python service（用规范化后的数据：每个占位符都有取值，缺失的可选项为空值）
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 30_000);

    try {
      const response = await fetch(`${PYTHON_SERVICE_URL}/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          template_path: templatePath,
          output_filename: newFileName,
          form_data: validation.data,
        }),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        const errorData = await response.json().catch(() => null);
        const message = (errorData as { detail?: string })?.detail || `Python 服务返回错误: ${response.status}`;
        await db.record.update({
          where: { id: record.id },
          data: { status: RecordStatus.FAILED, errorMessage: message },
        });
        return { success: false, error: { code: "GENERATE_FAILED", message } };
      }

      // f. Save generated file from response
      const arrayBuffer = await response.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);

      const targetDir = join(process.cwd(), UPLOAD_DIR, "documents");
      if (!existsSync(targetDir)) await mkdir(targetDir, { recursive: true });
      const filePath = join(targetDir, newFileName);
      await writeFile(filePath, buffer);

      // g. Update record as COMPLETED
      const updated = await db.record.update({
        where: { id: record.id },
        data: {
          status: RecordStatus.COMPLETED,
          fileName: newFileName,
          filePath,
          errorMessage: null,
        },
      });

      return {
        success: true,
        data: {
          id: updated.id,
          status: updated.status,
          fileName: updated.fileName,
          filePath: updated.filePath,
          errorMessage: updated.errorMessage,
        },
      };
    } catch (fetchError) {
      clearTimeout(timeoutId);
      if (fetchError instanceof DOMException && fetchError.name === "AbortError") {
        const message = "文档生成超时（30秒）";
        await db.record.update({
          where: { id: record.id },
          data: { status: RecordStatus.FAILED, errorMessage: message },
        });
        return { success: false, error: { code: "GENERATE_TIMEOUT", message } };
      }
      throw fetchError;
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "文档生成失败";
    try {
      await db.record.update({
        where: { id: record.id },
        data: { status: RecordStatus.FAILED, errorMessage: message },
      });
    } catch {
      // Ignore update errors in the catch block
    }
    return { success: false, error: { code: "GENERATE_FAILED", message } };
  }
}

export async function copyRecordToDraft(
  userId: string,
  recordId: string
): Promise<
  ServiceResult<{
    id: string;
    templateId: string;
    userId: string;
    formData: unknown;
    createdAt: Date;
    updatedAt: Date;
  }>
> {
  try {
    // Get the record
    const record = await db.record.findUnique({ where: { id: recordId } });

    if (!record) {
      return {
        success: false,
        error: { code: "NOT_FOUND", message: "记录不存在" },
      };
    }

    // Create a new draft with the record's templateId and formData
    const draft = await db.draft.create({
      data: {
        userId,
        templateId: record.templateId,
        formData: record.formData as Record<string, string | string[] | Record<string, string>[]>,
      },
    });

    return { success: true, data: draft };
  } catch (error) {
    const message = error instanceof Error ? error.message : "复制记录到草稿失败";
    return { success: false, error: { code: "COPY_FAILED", message } };
  }
}
