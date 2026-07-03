import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

import {
  flowerName,
  formatAccountLevelProgress,
  formatDateTime,
  formatDuration,
  formatFlowerLabel,
  formatWanNumber,
  loadFlowerNameMap,
} from "./status-format.mjs";

test("formats local date time as yyyy-mm-dd hh:mm:ss", () => {
  const localMs = new Date(2026, 5, 15, 17, 56, 21).getTime();

  assert.equal(formatDateTime(localMs), "2026-06-15 17:56:21");
  assert.equal(formatDateTime(null), "-");
  assert.equal(formatDateTime("not a date"), "-");
});

test("formats durations with days and mature state", () => {
  assert.equal(formatDuration(null), "-");
  assert.equal(formatDuration(-1000), "可收获");
  assert.equal(formatDuration(61_000), "1分01秒");
  assert.equal(formatDuration(90_061_000), "1天01小时01分01秒");
});

test("formats account numbers using Chinese ten-thousand grouping", () => {
  assert.equal(formatWanNumber(11147274), "1114,7274");
  assert.equal(formatWanNumber(2760828), "276,0828");
  assert.equal(formatWanNumber(9919000), "991,9000");
  assert.equal(formatWanNumber(null), "-");
});

test("formats account level progress with grouped numbers and percentage", () => {
  assert.equal(formatAccountLevelProgress({ currentExp: 2760828, requiredExp: 9919000 }), "276,0828/991,9000（27.8%）");
  assert.equal(formatAccountLevelProgress({ currentExp: 2760828, requiredExp: 0 }), "276,0828/0");
  assert.equal(formatAccountLevelProgress({ currentExp: null, requiredExp: 9919000 }), "-/991,9000");
});

test("loads flower names from string and object mappings", () => {
  const tmpPath = "work/.tmp-flower-names-test.json";
  fs.writeFileSync(tmpPath, JSON.stringify({
    23070: "测试花",
    23071: { name: "对象花" },
    23072: { zhName: "中文字段花" },
  }), "utf8");
  try {
    const names = loadFlowerNameMap([tmpPath]);

    assert.equal(flowerName(23070, names), "测试花");
    assert.equal(flowerName(23071, names), "对象花");
    assert.equal(flowerName(23072, names), "中文字段花");
    assert.equal(flowerName(23999, names), "花-23999");
    assert.equal(formatFlowerLabel(23070, names), "测试花 (23070)");
    assert.equal(formatFlowerLabel(null, names), "-");
  } finally {
    fs.rmSync(tmpPath, { force: true });
  }
});
