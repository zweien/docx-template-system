import { readFile, stat } from "fs/promises";
import { basename } from "path";
import { db } from "@/lib/db";
import {
  getTemplateSourceFilePath,
  saveTemplateSourceFile,
  deleteTemplateSourceFile,
  listTemplateSourceFiles,
  packTemplateBundle,
} from "@/lib/file.service";

// ── 文件下载型模板：sources/ 文件清单 / 上传 / 删除 / 下载 ──
// 文件下载型模板无需填写，直接提供现成文件；sources/ 存原始文件，bundle.zip 为打包结果。

type ServiceResult<T> =
  | { success: true; data: T }
  | { success: false; error: { code: string; message: string } };

/** 供路由做可见性判断：模板状态与交付方式 */
export async function getTemplateDeliveryInfo(
  templateId: string
): Promise<ServiceResult<{ status: string; deliveryMode: string }>> {
  try {
    const template = await db.template.findUnique({
      where: { id: templateId },
      select: { status: true, deliveryMode: true },
    });
    if (!template) {
      return { success: false, error: { code: "NOT_FOUND", message: "模板不存在" } };
    }
    return { success: true, data: { status: template.status, deliveryMode: template.deliveryMode } };
  } catch (error) {
    const message = error instanceof Error ? error.message : "获取模板失败";
    return { success: false, error: { code: "GET_FAILED", message } };
  }
}

/** 校验模板存在且为文件下载型；合法时返回 null，非法时返回失败结果 */
async function ensureDownloadTemplate(
  templateId: string
): Promise<ServiceResult<never> | null> {
  const info = await getTemplateDeliveryInfo(templateId);
  if (!info.success) return info;
  if (info.data.deliveryMode !== "DOWNLOAD") {
    return {
      success: false,
      error: { code: "INVALID_MODE", message: "该模板不是文件下载型" },
    };
  }
  return null;
}

/** 列出 sources/ 下的文件清单（文件名 + 大小） */
export async function listTemplateFiles(
  templateId: string
): Promise<ServiceResult<Array<{ fileName: string; fileSize: number }>>> {
  const invalid = await ensureDownloadTemplate(templateId);
  if (invalid) return invalid;
  try {
    return { success: true, data: await listTemplateSourceFiles(templateId) };
  } catch (error) {
    const message = error instanceof Error ? error.message : "获取文件列表失败";
    return { success: false, error: { code: "LIST_FAILED", message } };
  }
}

/** 上传一个文件到 sources/ 并重新打包 bundle.zip */
export async function addTemplateFile(
  templateId: string,
  file: { name: string; buffer: Buffer }
): Promise<ServiceResult<{ fileName: string; bundleSize: number }>> {
  const invalid = await ensureDownloadTemplate(templateId);
  if (invalid) return invalid;
  try {
    const fileMeta = await saveTemplateSourceFile(templateId, file.buffer, file.name);

    // 重新打包 bundle.zip
    const bundle = await packTemplateBundle(templateId);
    let bundleSize = 0;
    if (bundle) {
      bundleSize = (await stat(bundle.filePath)).size;
      // 更新 Template 的 filePath 和 fileSize
      await db.template.update({
        where: { id: templateId },
        data: { filePath: bundle.filePath, fileSize: bundleSize },
      });
    }

    return { success: true, data: { fileName: fileMeta.fileName, bundleSize } };
  } catch (error) {
    const message = error instanceof Error ? error.message : "上传文件失败";
    return { success: false, error: { code: "INTERNAL_ERROR", message } };
  }
}

/** 删除 sources/ 下指定文件并重新打包 */
export async function removeTemplateFile(
  templateId: string,
  fileName: string
): Promise<ServiceResult<{ bundleSize: number }>> {
  const invalid = await ensureDownloadTemplate(templateId);
  if (invalid) return invalid;
  try {
    const deleted = await deleteTemplateSourceFile(templateId, fileName);
    if (!deleted) {
      return { success: false, error: { code: "NOT_FOUND", message: "文件不存在" } };
    }

    // 重新打包
    const bundle = await packTemplateBundle(templateId);
    let bundleSize = 0;
    let filePath: string | null = null;
    if (bundle) {
      bundleSize = (await stat(bundle.filePath)).size;
      filePath = bundle.filePath;
    }
    await db.template.update({
      where: { id: templateId },
      data: { filePath: filePath ?? undefined, fileSize: bundleSize },
    });

    return { success: true, data: { bundleSize } };
  } catch (error) {
    const message = error instanceof Error ? error.message : "删除文件失败";
    return { success: false, error: { code: "INTERNAL_ERROR", message } };
  }
}

/** 按扩展名推断下载响应的 Content-Type */
export function getTemplateFileMimeType(fileName: string): string {
  const ext = fileName.split(".").pop()?.toLowerCase();
  const map: Record<string, string> = {
    pdf: "application/pdf",
    doc: "application/msword",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    xls: "application/vnd.ms-excel",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ppt: "application/vnd.ms-powerpoint",
    pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    zip: "application/zip",
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    gif: "image/gif",
    txt: "text/plain",
    csv: "text/csv",
  };
  return map[ext ?? ""] || "application/octet-stream";
}

/** 读取 sources/ 下单个文件供下载；getTemplateSourceFilePath 内做路径穿越防护 */
export async function getTemplateFileForDownload(
  templateId: string,
  fileName: string
): Promise<ServiceResult<{ buffer: Buffer; mimeType: string; fileName: string }>> {
  const invalid = await ensureDownloadTemplate(templateId);
  if (invalid) return invalid;
  try {
    const filePath = getTemplateSourceFilePath(templateId, fileName);
    if (!filePath) {
      return { success: false, error: { code: "FILE_MISSING", message: "文件不存在" } };
    }
    const buffer = await readFile(filePath);
    const downloadName = basename(filePath);
    return {
      success: true,
      data: { buffer, mimeType: getTemplateFileMimeType(downloadName), fileName: downloadName },
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "读取文件失败";
    return { success: false, error: { code: "FILE_MISSING", message } };
  }
}
