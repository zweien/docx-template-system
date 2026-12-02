import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "fs";
import { join, relative, sep } from "path";
import { openapiDocument } from "./openapi";

const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];
const ROUTE_DIR = join(process.cwd(), "src", "app", "api", "v1");

interface Collected {
  /** 规范化后的路径，如 /api/v1/templates/{id} */
  path: string;
  methods: string[];
  file: string;
}

function collectRoutes(dir: string): Collected[] {
  const found: Collected[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      found.push(...collectRoutes(full));
      continue;
    }
    if (entry !== "route.ts") continue;

    const segments = relative(ROUTE_DIR, dir)
      .split(sep)
      .filter(Boolean)
      .map((segment) => segment.replace(/^\[(\.\.\.)?(.+)\]$/, (_, __, name: string) => `{${name}}`));
    const routePath = ["/api/v1", ...segments].join("/");

    const source = readFileSync(full, "utf8");
    const methods: string[] = [];
    for (const method of HTTP_METHODS) {
      const pattern = new RegExp(`export\\s+(?:async\\s+)?(?:function|const)\\s+${method}\\b`);
      if (pattern.test(source)) methods.push(method);
    }
    found.push({ path: routePath, methods, file: full });
  }
  return found;
}

describe("openapi 文档与 /api/v1 路由一一对应", () => {
  const routes = collectRoutes(ROUTE_DIR).filter((r) => r.path !== "/api/v1/openapi.json");
  const documented = openapiDocument.paths as Record<string, Record<string, unknown>>;

  it("能找到路由文件", () => {
    expect(routes.length).toBeGreaterThan(10);
  });

  it.each(routes.map((route) => [route.file, route] as const))("%s", (_label, route) => {
    const operations = documented[route.path];
    expect(operations, `路由 ${route.path} 没有写进 openapi.ts`).toBeDefined();
    for (const method of route.methods) {
      expect(Object.keys(operations), `${route.path} 缺少 ${method} 的说明`).toContain(method.toLowerCase());
    }
  });

  it("文档里没有已不存在的接口", () => {
    const actual = new Set(routes.map((r) => r.path));
    for (const path of Object.keys(documented)) {
      expect(actual, `openapi.ts 里的 ${path} 没有对应路由`).toContain(path);
    }
  });

  it("所有 $ref 都指向已定义的 schema", () => {
    const defined = new Set(Object.keys(openapiDocument.components.schemas));
    const refs = JSON.stringify(openapiDocument).match(/#\/components\/schemas\/[A-Za-z]+/g) ?? [];
    for (const ref of refs) {
      expect(defined).toContain(ref.split("/").pop());
    }
  });
});
