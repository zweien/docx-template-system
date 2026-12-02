import { readFile } from "fs/promises";
import path from "path";

let cached: string | null = null;

/**
 * 服务端运行时读取 package.json 的版本号。
 *
 * 不用 NEXT_PUBLIC_APP_VERSION（构建/启动时内联）：开发模式下发版后
 * dev server 未重启会一直显示旧版本；运行时读取则始终跟随文件。
 * standalone 镜像中 package.json 由 Dockerfile 拷入（next.config.ts
 * 已通过 outputFileTracingIncludes 一并追踪）。
 */
export async function getAppVersion(): Promise<string> {
  if (cached) return cached;
  try {
    const pkg = JSON.parse(
      await readFile(path.join(process.cwd(), "package.json"), "utf-8")
    ) as { version?: string };
    if (pkg.version) {
      cached = pkg.version;
      return cached;
    }
  } catch {
    // 读取失败回退到构建期内联值
  }
  return process.env.NEXT_PUBLIC_APP_VERSION ?? "unknown";
}
