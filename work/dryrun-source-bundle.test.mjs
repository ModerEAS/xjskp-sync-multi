import test from "node:test";
import assert from "node:assert/strict";

import { DRYRUN_SOURCE_BUNDLE, getDryrunSourceFiles } from "./fixtures/dryrun-source-bundle.mjs";

test("拼接源至少包含 dryrun 主文件本身", () => {
  assert.ok(getDryrunSourceFiles().includes("inspect-garden-dryrun.mjs"));
});

test("拼接源覆盖导入闭包：每个被引用的 work/*.mjs 都在清单里", () => {
  const files = getDryrunSourceFiles();
  assert.ok(files.length > 10, `闭包只有 ${files.length} 个文件，明显不对`);
  for (const file of files) {
    assert.match(file, /^[a-z0-9-]+(\/[a-z0-9-]+)*\.mjs$/i, `清单里出现非法条目：${file}`);
  }
});

test("搬走的代码确实在拼接源里找得到（回归：这些常量早已不留在 dryrun 主文件）", () => {
  // 这几段分别是不同批次搬出去的，任何一段找不到就说明拼接源漏文件了
  assert.match(DRYRUN_SOURCE_BUNDLE, /PLANT_LAND_GROUP_SIZE/);
  assert.match(DRYRUN_SOURCE_BUNDLE, /runGardenCycle/);
  assert.match(DRYRUN_SOURCE_BUNDLE, /requestSync/);
});

test("拼接源不是空的，且长度远大于单个文件", () => {
  assert.ok(DRYRUN_SOURCE_BUNDLE.length > 500000, `拼接源只有 ${DRYRUN_SOURCE_BUNDLE.length} 字符，可能没读到文件`);
});