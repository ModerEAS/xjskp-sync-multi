import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";

const rootDir = path.resolve(import.meta.dirname, "..");

async function readCheckEntries() {
  const packageText = await fs.readFile(path.join(rootDir, "package.json"), "utf8");
  const check = JSON.parse(packageText).scripts?.check || "";
  return check
    .split("&&")
    .map((part) => part.trim())
    .filter((part) => part.startsWith("node --check "))
    .map((part) => part.slice("node --check ".length).trim());
}

test("package.json check script only asks node --check for JavaScript modules", async () => {
  // 2026-12-09 实证：WORK_FILES 里还有 .ps1 / .json（打包需要），生成器曾把它们也塞进 check，
  // 于是 npm run check 在第一个 .ps1 上抛 ERR_UNKNOWN_FILE_EXTENSION 直接失败，
  // 整条语法门禁长期形同虚设（从引入起就没绿过）。这条用例守住「只检查 JS」。
  const entries = await readCheckEntries();
  assert.ok(entries.length > 0, "check 脚本里应当有 node --check 条目");
  const nonJs = entries.filter((entry) => !/\.[cm]?js$/i.test(entry));
  assert.deepEqual(nonJs, [], "check 脚本不应包含非 JS 条目：" + nonJs.join(", "));
});

test("package.json check script never references missing files", async () => {
  const entries = await readCheckEntries();
  const missing = [];
  for (const entry of entries) {
    try {
      await fs.access(path.join(rootDir, entry));
    } catch {
      missing.push(entry);
    }
  }
  assert.deepEqual(missing, [], "check 脚本引用了不存在的文件：" + missing.join(", "));
});

test("package.json check script covers every work/*.mjs module in the green package", async () => {
  // 反向覆盖：绿色包里列出的每个 work 根级 JS 模块都必须被 check 覆盖，
  // 否则新加的模块会绕过语法门禁（这正是 §18.6 第 4 项要求）。
  const greenText = await fs.readFile(path.join(rootDir, "work", "system", "package-green.mjs"), "utf8");
  const block = greenText.match(/const WORK_FILES = \[([\s\S]*?)\];/);
  assert.ok(block, "找不到 WORK_FILES");
  const names = [...block[1].matchAll(/"([^"]+)"/g)].map((match) => match[1]);
  const jsNames = names.filter((name) => /\.[cm]?js$/i.test(name));
  const entries = new Set(await readCheckEntries());
  const uncovered = jsNames.filter((name) => !entries.has("work/" + name));
  assert.deepEqual(uncovered, [], "以下绿色包模块没有被 node --check 覆盖：" + uncovered.join(", "));
});
