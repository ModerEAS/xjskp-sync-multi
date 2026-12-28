import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  buildRetainedFlowerRackOption,
  formatFlowerRackOptionLabel,
  normalizeFlowerRackOption,
} from "./system/public/app-queue-views-secondary.js";

// 合成 fixture：验证花架目标下拉的可见文本来自后端已组好的花瓶/花材名称，
// 不以数字 artId 开头；选项值/保存字段仍走原 artId 契约。
test("flower rack options show the real vase and flower names before the price, never the numeric art id", () => {
  const option = normalizeFlowerRackOption({
    artId: 301006,
    label: "301006【双倍每架1万9200金币】(天青瓶+红玫瑰x2+黄百合)",
    salePrice: 3600,
    rackGold: 19200,
  });
  assert.equal(option.artId, 301006);
  assert.equal(option.label, "天青瓶+红玫瑰x2+黄百合【双倍每架1万9200金币】");
  assert.doesNotMatch(option.label, /^301006/);
  assert.equal(option.description, "双倍每架 1万9200 金币；单件 3600");
  assert.deepEqual(Object.keys(option).sort(), ["artId", "description", "label"]);
});

test("flower rack option formatting keeps real recipe text for legacy and name-first labels", () => {
  assert.equal(
    formatFlowerRackOptionLabel(300307, "300307(云纹瓶+红玫瑰)", 900, 21600),
    "云纹瓶+红玫瑰【双倍每架2万1600金币】",
  );
  assert.equal(
    formatFlowerRackOptionLabel(301722, "丹青瓷瓶：轻紫大花葱 + 蓝叶苏铁 + 粉鹤芋 (301722)", 1100, 26400),
    "丹青瓷瓶：轻紫大花葱 + 蓝叶苏铁 + 粉鹤芋【双倍每架2万6400金币】",
  );
});

test("retained flower rack option displays material names first and keeps its selected artId", () => {
  const targetArt = {
    artId: 305101,
    salePrice: 200,
    rackGold: 4800,
    recipe: {
      materials: [
        { kind: "vase", itemName: "青瓷瓶", needPerArt: 1 },
        { kind: "flower", itemName: "红玫瑰", needPerArt: 1 },
        { kind: "flower", itemName: "黄百合", needPerArt: 2 },
      ],
    },
  };
  const retained = buildRetainedFlowerRackOption(targetArt, 305101);
  assert.equal(retained.artId, 305101);
  assert.equal(retained.label, "青瓷瓶+红玫瑰+黄百合x2【双倍每架4800金币】");
  assert.equal(retained.description, "上次选择，不在当前金币 Top 5 中");
  assert.equal(buildRetainedFlowerRackOption(targetArt, 305102), null);
});

test("missing name data degrades honestly instead of showing a bare number as the name", () => {
  const fallback = "名称未收录（编号 301006）【无金币售价】";
  assert.equal(formatFlowerRackOptionLabel(301006, "301006", null, null), fallback);
  assert.equal(formatFlowerRackOptionLabel(301006, "301006(301006)", null, null), fallback);
  assert.equal(formatFlowerRackOptionLabel(301006, "0", null, null), fallback);
  assert.equal(formatFlowerRackOptionLabel(301006, "301006(上次选择)", null, null), fallback);
  assert.equal(
    formatFlowerRackOptionLabel(301006, "301006【双倍每架1万9200金币】(天青瓶+待定+红玫瑰)", 3600, 19200),
    "名称未收录（编号 301006）【双倍每架1万9200金币】",
  );
  assert.equal(
    formatFlowerRackOptionLabel(301006, "301006【双倍每架1万9200金币】", 3600, 19200),
    "名称未收录（编号 301006）【双倍每架1万9200金币】",
  );
  assert.equal(
    formatFlowerRackOptionLabel(301006, "301006(物品-5001+花-123)", 3600, 19200),
    "名称未收录（编号 301006）【双倍每架1万9200金币】",
  );
  const placeholderOnly = buildRetainedFlowerRackOption({
    artId: 305101,
    salePrice: 200,
    rackGold: 4800,
    recipe: {
      materials: [
        { kind: "vase", itemName: "物品-5001", needPerArt: 1 },
        { kind: "flower", itemName: "花-123", needPerArt: 1 },
      ],
    },
  }, 305101);
  assert.equal(placeholderOnly.label, "名称未收录（编号 305101）【双倍每架4800金币】");
});

test("the web dropdown still saves the original numeric artId and reads it back from the profile", async () => {
  const [cards, handler] = await Promise.all([
    readFile("work/system/public/queue-dashboard-cards-secondary.js", "utf8"),
    readFile("work/system/public/app-settings-change-handler.js", "utf8"),
  ]);
  assert.match(cards, /value: option\?\.artId == null \? "" : String\(option\.artId\)/);
  assert.match(cards, /setTextIfChanged\(node, option\.label\)/);
  assert.match(
    handler,
    /const flowerRackTargetArtId = event\.target\.value \? Number\(event\.target\.value\) : null;/,
  );
  assert.match(handler, /updateProfileSettings\(\s*\{\s*flowerRackTargetArtId\s*\}/s);
});
