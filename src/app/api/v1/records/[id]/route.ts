import { NextRequest } from "next/server";
import { withErrors } from "@/lib/api-v1/shared";
import { loadAccessibleRecord } from "../_shared";

// ── GET /api/v1/records/[id] ──

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  return withErrors(async () => {
    const { id } = await params;
    const record = await loadAccessibleRecord(request, id);

    return Response.json({
      data: {
        id: record.id,
        templateId: record.templateId,
        templateName: record.template.name,
        status: record.status,
        fileName: record.fileName,
        errorMessage: record.errorMessage,
        formData: record.formData,
        createdAt: record.createdAt.toISOString(),
        updatedAt: record.updatedAt.toISOString(),
        downloadUrl: `/api/v1/records/${record.id}/download`,
      },
    });
  });
}
