import { readFile } from "fs/promises";
import path from "path";

// 最近一次成功读到的版本号，仅在读取失败时兜底，不作为缓存
let lastKnown: string | null = null;

/**
 * 服务端运行时读取 package.json 的版本号。
 *
 * 不用 NEXT_PUBLIC_APP_VERSION（构建/启动时内联）：开发模式下发版后
 * dev server 未重启会一直显示旧版本；运行时读取则始终跟随文件。
 * 读取结果不做缓存——否则常驻进程在发版后同样会停在第一次读到的旧值。
 * standalone 镜像中 package.json 由 Dockerfile 拷入（next.config.ts
 * 已通过 outputFileTracingIncludes 一并追踪）。
 */
export async function getAppVersion(
  pkgPath: string = path.join(process.cwd(), "package.json")
): Promise<string> {
  try {
    const pkg = JSON.parse(await readFile(pkgPath, "utf-8")) as { version?: string };
    if (pkg.version) {
      lastKnown = pkg.version;
      return lastKnown;
    }
  } catch {
    // 读取失败时退回最近一次读到的值
  }
  return lastKnown ?? process.env.NEXT_PUBLIC_APP_VERSION ?? "unknown";
}
