import { randomUUID } from "crypto";
import { readFile } from "fs/promises";
import { existsSync } from "fs";
import { basename } from "path";
import { db } from "@/lib/db";
import { deleteFile, saveTemplateRefAttachment } from "@/lib/file.service";

// ── 模板参考附件：列表 / 上传 / 删除 / 下载 ──
// 参考附件是作者挂在模板上的示例或说明文件，不参与生成。

type ServiceResult<T> =
  | { success: true; data: T }
  | { success: false; error: { code: string; message: string } };

/** 单个参考附件大小上限：50MB */
export const MAX_TEMPLATE_ATTACHMENT_SIZE = 50 * 1024 * 1024;

/** 参考附件列表项 */
export interface TemplateAttachmentItem {
  id: string;
  originalFileName: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  createdAt: Date;
  uploadedBy: { name: string } | null;
}

/** 上传用：调用方从 multipart 解析出的文件（服务内不接触 Request 对象） */
export interface UploadedAttachmentFile {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

/** 供路由做存在性检查与审计：返回模板名，模板不存在时报 NOT_FOUND */
export async function getTemplateName(
  templateId: string
): Promise<ServiceResult<{ name: string }>> {
  try {
    const template = await db.template.findUnique({ where: { id: templateId }, select: { name: true } });
    if (!template) {
      return { success: false, error: { code: "NOT_FOUND", message: "模板不存在" } };
    }
    return { success: true, data: { name: template.name } };
  } catch (error) {
    const message = error instanceof Error ? error.message : "获取模板失败";
    return { success: false, error: { code: "GET_FAILED", message } };
  }
}

/** 参考附件列表 */
export async function listTemplateAttachments(
  templateId: string
): Promise<ServiceResult<TemplateAttachmentItem[]>> {
  try {
    const attachments = await db.templateAttachment.findMany({
      where: { templateId },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      select: {
        id: true,
        originalFileName: true,
        fileName: true,
        mimeType: true,
        fileSize: true,
        createdAt: true,
        uploadedBy: { select: { name: true } },
      },
    });
    return { success: true, data: attachments };
  } catch (error) {
    const message = error instanceof Error ? error.message : "获取参考附件列表失败";
    return { success: false, error: { code: "LIST_FAILED", message } };
  }
}

/** 批量上传参考附件：保存文件并逐个落库 */
export async function uploadTemplateAttachments(
  templateId: string,
  uploadedById: string,
  files: UploadedAttachmentFile[]
): Promise<ServiceResult<
  Array<{ id: string; originalFileName: string; mimeType: string; fileSize: number }>
>> {
  try {
    const template = await db.template.findUnique({ where: { id: templateId }, select: { id: true, name: true } });
    if (!template) {
      return { success: false, error: { code: "NOT_FOUND", message: "模板不存在" } };
    }

    if (files.length === 0) {
      return { success: false, error: { code: "VALIDATION_ERROR", message: "请选择文件" } };
    }

    const created: Array<{ id: string; originalFileName: string; mimeType: string; fileSize: number }> = [];
    for (const file of files) {
      if (file.buffer.length > MAX_TEMPLATE_ATTACHMENT_SIZE) {
        return {
          success: false,
          error: { code: "VALIDATION_ERROR", message: `文件「${file.name}」超过 50MB 限制` },
        };
      }
      const attachmentId = randomUUID();
      const meta = await saveTemplateRefAttachment(file.buffer, file.name, templateId, attachmentId);
      const count = await db.templateAttachment.count({ where: { templateId } });
      const record = await db.templateAttachment.create({
        data: {
          id: attachmentId,
          templateId,
          fileName: meta.fileName,
          originalFileName: file.name,
          mimeType: file.mimeType || "application/octet-stream",
          fileSize: file.buffer.length,
          filePath: meta.filePath,
          uploadedById,
          sortOrder: count,
        },
      });
      created.push({
        id: record.id,
        originalFileName: record.originalFileName,
        mimeType: record.mimeType,
        fileSize: record.fileSize,
      });
    }

    return { success: true, data: created };
  } catch {
    return { success: false, error: { code: "INTERNAL_ERROR", message: "上传参考附件失败" } };
  }
}

/** 删除参考附件：删记录并清理文件，返回模板名供审计使用 */
export async function deleteTemplateAttachment(
  templateId: string,
  attachmentId: string
): Promise<ServiceResult<{ templateName: string | null }>> {
  try {
    const attachment = await db.templateAttachment.findUnique({
      where: { id: attachmentId },
      select: { filePath: true, template: { select: { id: true, name: true } } },
    });
    if (!attachment || attachment.template.id !== templateId) {
      return { success: false, error: { code: "NOT_FOUND", message: "附件不存在" } };
    }

    await db.templateAttachment.delete({ where: { id: attachmentId } });
    await deleteFile(attachment.filePath).catch(() => {});

    return { success: true, data: { templateName: attachment.template.name } };
  } catch (error) {
    const message = error instanceof Error ? error.message : "删除参考附件失败";
    return { success: false, error: { code: "DELETE_FAILED", message } };
  }
}

/** 读取参考附件内容供下载；记录不存在、不属于该模板或文件缺失都报 NOT_FOUND */
export async function getTemplateAttachmentFile(
  templateId: string,
  attachmentId: string
): Promise<ServiceResult<{ buffer: Buffer; mimeType: string; fileName: string }>> {
  try {
    const attachment = await db.templateAttachment.findUnique({
      where: { id: attachmentId },
      select: { filePath: true, originalFileName: true, mimeType: true, template: { select: { id: true } } },
    });
    if (!attachment || attachment.template.id !== templateId || !existsSync(attachment.filePath)) {
      return { success: false, error: { code: "NOT_FOUND", message: "附件不存在" } };
    }

    const buffer = await readFile(attachment.filePath);
    return {
      success: true,
      data: {
        buffer,
        mimeType: attachment.mimeType || "application/octet-stream",
        fileName: attachment.originalFileName || basename(attachment.filePath),
      },
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "读取参考附件失败";
    return { success: false, error: { code: "NOT_FOUND", message } };
  }
}
