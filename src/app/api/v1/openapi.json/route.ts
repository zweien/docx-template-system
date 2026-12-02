import { openapiDocument } from "@/lib/api-v1/openapi";

// ── GET /api/v1/openapi.json ──
// 开放接口的机器可读说明，不需要令牌。

export async function GET() {
  return Response.json(openapiDocument, {
    headers: { "Cache-Control": "public, max-age=300" },
  });
}
