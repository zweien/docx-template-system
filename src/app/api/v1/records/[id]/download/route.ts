import { NextRequest, NextResponse } from "next/server";
import { readFile } from "fs/promises";
import { existsSync } from "fs";
import { ApiError, withErrors } from "@/lib/api-v1/shared";
import { loadAccessibleRecord } from "../../_shared";

// ── GET /api/v1/records/[id]/download ──
// 下载生成文档；?inline=1 时内联展示。

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  return withErrors(async () => {
    const { id } = await params;
    const record = await loadAccessibleRecord(request, id);

    if (record.status !== "COMPLETED" || !record.filePath) {
      throw new ApiError(404, "FILE_MISSING", "该记录没有可下载的文档");
    }
    if (!existsSync(record.filePath)) {
      throw new ApiError(404, "FILE_MISSING", "生成的文档不存在");
    }

    const buffer = await readFile(record.filePath);
    const fileName = record.fileName ?? `${record.id}.docx`;
    const inline = request.nextUrl.searchParams.get("inline") === "1";

    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(fileName)}`,
        "Content-Length": String(buffer.length),
      },
    });
  });
}
