import fs from "node:fs";
import path from "node:path";

// dryrun 源码拼接夹具
// ────────────────────────────────────────────────────────────────
// 为什么需要它：
//   work/inspect-garden-dryrun.mjs 原本是 1.7 万行的单文件，一大批测试
//   是「按源码文本做正则断言」的（assert.match(source, /const X = 16/)）。
//   现在这个文件按功能拆成了几十个模块，那些断言就会失效——不是因为行为变了，
//   而是因为代码搬了家。
//
// 做法：
//   从 dryrun 主文件出发，递归追它的相对 import（work/*.mjs），把闭包里所有文件
//   按固定顺序拼成一个字符串。断言改成对这个拼接源做，搬家就不再打碎测试。
//
// 为什么不维护显式清单：
//   显式清单会腐烂（有人搬走一个模块忘了登记 → 断言假失败或假通过）。
//   这里用「导入闭包」自动发现，dryrun 怎么继续拆都不会漏。
//
// 依赖只能用正则抽 import，不能 parse：dryrun 随时可能被别人写到一半，
// 半成品文件用 node 解析会抛错，但正则仍能抽出已写好的 import 行。

const WORK_DIR = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
const ENTRY = path.join(WORK_DIR, "inspect-garden-dryrun.mjs");

const IMPORT_RE = /(?:^|\n)\s*(?:import|export)\s[^;]*?from\s+["'](\.\/[^"']+\.mjs)["']/g;

function readIfExists(file) {
  try { return fs.readFileSync(file, "utf8"); } catch { return ""; }
}

function collectModules(entry) {
  const order = [];
  const seen = new Set();
  const queue = [entry];
  while (queue.length) {
    const file = queue.shift();
    if (seen.has(file)) continue;
    seen.add(file);
    const source = readIfExists(file);
    if (!source) continue;
    order.push({ file, source });
    for (const match of source.matchAll(IMPORT_RE)) {
      const resolved = path.resolve(path.dirname(file), match[1]);
      if (!seen.has(resolved) && resolved.startsWith(WORK_DIR)) queue.push(resolved);
    }
  }
  return order;
}

const modules = collectModules(ENTRY);

export const DRYRUN_SOURCE_FILES = Object.freeze(modules.map((item) => path.relative(WORK_DIR, item.file).replace(/\\/g, "/")));

export const DRYRUN_SOURCE_BUNDLE = Object.freeze(modules.map((item) => item.source).join("\n// ───── 文件分隔 ─────\n"));

export function readDryrunSourceBundle() {
  return DRYRUN_SOURCE_BUNDLE;
}

export function getDryrunSourceFiles() {
  return [...DRYRUN_SOURCE_FILES];
}
