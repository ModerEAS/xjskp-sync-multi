import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";

import { collectCheckFiles } from "../tools/check-all.mjs";

const rootDir = path.resolve(import.meta.dirname, "..");

// 2026-12-15：`check` 不再是一长串 `node --check a && node --check b ...`（263 个文件拼成 12696 字符，
// 超过 Windows cmd 的 8191 上限 ⇒ `npm run check` 一直报「The command line is too long.」跑不起来），
// 改为 `node ./tools/check-all.mjs`：收集 work 下全部 .mjs 与 work/system/public 下的 .js 逐个检查。
// 下面三条守住同样的口径：只查 JS、不引用不存在的文件、覆盖绿色包里的每个模块。

test("package.json check script runs tools/check-all.mjs", async () => {
  const packageText = await fs.readFile(path.join(rootDir, "package.json"), "utf8");
  const check = JSON.parse(packageText).scripts?.check || "";
  assert.equal(check.trim(), "node ./tools/check-all.mjs");
});

test("check-all collects only JavaScript modules and every collected file exists", async () => {
  const files = collectCheckFiles(rootDir);
  assert.ok(files.length > 0, "collectCheckFiles 不应返回空列表");
  const nonJs = files.filter((file) => !/\.[cm]?js$/i.test(file));
  assert.deepEqual(nonJs, [], "语法检查列表不应包含非 JS 文件：" + nonJs.join(", "));
  const missing = [];
  for (const file of files) {
    try {
      await fs.access(path.join(rootDir, file));
    } catch {
      missing.push(file);
    }
  }
  assert.deepEqual(missing, [], "语法检查列表引用了不存在的文件：" + missing.join(", "));
});

test("check-all covers every work/*.mjs module in the green package", async () => {
  // 反向覆盖：绿色包里列出的每个 work 根级 JS 模块都必须被语法检查覆盖，
  // 否则新加的模块会绕过语法门禁（这正是 §18.6 第 4 项要求）。
  const greenText = await fs.readFile(path.join(rootDir, "work", "system", "package-green.mjs"), "utf8");
  const block = greenText.match(/const WORK_FILES = \[([\s\S]*?)\];/);
  assert.ok(block, "找不到 WORK_FILES");
  const names = [...block[1].matchAll(/"([^"]+)"/g)].map((match) => match[1]);
  const jsNames = names.filter((name) => /\.[cm]?js$/i.test(name));
  const collected = new Set(collectCheckFiles(rootDir));
  const uncovered = jsNames.filter((name) => !collected.has("work/" + name));
  assert.deepEqual(uncovered, [], "以下绿色包模块没有被语法检查覆盖：" + uncovered.join(", "));
});
