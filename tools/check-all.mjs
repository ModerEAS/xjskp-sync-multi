#!/usr/bin/env node
// 全量检查入口：work 下全部 .mjs 与 work/system/public 下的 .js 逐个 node --check，
// 最后跑 tools/typecheck.mjs 的类型门禁（AGENTS.md §18.11）。
//
// 为什么不再用 package.json 里那串 `node --check a.mjs && node --check b.mjs && ...`：
//   263 个文件拼成 12696 字符的命令，超过 Windows cmd 的 8191 字符上限 ——
//   2026-12-15 实测 `npm run check` 直接报「The command line is too long.」，
//   等于这道门禁一直没真正跑起来。改成脚本后还能顺手覆盖测试文件与 public 下的 .js。
//
// 用法：node tools/check-all.mjs（npm run check 调它）
// 导出：collectCheckFiles(rootDir) —— 供 work/system-check-script.test.mjs 断言「绿色包模块被覆盖」。
// 退出码：0 通过；1 有语法错或类型门禁失败。

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// 游戏包解包目录不是项目源码，不参与语法检查。
const SKIP_DIRS = new Set(["game-pkg", "game-pkg-latest"]);

/**
 * 收集要语法检查的文件（相对 rootDir 的 posix 路径，已排序）。
 * 范围：work 下全部 .mjs + work/system/public 下的 .js（浏览器脚本）。
 * @param {string} [rootDir]
 * @returns {string[]}
 */
export function collectCheckFiles(rootDir = ROOT) {
  const files = [];
  const walk = (dir, inPublicDir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue;
        walk(full, inPublicDir || entry.name === "public");
        continue;
      }
      if (entry.name.endsWith(".mjs") || (inPublicDir && entry.name.endsWith(".js"))) {
        files.push(path.relative(rootDir, full).split(path.sep).join("/"));
      }
    }
  };
  walk(path.join(rootDir, "work"), false);
  return files.sort();
}

function runSyntaxCheck(files) {
  console.log(`语法检查：${files.length} 个文件（node --check）…`);
  const syntaxErrors = [];
  for (const file of files) {
    const result = spawnSync(process.execPath, ["--check", path.join(ROOT, file)], { encoding: "utf8" });
    if (result.status !== 0) {
      syntaxErrors.push({ file, detail: String(result.stderr || result.error || "").trim() });
    }
  }
  if (syntaxErrors.length > 0) {
    console.error(`❌ 语法检查未通过：${syntaxErrors.length} 个文件`);
    for (const item of syntaxErrors) {
      const detail = item.detail.split(/\r?\n/).slice(0, 5).join("\n    ");
      console.error(`\n  ${item.file}\n    ${detail}`);
    }
    process.exit(1);
  }
  console.log(`✅ 语法检查通过：${files.length} 个文件`);
}

function main() {
  runSyntaxCheck(collectCheckFiles(ROOT));
  // 类型门禁（§18.11）：只守「找不到名字 / 模块 / 导出」六类错误码，基线在 tools/typecheck-baseline.json。
  const typecheck = spawnSync(process.execPath, [path.join(ROOT, "tools", "typecheck.mjs")], {
    cwd: ROOT,
    stdio: "inherit",
  });
  process.exit(typecheck.status ?? 1);
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) main();
