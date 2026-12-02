import { writeFile, mkdir } from "fs/promises";
import { join } from "path";
import { existsSync } from "fs";
import * as templateService from "@/lib/services/template.service";
import { UPLOAD_DIR } from "@/lib/constants/upload";

// ── 模板截图：上传 / 删除 ──
// 截图用于模板在列表中的展示。

type ServiceResult<T> =
  | { success: true; data: T }
  | { success: false; error: { code: string; message: string } };

const ALLOWED_SCREENSHOT_TYPES = ["image/png", "image/jpeg", "image/jpg", "image/webp", "image/gif"];

/** 上传用：调用方从 multipart 解析出的图片（服务内不接触 Request 对象） */
export interface UploadedScreenshotFile {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

/** 保存模板截图：校验图片格式、替换旧截图并更新模板记录 */
export async function saveTemplateScreenshot(
  templateId: string,
  file: UploadedScreenshotFile
): Promise<ServiceResult<{ path: string }>> {
  try {
    if (!ALLOWED_SCREENSHOT_TYPES.includes(file.mimeType)) {
      return {
        success: false,
        error: { code: "VALIDATION_ERROR", message: "仅支持 png, jpg, jpeg, webp, gif 格式" },
      };
    }

    // 检查模板是否存在
    const existing = await templateService.getTemplate(templateId);
    if (!existing.success) {
      return { success: false, error: { code: "NOT_FOUND", message: "模板不存在" } };
    }

    // 删除旧截图
    if (existing.data.screenshot) {
      await templateService.deleteScreenshot(templateId);
    }

    // 保存新截图
    const ext = file.name.split(".").pop() || "png";
    const fileName = `${templateId}_screenshot_${Date.now()}.${ext}`;
    const dir = join(process.cwd(), UPLOAD_DIR, "templates");

    if (!existsSync(dir)) await mkdir(dir, { recursive: true });

    const filePath = join(dir, fileName);
    await writeFile(filePath, file.buffer);

    const relativePath = `/uploads/templates/${fileName}`;

    // 更新数据库
    const result = await templateService.updateScreenshot(templateId, relativePath);
    if (!result.success) {
      return result;
    }

    return { success: true, data: { path: relativePath } };
  } catch {
    return { success: false, error: { code: "INTERNAL_ERROR", message: "上传截图失败" } };
  }
}

/** 删除模板截图：清理文件并清空模板记录里的截图路径 */
export async function removeTemplateScreenshot(
  templateId: string
): Promise<ServiceResult<unknown>> {
  return templateService.deleteScreenshot(templateId);
}
