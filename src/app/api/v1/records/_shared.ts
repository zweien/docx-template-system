import { NextRequest } from "next/server";
import { ApiError, authApi } from "@/lib/api-v1/shared";
import { getRecord } from "@/lib/services/record.service";

/**
 * 取一条生成记录：持有人本人，或管理员（与界面的记录下载权限一致）。
 * 无权访问时按不存在处理。
 */
export async function loadAccessibleRecord(request: NextRequest, id: string) {
  const user = await authApi(request);
  const result = await getRecord(id);
  if (!result.success || !result.data) {
    throw new ApiError(404, "NOT_FOUND", "记录不存在");
  }
  if (result.data.userId !== user.userId && user.role !== "ADMIN") {
    throw new ApiError(404, "NOT_FOUND", "记录不存在");
  }
  return result.data;
}
