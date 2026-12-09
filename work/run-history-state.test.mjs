// DI-4a 运行历史专项用例：`runHistory` 由 automationState 持有，本次进程只创建一次。
//
// 这个状态和前面几批不一样的地方：它没有落盘读回（重启就是空历史），
// 但它**被写进状态文档**（order-status.json / HTML / MD 的「本次启动记录」表格）。
// 所以用例要守住三件事：① 写入确实落在注入的那只历史上；② 它是每份 state 各一份，不是模块级单例；
// ③ 状态文档里拿到的是同一只对象（不是复制品），否则会出现「文档显示一份、逻辑里记另一份」。

import fs from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";

import { createAutomationState } from "./automation-state.mjs";
import { recordCustomerOrderCheck } from "./run-history.mjs";
import { writeOrderStatusDocument } from "./order-status-document.mjs";
import { logOrderStatusParsed } from "./order-status-log.mjs";

/** 记录写入动作的假 writeStatusArtifacts：不落盘，只回报成功。 */
function makeWriter() {
  const written = [];
  const writer = (artifacts) => {
    for (const artifact of artifacts) written.push(artifact.path);
    return artifacts.map((artifact) => ({ ok: true, path: artifact.path, attempts: 1 }));
  };
  return { written, writer };
}

/** 不落盘的假 fs：只吞掉 mkdirSync。 */
const FAKE_FS = { mkdirSync() {} };

/** 把状态文档写到 runtime/tmp 下面：绝不能让测试覆盖 outputs/ 里用户真实的文档。 */
function withStatusDocDirInTemp(fn) {
  const prevDir = process.env.STATUS_DOC_DIR;
  const prevJson = process.env.ORDER_STATUS_JSON_PATH;
  process.env.STATUS_DOC_DIR = "runtime/tmp/di4a-status-stub";
  process.env.ORDER_STATUS_JSON_PATH = "runtime/tmp/di4a-status-stub/order-status.json";
  try {
    return fn();
  } finally {
    if (prevDir === undefined) delete process.env.STATUS_DOC_DIR; else process.env.STATUS_DOC_DIR = prevDir;
    if (prevJson === undefined) delete process.env.ORDER_STATUS_JSON_PATH; else process.env.ORDER_STATUS_JSON_PATH = prevJson;
  }
}
/** 一只最小的订单状态，够文案层取字段即可。 */
function makeOrderStatus() {
  return { satin: null, decorate: null, customer: { total: 0 }, palace: null, ordinary: { orders: [] } };
}

test("runHistory: a check written through the injected history increments the shared counter", () => {
  const state = createAutomationState();
  const before = state.runHistory.customerOrderChecks.length;

  recordCustomerOrderCheck(state.runHistory, { cycle: 1, customerStatus: { total: 0 }, actions: [] });
  recordCustomerOrderCheck(state.runHistory, { cycle: 2, customerStatus: { total: 0 }, actions: [] });

  assert.equal(state.runHistory.customerOrderChecks.length, before + 2);
  assert.equal(state.runHistory.customerOrderCheckSeq, 2, "序号必须接着递增，说明用的是同一只历史");
  assert.equal(state.runHistory.customerOrderChecks.at(-1).cycle, 2);
});

test("runHistory: the check list stays capped at 200 entries", () => {
  const state = createAutomationState();
  for (let i = 0; i < 205; i += 1) {
    recordCustomerOrderCheck(state.runHistory, { cycle: i, customerStatus: { total: 0 }, actions: [] });
  }
  // 上限 200 是既有行为（pushCapped 的默认值），搬家不许把它改掉。
  assert.equal(state.runHistory.customerOrderChecks.length, 200);
  assert.equal(state.runHistory.customerOrderCheckSeq, 205, "序号是累计值，不受上限影响");
});

test("runHistory: two states do not share history, its arrays, or the start time", () => {
  const first = createAutomationState();
  const second = createAutomationState();

  recordCustomerOrderCheck(first.runHistory, { cycle: 1, customerStatus: { total: 0 }, actions: [] });

  assert.notEqual(first.runHistory, second.runHistory);
  assert.notEqual(first.runHistory.customerOrderChecks, second.runHistory.customerOrderChecks);
  assert.notEqual(first.runHistory.customerOrderSubmissions, second.runHistory.customerOrderSubmissions);
  assert.equal(second.runHistory.customerOrderChecks.length, 0, "另一份状态必须看不到这一份写入的记录");
  assert.equal(second.runHistory.customerOrderCheckSeq, 0);
});

test("runHistory: the status document receives the very same object, not a copy", () => {
  // 本批最关键的一条：要落盘的那份 payload 里必须是同一只历史对象。
  const state = createAutomationState();
  recordCustomerOrderCheck(state.runHistory, { cycle: 7, customerStatus: { total: 0 }, actions: [] });
  const { writer, written } = makeWriter();

  const document = writeOrderStatusDocument(makeOrderStatus(), {
    runHistory: state.runHistory,
    writeStatusArtifacts: writer,
    fsModule: FAKE_FS,
    env: { STATUS_DOC_DIR: "runtime/tmp/di4a-status-stub", ORDER_STATUS_JSON_PATH: "runtime/tmp/di4a-status-stub/order-status.json" },
    warn: () => {},
    log: () => {},
  });

  assert.strictEqual(document.payload.runHistory, state.runHistory);
  assert.equal(document.payload.runHistory.customerOrderChecks.at(-1).cycle, 7);
  assert.equal(written.length, 1, "应当恰好写一个产物（这里只计数，没有真落盘）");
});

test("runHistory: logOrderStatusParsed reads it from the injected state exactly once", () => {
  let reads = 0;
  const state = createAutomationState();
  const spyState = {
    get runHistory() { reads += 1; return state.runHistory; },
  };

  withStatusDocDirInTemp(() => logOrderStatusParsed({}, { cycle: 1 }, spyState));

  assert.equal(reads, 1, "logOrderStatusParsed 必须从 state 读一次 runHistory");
});

test("runHistory: a missing state throws before anything is written", () => {
  const dir = "runtime/tmp/di4a-status-stub";
  const countFiles = () => (fs.existsSync(dir) ? fs.readdirSync(dir).length : 0);
  const beforeCount = countFiles();
  let error = null;
  try {
    withStatusDocDirInTemp(() => logOrderStatusParsed({}, { cycle: 1 }, undefined));
  } catch (caught) {
    error = caught;
  }
  assert.ok(error instanceof TypeError, "漏传 state 必须当场 TypeError，实际：" + error);
  assert.equal(countFiles(), beforeCount, "抛错必须发生在写文档之前，目录里不该多出文件");
});
