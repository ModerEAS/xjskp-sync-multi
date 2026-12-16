// 队列卡片注册表门禁：登记合法性、唯一性、装配顺序、尺寸标记、头/身/尾结构、补丁只拿自己那份数据。
import assert from "node:assert/strict";
import test from "node:test";
import { FakeDocument } from "./fixtures/queue-dashboard-test-fixture.mjs";
import {
  COMMON_CARDS,
  SECONDARY_CARDS,
  createQueueCards,
  defineQueueCard,
  patchQueueCards,
} from "./system/public/queue-card-registry.js";

const SIZES = ["md", "lg", "full"];

test("注册表里的每条登记都合法，key 与数据键不重复", () => {
  for (const [tab, cards] of [["common", COMMON_CARDS], ["secondary", SECONDARY_CARDS]]) {
    const keys = new Set();
    const dataKeys = new Set();
    for (const card of cards) {
      assert.equal(card.tab, tab, `${card.key} 的页签应为 ${tab}`);
      assert.ok(card.key, "key 必填");
      assert.ok(card.title, `${card.key} 缺标题`);
      assert.ok(card.data, `${card.key} 缺数据键`);
      assert.ok(SIZES.includes(card.size), `${card.key} 的尺寸 ${card.size} 不合法`);
      assert.equal(typeof card.build, "function", `${card.key} 缺 build`);
      assert.equal(typeof card.patch, "function", `${card.key} 缺 patch`);
      assert.ok(!keys.has(card.key), `key 重复：${card.key}`);
      assert.ok(!dataKeys.has(card.data), `数据键重复：${card.data}`);
      keys.add(card.key);
      dataKeys.add(card.data);
    }
  }
});

test("defineQueueCard 拒绝缺字段、未知页签、未知尺寸", () => {
  const build = () => ({});
  const patch = () => {};
  const base = { key: "x", data: "x", title: "X", tab: "common", build, patch };
  assert.equal(defineQueueCard(base).size, "md", "不写尺寸时默认 md");
  assert.throws(() => defineQueueCard({ ...base, key: "" }), /key/);
  assert.throws(() => defineQueueCard({ ...base, title: "" }), /title/);
  assert.throws(() => defineQueueCard({ ...base, tab: "nope" }), /页签/);
  assert.throws(() => defineQueueCard({ ...base, size: "xl" }), /尺寸/);
  assert.throws(() => defineQueueCard({ ...base, build: null }), /build/);
  assert.throws(() => defineQueueCard({ ...base, patch: null }), /patch/);
});

test("createQueueCards 按登记顺序建卡，并标上 key 与尺寸", () => {
  const document = new FakeDocument();
  const records = createQueueCards(COMMON_CARDS, document, { materialShopCostOptions: [] });
  const roots = Object.values(records).map((record) => record.root);
  assert.deepEqual(Object.keys(records), COMMON_CARDS.map((card) => card.data));
  assert.deepEqual(roots.map((node) => node.getAttribute("data-queue-card")), COMMON_CARDS.map((card) => card.key));
  assert.deepEqual(roots.map((node) => node.getAttribute("data-card-size")), COMMON_CARDS.map((card) => card.size));
});

test("每张卡都是头、身、尾三段：内容在身里，状态与规则在尾里", () => {
  const document = new FakeDocument();
  const records = { ...createQueueCards(COMMON_CARDS, document, {}), ...createQueueCards(SECONDARY_CARDS, document, {}) };
  for (const record of Object.values(records)) {
    assert.equal(record.header.parentNode, record.root);
    assert.equal(record.body.parentNode, record.root);
    assert.equal(record.header.getAttribute("data-card-part"), "head");
    assert.equal(record.body.getAttribute("data-card-part"), "body");
    assert.equal(record.root.children[0], record.header);
    assert.equal(record.root.children[1], record.body);
    assert.equal(record.root.children.at(-1), record.footer ?? record.body);
    // 标题在头里；身的第一个子块是卡片自己放的内容（指标或开关），不是标题。
    assert.equal(record.header.children[0], record.heading);
    assert.notEqual(record.body.children[0], record.heading);
  }
});

test("patchQueueCards 只把各自那份数据交给 patch，数据缺失时给空对象", () => {
  const document = new FakeDocument();
  const calls = [];
  const definitions = [
    defineQueueCard({
      key: "a",
      data: "a",
      title: "A",
      tab: "common",
      build: (doc, card) => ({ root: doc.createElement("div"), key: card.key }),
      patch: (record, view) => calls.push([record.key, view]),
    }),
  ];
  const records = createQueueCards(definitions, document, {});
  patchQueueCards(definitions, records, { a: { x: 1 }, b: { y: 2 } }, document, {});
  patchQueueCards(definitions, records, {}, document, {});
  assert.deepEqual(calls, [["a", { x: 1 }], ["a", {}]]);
});

test("用户定过的占格决定不变：丝绸建材、材料商城只占 1 格，花架金币占 2 格", () => {
  const sizeOf = (cards, key) => cards.find((card) => card.key === key)?.size;
  assert.equal(sizeOf(COMMON_CARDS, "satin-material"), "md");
  assert.equal(sizeOf(SECONDARY_CARDS, "material-shop"), "md");
  assert.equal(sizeOf(SECONDARY_CARDS, "flower-rack"), "lg");
});
