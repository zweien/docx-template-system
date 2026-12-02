import type { ServiceErrorDetail, ServiceResult } from "@/types/data-table";
import type { PlaceholderItem } from "@/types/placeholder";
import { db } from "@/lib/db";
import {
  createRecord,
  generateDocument,
  type GenerateAuditMeta,
} from "@/lib/services/record.service";

export type { GenerateAuditMeta };

/**
 * 开放接口用：加载可填写（校验 / 生成）的模板，即填表生成型。
 * 草稿与归档模板不对普通令牌开放，按不存在处理。
 */
export async function loadFillTemplate(
  templateId: string,
  isAdmin: boolean
): Promise<
  ServiceResult<{ id: string; status: string; placeholders: PlaceholderItem[] }>
> {
  const template = await db.template.findUnique({
    where: { id: templateId },
    select: { id: true, status: true, deliveryMode: true, placeholders: { orderBy: { sortOrder: "asc" } } },
  });
  if (!template || (template.status !== "PUBLISHED" && !isAdmin)) {
    return { success: false, error: { code: "NOT_FOUND", message: "模板不存在或未发布" } };
  }
  if (template.deliveryMode !== "FILL") {
    return {
      success: false,
      error: { code: "NOT_FILL_TYPE", message: "文件下载型模板无需填写，请直接获取文件" },
    };
  }
  return {
    success: true,
    data: {
      id: template.id,
      status: template.status,
      placeholders: template.placeholders as unknown as PlaceholderItem[],
    },
  };
}

export interface GenerateFromTemplateInput {
  userId: string;
  templateId: string;
  formData: unknown;
  customSuffix?: string;
  audit?: GenerateAuditMeta;
}

export type GenerateFromTemplateOutcome =
  | {
      success: true;
      data: {
        recordId: string;
        status: string;
        fileName: string;
        filePath: string;
      };
    }
  | {
      success: false;
      /** 渲染失败时记录已建立并标记为失败，便于追查 */
      recordId?: string;
      error: {
        code: string;
        message: string;
        details?: ServiceErrorDetail[];
      };
    };

/**
 * 一步生成：校验 → 建生成记录 → 渲染。
 * 供开放接口与站内智能助手使用；界面走 createRecord + generateDocument 两步，逻辑相同。
 * 校验不通过时不留记录。
 */
export async function generateFromTemplate(
  input: GenerateFromTemplateInput
): Promise<GenerateFromTemplateOutcome> {
  const created = await createRecord(input.userId, input.templateId, input.formData);
  if (!created.success) {
    return { success: false, error: created.error };
  }

  const generated = await generateDocument(created.data.id, {
    customSuffix: input.customSuffix,
    audit: input.audit,
  });
  if (!generated.success) {
    return { success: false, recordId: created.data.id, error: generated.error };
  }

  if (!generated.data.filePath) {
    return {
      success: false,
      recordId: created.data.id,
      error: { code: "GENERATE_FAILED", message: "文档生成失败：文件路径为空" },
    };
  }

  return {
    success: true,
    data: {
      recordId: generated.data.id,
      status: generated.data.status,
      fileName: generated.data.fileName ?? `${created.data.id}.docx`,
      filePath: generated.data.filePath,
    },
  };
}
