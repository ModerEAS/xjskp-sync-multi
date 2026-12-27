import test from "node:test";
import assert from "node:assert/strict";

import { buildActionLogView, createActionLogRenderer } from "./system/public/action-log-view.js";

const NODE_IDS = [
  "actionLogPanel",
  "actionLogCount",
  "actionLogUpdatedAt",
  "actionLogToggleChecks",
  "actionLogEmpty",
  "actionLogError",
  "actionLogLoading",
  "actionLogList",
];

const GENERATED_AT = new Date(2026, 11, 7, 21, 33, 14).toISOString();

function entry(overrides = {}) {
  return {
    key: "harvest#12",
    file: "auto-plant-20261207-212000.log",
    index: 12,
    cycle: 6,
    at: new Date(2026, 11, 7, 21, 33, 14).toISOString(),
    atText: "2026-12-07 21:33:14",
    timeText: "21:33:14",
    kind: "harvest",
    kindText: "收获",
    label: "收获成熟花朵 4 朵",
    target: "",
    status: "ok",
    statusText: "成功",
    check: false,
    effects: [],
    effectsText: "经验 +8208",
    error: null,
    raw: "{\n  \"step\": \"harvestMature\"\n}",
    ...overrides,
  };
}

test("buildActionLogView hides folded check rows unless checks are included", () => {
  const entries = [
    entry({ key: "a", label: "收获成熟花朵 4 朵" }),
    entry({ key: "b", check: true, status: "skipped", kindText: "检查", label: "本轮没有空地需要种植", effectsText: "" }),
  ];

  const withoutChecks = buildActionLogView({ profileId: "p1", entries, generatedAt: GENERATED_AT });
  assert.deepEqual(withoutChecks.rows.map((row) => row.key), ["a"]);

  const withChecks = buildActionLogView({ profileId: "p1", entries, includeChecks: true, generatedAt: GENERATED_AT });
  assert.deepEqual(withChecks.rows.map((row) => row.key), ["a", "b"]);
  assert.equal(withChecks.toggleChecked, true);
});

test("rows carry every field needed to render one human log line", () => {
  const view = buildActionLogView({ profileId: "p1", entries: [entry()], generatedAt: GENERATED_AT });
  const [row] = view.rows;

  assert.equal(row.timeText, "2026-12-07 21:33:14");
  assert.equal(row.cycleText, "第 6 轮");
  assert.equal(row.kindText, "收获");
  assert.equal(row.label, "收获成熟花朵 4 朵");
  assert.equal(row.effectText, "经验 +8208");
  assert.equal(row.status, "ok");
  assert.equal(row.statusText, "成功");
  assert.equal(row.check, false);
  assert.match(row.rawText, /harvestMature/);
  assert.equal(view.updatedAtText, "2026-12-07 21:33:14");
});

test("cross-day rows keep their own date instead of sharing a bare time", () => {
  const view = buildActionLogView({
    profileId: "p1",
    entries: [
      entry({ key: "late", atText: "2026-12-24 23:59:59", timeText: "23:59:59" }),
      entry({ key: "early", atText: "2026-12-25 00:00:05", timeText: "00:00:05" }),
    ],
    generatedAt: new Date(2026, 11, 25, 0, 1, 0).toISOString(),
  });

  assert.deepEqual(view.rows.map((row) => row.timeText), [
    "2026-12-24 23:59:59",
    "2026-12-25 00:00:05",
  ]);
  assert.equal(view.updatedAtText, "2026-12-25 00:01:00");
});

test("rows without atText fall back to the legacy time field and missing times stay as a dash", () => {
  const view = buildActionLogView({
    profileId: "p1",
    entries: [
      entry({ key: "legacy", atText: undefined, timeText: "21:33:14" }),
      entry({ key: "missing", atText: undefined, timeText: "" }),
    ],
    generatedAt: GENERATED_AT,
  });

  assert.deepEqual(view.rows.map((row) => row.timeText), ["21:33:14", "-"]);
  assert.equal(buildActionLogView({ profileId: "p1", entries: [], generatedAt: "bad" }).updatedAtText, "-");
});

