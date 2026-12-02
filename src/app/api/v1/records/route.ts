import { NextRequest } from "next/server";
import { authApi, unwrap, withErrors } from "@/lib/api-v1/shared";
import { listRecords } from "@/lib/services/record.service";
import { v1RecordListQuerySchema } from "@/lib/validators/api-v1";

// ── GET /api/v1/records ──
// 令牌持有人的生成记录。

export async function GET(request: NextRequest) {
  return withErrors(async () => {
    const user = await authApi(request);
    const query = v1RecordListQuerySchema.parse(
      Object.fromEntries(request.nextUrl.searchParams)
    );

    const data = unwrap(
      await listRecords(user.userId, {
        page: query.page,
        pageSize: query.pageSize,
        status: query.status,
        templateId: query.templateId,
      })
    );

    return Response.json({
      data: data.items.map((item) => ({
        id: item.id,
        templateId: item.templateId,
        templateName: item.template.name,
        status: item.status,
        fileName: item.fileName,
        errorMessage: item.errorMessage,
        createdAt: item.createdAt.toISOString(),
        updatedAt: item.updatedAt.toISOString(),
        downloadUrl: `/api/v1/records/${item.id}/download`,
      })),
      page: {
        page: data.page,
        pageSize: data.pageSize,
        total: data.total,
        totalPages: Math.max(1, Math.ceil(data.total / data.pageSize)),
      },
    });
  });
}
