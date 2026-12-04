import { mkdtemp, rm, writeFile } from "fs/promises";
import { tmpdir } from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getAppVersion } from "./app-version";

describe("getAppVersion", () => {
  let dir: string;
  let pkgPath: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "app-version-"));
    pkgPath = path.join(dir, "package.json");
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("每次调用都跟随 package.json 的当前内容，不停留在第一次读到的值", async () => {
    await writeFile(pkgPath, JSON.stringify({ version: "0.11.7" }));
    expect(await getAppVersion(pkgPath)).toBe("0.11.7");

    await writeFile(pkgPath, JSON.stringify({ version: "0.11.8" }));
    expect(await getAppVersion(pkgPath)).toBe("0.11.8");
  });

  it("读取失败时退回最近一次读到的版本", async () => {
    await writeFile(pkgPath, JSON.stringify({ version: "1.2.3" }));
    expect(await getAppVersion(pkgPath)).toBe("1.2.3");

    expect(await getAppVersion(path.join(dir, "missing.json"))).toBe("1.2.3");
  });
});