test("count text explains truncation and empty states stay actionable", () => {
  const truncated = buildActionLogView({
    profileId: "p1",
    entries: [entry()],
    totalEntries: 512,
    limit: 1,
    truncated: true,
    generatedAt: GENERATED_AT,
  });
  assert.match(truncated.countText, /显示最近 1 条（本次扫描到 512 条）/);

  const normal = buildActionLogView({ profileId: "p1", entries: [entry()], totalEntries: 1, generatedAt: GENERATED_AT });
  assert.equal(normal.countText, "共 1 条");

  const emptyFolded = buildActionLogView({ profileId: "p1", entries: [], generatedAt: GENERATED_AT });
  assert.equal(emptyFolded.emptyVisible, true);
  assert.match(emptyFolded.emptyText, /包含检查\/跳过/);

  const emptyAll = buildActionLogView({ profileId: "p1", entries: [], includeChecks: true, generatedAt: GENERATED_AT });
  assert.match(emptyAll.emptyText, /还没有可显示的动作记录/);

  const noProfile = buildActionLogView({ entries: [], generatedAt: GENERATED_AT });
  assert.match(noProfile.emptyText, /选择一个账号/);

  const failed = buildActionLogView({ profileId: "p1", entries: [], error: "读取日志失败", generatedAt: GENERATED_AT });
  assert.equal(failed.errorVisible, true);
  assert.equal(failed.emptyVisible, false);
});

test("loading only hides the row list when it is still empty", () => {
  const emptyLoading = buildActionLogView({ profileId: "p1", entries: [], loading: true, generatedAt: GENERATED_AT });
  assert.equal(emptyLoading.loadingVisible, true);
  assert.equal(emptyLoading.emptyVisible, false);

  const filledLoading = buildActionLogView({ profileId: "p1", entries: [entry()], loading: true, generatedAt: GENERATED_AT });
  assert.equal(filledLoading.loadingVisible, false);
});

test("renderer paints rows as expandable details and keeps status attributes", () => {
  const fixture = createFixture();
  const renderer = createActionLogRenderer(fixture.getNode);
  renderer.render(buildActionLogView({ profileId: "p1", entries: [entry()], generatedAt: GENERATED_AT }));

  const rows = fixture.nodes.actionLogList.children;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].tagName, "DETAILS");
  assert.equal(rows[0].getAttribute("data-status"), "ok");
  assert.equal(rows[0].getAttribute("data-check"), "0");
  const summary = rows[0].children[0];
  assert.equal(summary.tagName, "SUMMARY");
  assert.deepEqual(summary.children.map((node) => node.textContent), [
    "2026-12-07 21:33:14",
    "第 6 轮",
    "收获",
    "收获成熟花朵 4 朵",
    "→ 经验 +8208",
    "成功",
  ]);
  assert.equal(rows[0].children[1].tagName, "PRE");
  assert.match(rows[0].children[1].textContent, /harvestMature/);
});

test("re-rendering the same snapshot writes nothing", () => {
  const fixture = createFixture();
  const renderer = createActionLogRenderer(fixture.getNode);
  const view = buildActionLogView({ profileId: "p1", entries: [entry()], generatedAt: GENERATED_AT });
  renderer.render(view);
  fixture.clearWrites();

  renderer.render(view);

  assert.deepEqual(fixture.writes, []);
  assert.deepEqual(fixture.structuralWrites, []);
});

test("a new log line is prepended and existing rows keep their DOM identity", () => {
  const fixture = createFixture();
  const renderer = createActionLogRenderer(fixture.getNode);
  renderer.render(buildActionLogView({ profileId: "p1", entries: [entry({ key: "old" })], generatedAt: GENERATED_AT }));
  const oldRow = fixture.nodes.actionLogList.children[0];
  fixture.clearWrites();

  renderer.render(buildActionLogView({
    profileId: "p1",
    entries: [entry({ key: "new", label: "领取福利宝箱", kindText: "福利宝箱", effectsText: "无可见资源变化" }), entry({ key: "old" })],
    generatedAt: GENERATED_AT,
  }));

  const rows = fixture.nodes.actionLogList.children;
  assert.equal(rows.length, 2);
  assert.equal(rows[0].getAttribute("data-status"), "ok");
  assert.equal(rows[0].children[0].children[3].textContent, "领取福利宝箱");
  assert.strictEqual(rows[1], oldRow, "existing row must be reused");
  const listInserts = fixture.structuralWrites.filter(
    (write) => write.kind === "insert" && write.parent === fixture.nodes.actionLogList,
  );
  assert.equal(listInserts.length, 1, "only the new row may be inserted into the list");
});

test("removing an entry drops only that row and toggling checks re-renders the list", () => {
  const fixture = createFixture();
  const renderer = createActionLogRenderer(fixture.getNode);
  const full = [
    entry({ key: "a" }),
    entry({ key: "b", check: true, status: "skipped", kindText: "检查", label: "本轮没有空地需要种植", effectsText: "" }),
  ];
  renderer.render(buildActionLogView({ profileId: "p1", entries: full, includeChecks: true, generatedAt: GENERATED_AT }));
  assert.equal(fixture.nodes.actionLogList.children.length, 2);

  renderer.render(buildActionLogView({ profileId: "p1", entries: full, includeChecks: false, generatedAt: GENERATED_AT }));
  const rows = fixture.nodes.actionLogList.children;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].children[0].children[3].textContent, "收获成熟花朵 4 朵");
  assert.equal(fixture.nodes.actionLogEmpty.hidden, true);
  assert.equal(fixture.nodes.actionLogCount.textContent, "共 1 条");
});

