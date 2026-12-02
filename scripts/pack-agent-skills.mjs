// 打包 Agent 技能：.agents/skills/<name> → <name>-skill.zip（仓库根目录，不入库）。
// 两个技能各自自包含，共用的 idrl_api.py 必须保持一致，这里先校验再打包。
import { createReadStream, createWriteStream, existsSync, readdirSync, statSync } from "fs";
import { readFile, rm } from "fs/promises";
import { join, relative } from "path";
import JSZip from "jszip";

const ROOT = process.cwd();
const SKILLS_DIR = join(ROOT, ".agents", "skills");
const SHARED = "scripts/idrl_api.py";

async function walk(dir) {
  const files = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) files.push(...(await walk(full)));
    else files.push(full);
  }
  return files;
}

async function pack(name) {
  const dir = join(SKILLS_DIR, name);
  if (!existsSync(dir)) throw new Error(`技能目录不存在：${dir}`);
  const zip = new JSZip();
  const files = await walk(dir);
  for (const file of files) {
    const arcname = relative(dir, file).split("\\").join("/");
    zip.file(arcname, createReadStream(file));
  }
  const out = join(ROOT, `${name}-skill.zip`);
  await rm(out, { force: true });
  await new Promise((resolve, reject) =>
    zip
      .generateNodeStream({ type: "nodebuffer", compression: "DEFLATE" })
      .pipe(createWriteStream(out))
      .on("finish", resolve)
      .on("error", reject)
  );
  console.log(`${name}-skill.zip  (${files.length} 个文件)`);
}

async function main() {
  const shared = ["docx-generate", "docx-templatize"];
  const contents = await Promise.all(
    shared.map((name) => readFile(join(SKILLS_DIR, name, SHARED)))
  );
  if (!contents[0].equals(contents[1])) {
    console.error(`两份 ${SHARED} 不一致，请先同步后再打包。`);
    process.exit(1);
  }
  for (const name of shared) await pack(name);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
