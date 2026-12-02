import { z } from "zod";
import { updateTemplateSchema } from "@/validators/template";

// ── 开放接口（/api/v1）的入参校验 ──

export const v1TemplateListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().max(200).optional(),
  categoryId: z.string().optional(),
  tagId: z.string().optional(),
  deliveryMode: z.enum(["FILL", "DOWNLOAD"]).optional(),
  // 仅管理员可按状态筛选；不传时只返回已发布模板
  status: z.enum(["DRAFT", "PUBLISHED", "ARCHIVED"]).optional(),
});

// 表单数据的类型由校验服务逐字段判断，这里只约束外层结构
export const v1FormDataSchema = z.object({
  formData: z.record(z.string(), z.unknown()),
  customSuffix: z.string().max(80).optional(),
});

// 状态不在这里改：发布、归档、取消归档各有专门接口
export const v1TemplatePatchSchema = updateTemplateSchema
  .omit({ status: true })
  .strict();

export const v1RecordListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(["PENDING", "COMPLETED", "FAILED"]).optional(),
  templateId: z.string().optional(),
});