test("renderer avoids innerHTML and keeps the raw JSON behind the expandable node", async () => {
  const source = await import("node:fs/promises").then((module) => module.readFile(
    new URL("./system/public/action-log-view.js", import.meta.url),
    "utf8",
  ));
  assert.doesNotMatch(source, /innerHTML/);
  assert.match(source, /createElement\("details"\)/);
});

function createFixture() {
  const document = new FakeDocument();
  const nodes = {};
  for (const id of NODE_IDS) {
    nodes[id] = document.createElement("div");
    nodes[id].id = id;
  }
  const getNode = (id) => nodes[id];
  return {
    nodes,
    getNode,
    writes: document.writes,
    structuralWrites: document.structuralWrites,
    clearWrites() {
      document.writes.length = 0;
      document.structuralWrites.length = 0;
    },
  };
}

class FakeDocument {
  constructor() {
    this.writes = [];
    this.structuralWrites = [];
  }

  createElement(tagName) {
    return new FakeElement(tagName, this);
  }
}

class FakeElement {
  constructor(tagName, ownerDocument) {
    this.tagName = tagName.toUpperCase();
    this.ownerDocument = ownerDocument;
    this.id = "";
    this.className = "";
    this.parentNode = null;
    this.children = [];
    this.attributes = new Map();
    this.classes = new Set();
    this._textContent = "";
    this._hidden = false;
    this._checked = false;
    this.classList = {
      contains: (name) => this.classes.has(name),
      add: (...names) => {
        for (const name of names) this.classes.add(name);
      },
      remove: (...names) => {
        for (const name of names) this.classes.delete(name);
      },
      toggle: (name, enabled) => {
        if (enabled) this.classes.add(name);
        else this.classes.delete(name);
        this.ownerDocument.writes.push({ node: this, kind: "class-toggle", name, value: Boolean(enabled) });
      },
    };
  }

  get firstChild() {
    return this.children[0] || null;
  }

  get nextSibling() {
    const parent = this.parentNode;
    if (!parent) return null;
    return parent.children[parent.children.indexOf(this) + 1] || null;
  }

  get textContent() {
    return this._textContent;
  }

  set textContent(value) {
    this._textContent = String(value);
    this.ownerDocument.writes.push({ node: this, kind: "property", name: "textContent", value: String(value) });
  }

  get hidden() {
    return this._hidden;
  }

  set hidden(value) {
    this._hidden = Boolean(value);
    this.ownerDocument.writes.push({ node: this, kind: "property", name: "hidden", value: Boolean(value) });
  }

  get checked() {
    return this._checked;
  }

  set checked(value) {
    this._checked = Boolean(value);
    this.ownerDocument.writes.push({ node: this, kind: "property", name: "checked", value: Boolean(value) });
  }

  set innerHTML(_value) {
    throw new Error("操作日志面板不允许使用 innerHTML");
  }

  append(...nodes) {
    for (const node of nodes) this.insertBefore(node, null);
  }

  insertBefore(node, referenceNode) {
    if (node.parentNode) node.parentNode.removeChild(node);
    const index = referenceNode == null ? this.children.length : this.children.indexOf(referenceNode);
    assert.ok(index >= 0, "reference node must be a child");
    this.children.splice(index, 0, node);
    node.parentNode = this;
    this.ownerDocument.structuralWrites.push({ kind: "insert", parent: this, node });
    return node;
  }

  removeChild(node) {
    const index = this.children.indexOf(node);
    assert.ok(index >= 0, "removed node must be a child");
    this.children.splice(index, 1);
    node.parentNode = null;
    this.ownerDocument.structuralWrites.push({ kind: "remove", parent: this, node });
    return node;
  }

  remove() {
    if (this.parentNode) this.parentNode.removeChild(this);
  }

  getAttribute(name) {
    return this.attributes.has(name) ? this.attributes.get(name) : null;
  }

  setAttribute(name, value) {
    const normalized = String(value);
    this.attributes.set(name, normalized);
    this.ownerDocument.writes.push({ node: this, kind: "attribute-set", name, value: normalized });
  }

  removeAttribute(name) {
    this.attributes.delete(name);
    this.ownerDocument.writes.push({ node: this, kind: "attribute-remove", name });
  }
}
