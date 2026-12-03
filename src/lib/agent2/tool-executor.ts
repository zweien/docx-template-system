// src/lib/agent2/tool-executor.ts
import * as helpers from "./tool-helpers";
import { importPaper } from "./paper-import-executor";
import { invalidateSchemaCache } from "./tool-helpers";
import { invalidateSyspromptCache } from "./context-builder";
import * as recordService from "@/lib/services/data-record.service";
import { generateFromTemplate } from "@/lib/services/generation.service";

type ExecuteResult = {
  success: boolean;
  data?: unknown;
  error?: string;
  errorDetails?: { code: string; message: string };
  /** 渲染失败时已建立的生成记录编号，便于追查 */
  recordId?: string;
};

export async function executeToolAction(
  toolName: string,
  toolInput: Record<string, unknown>,
  userId: string
): Promise<ExecuteResult> {
  switch (toolName) {
    case "createRecord": {
      const result = await recordService.createRecord(
        userId,
        toolInput.tableId as string,
        toolInput.data as Record<string, unknown>
      );
      if (!result.success)
        return { success: false, error: result.error.message, errorDetails: result.error };
      invalidateSchemaCache(toolInput.tableId as string);
      invalidateSyspromptCache();
      return { success: true, data: result.data };
    }

    case "updateRecord": {
      const result = await recordService.updateRecord(
        toolInput.recordId as string,
        toolInput.data as Record<string, unknown>,
        userId
      );
      if (!result.success)
        return { success: false, error: result.error.message, errorDetails: result.error };
      invalidateSchemaCache((result.data as { tableId: string }).tableId);
      invalidateSyspromptCache();
      return { success: true, data: result.data };
    }

    case "deleteRecord": {
      // Get tableId before deletion for cache invalidation
      const existingResult = await helpers.getRecord(toolInput.recordId as string);
      const result = await recordService.deleteRecord(
        toolInput.recordId as string,
        userId
      );
      if (!result.success)
        return { success: false, error: result.error.message, errorDetails: result.error };
      if (existingResult.success) {
        invalidateSchemaCache(existingResult.data.tableId as string);
      }
      invalidateSyspromptCache();
      // data-record.service.deleteRecord 返回 null，但下游期望 { id } 格式
      return { success: true, data: { id: toolInput.recordId as string } };
    }

    case "generateDocument": {
      // 走统一的生成链路：校验 → 生成记录 → 渲染 → 审计
      const result = await generateFromTemplate({
        userId,
        templateId: toolInput.templateId as string,
        formData: toolInput.formData,
        audit: { via: "assistant" },
      });
      if (!result.success) {
        const fieldErrors = result.error.details
          ?.map((d) => `${d.key}：${d.message}`)
          .join("；");
        return {
          success: false,
          error: fieldErrors
            ? `${result.error.message}：${fieldErrors}`
            : result.error.message,
          errorDetails: result.error,
          recordId: result.recordId,
        };
      }
      return {
        success: true,
        data: {
          recordId: result.data.recordId,
          fileName: result.data.fileName,
          // 站内地址（需登录）：详情页与下载
          pageUrl: `/records/${result.data.recordId}`,
          downloadUrl: `/api/records/${result.data.recordId}/download`,
        },
      };
    }

    case "batchCreateRecords": {
      const result = await recordService.batchCreate(
        toolInput.tableId as string,
        userId,
        toolInput.records as Record<string, unknown>[]
      );
      if (!result.success)
        return { success: false, error: result.error.message, errorDetails: result.error };
      invalidateSchemaCache(toolInput.tableId as string);
      invalidateSyspromptCache();
      return { success: true, data: result.data };
    }

    case "batchUpdateRecords": {
      const result = await recordService.batchUpdate(
        toolInput.tableId as string,
        toolInput.updates as Array<{ id: string; data: Record<string, unknown> }>,
        userId
      );
      if (!result.success)
        return { success: false, error: result.error.message, errorDetails: result.error };
      invalidateSchemaCache(toolInput.tableId as string);
      invalidateSyspromptCache();
      return { success: true, data: result.data };
    }

    case "batchDeleteRecords": {
      const result = await recordService.batchDelete(
        toolInput.tableId as string,
        toolInput.recordIds as string[]
      );
      if (!result.success)
        return { success: false, error: result.error.message, errorDetails: result.error };
      invalidateSchemaCache(toolInput.tableId as string);
      invalidateSyspromptCache();
      return { success: true, data: result.data };
    }

    case "importPaper": {
      const paperData = toolInput.paperData as Parameters<typeof importPaper>[0];
      const authors = toolInput.authors as Parameters<typeof importPaper>[1];
      const result = await importPaper(paperData, authors, userId);
      if (!result.success) {
        return { success: false, error: result.error };
      }
      invalidateSyspromptCache();
      return { success: true, data: result.data };
    }

    default:
      return { success: false, error: `Unknown tool: ${toolName}` };
  }
}
