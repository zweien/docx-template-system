import { db } from "@/lib/db";

type ServiceResult<T> =
  | { success: true; data: T }
  | { success: false; error: { code: string; message: string } };

export async function listTags(): Promise<ServiceResult<
  Array<{ id: string; name: string; _count: { templates: number } }>
>> {
  try {
    const tags = await db.tag.findMany({
      orderBy: { name: "asc" },
      include: { _count: { select: { templates: true } } },
    });
    return { success: true, data: tags };
  } catch (error) {
    const message = error instanceof Error ? error.message : "获取标签列表失败";
    return { success: false, error: { code: "LIST_FAILED", message } };
  }
}

/** 开放接口用：标签列表，templateCount 只统计已发布的模板 */
export async function listTagsWithPublishedCount(): Promise<ServiceResult<
  Array<{ id: string; name: string; templateCount: number }>
>> {
  try {
    const [tags, counts] = await Promise.all([
      db.tag.findMany({ orderBy: { name: "asc" } }),
      db.tagOnTemplate.groupBy({
        by: ["tagId"],
        where: { template: { status: "PUBLISHED" } },
        _count: { _all: true },
      }),
    ]);
    const countByTagId = new Map(counts.map((c) => [c.tagId, c._count._all]));
    return {
      success: true,
      data: tags.map((t) => ({
        id: t.id,
        name: t.name,
        templateCount: countByTagId.get(t.id) ?? 0,
      })),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "获取标签列表失败";
    return { success: false, error: { code: "LIST_FAILED", message } };
  }
}

export async function createTag(data: { name: string }): Promise<ServiceResult<{ id: string; name: string }>> {
  try {
    const tag = await db.tag.create({ data });
    return { success: true, data: tag };
  } catch (error) {
    if ((error as { code?: string }).code === "P2002") {
      return { success: false, error: { code: "DUPLICATE_NAME", message: "标签名称已存在" } };
    }
    const message = error instanceof Error ? error.message : "创建标签失败";
    return { success: false, error: { code: "CREATE_FAILED", message } };
  }
}

export async function deleteTag(id: string): Promise<ServiceResult<null>> {
  try {
    // First remove all join table entries, then delete the tag
    await db.tagOnTemplate.deleteMany({ where: { tagId: id } });
    await db.tag.delete({ where: { id } });
    return { success: true, data: null };
  } catch (error) {
    const message = error instanceof Error ? error.message : "删除标签失败";
    return { success: false, error: { code: "DELETE_FAILED", message } };
  }
}
