
// DI-6 专项：状态文档线的「状态注入」与「缓存共用」。
//
// 这批搬走的是四种状态，它们的共同点是**跨轮存活**：
//   · statusDocumentContextCache —— 上一轮文档上下文（5 分钟 TTL），丢了就表现为
//     「每轮都把 lastActionWaterDropFlow / statusMode 判成不知道」，图表上会看不到连续的变化；
//   · lastGardenArtifactCompletion —— 上次落盘完成度，写端在状态文档线、读端在 emitAutomationReady；
//   · lastFmlLandScanAttemptAtMs —— 上次公会土地扫描时间，写端在土地线、读端在状态文档线；
//   · lastOnlineHeartTickAttemptAtMs —— 上次在线心跳时间，读写都在心跳线。
//
// 本文件只测「注入这件事做对了没有」：传一份 state 能跑、漏传当场 TypeError、
// 两份 state 互不可见、同一份 state 的缓存确实被复用。文档内容是否一字不差，
// 由搬批时的「前后逐字节比对」取证（见 docs/specs/2026-12-09-dryrun-state-di/notes.md §23）。

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { createAutomationState } from "./automation-state.mjs";
import { createRequestQueue, runWithRequestQueue } from "./request-queue.mjs";
import { ITEM_IDS } from "./garden-state.mjs";
import { makeLandEntries, makeSync } from "./fixtures/cycle-test-helpers.mjs";
/** 把状态文档输出固定到指定目录：绝不能让测试覆盖 outputs/ 里用户真实的文档。 */
async function withFixedStatusDir(dir, fn) {
  const keys = ["STATUS_DOC_DIR", "STATUS_HTML_PATH", "STATUS_MD_PATH", "STATUS_JSON_PATH"];
  const prev = {};
  for (const k of keys) prev[k] = process.env[k];
  process.env.STATUS_DOC_DIR = dir;
  delete process.env.STATUS_HTML_PATH;
  delete process.env.STATUS_MD_PATH;
  delete process.env.STATUS_JSON_PATH;
  try {
    return await fn();
  } finally {
    for (const k of keys) {
      if (prev[k] === undefined) delete process.env[k];
      else process.env[k] = prev[k];
    }
  }
}
import {
  clearStatusDocumentContextCache,
  readStatusDocumentContext,
  rememberStatusDocumentContext,
  writeStatusDocuments,
} from "./status-document-store.mjs";

/** 一份够用的同步包：16 块地、100 个水滴。 */
function buildSync() {
  const sync = makeSync(Object.fromEntries(makeLandEntries(1001, 16, {})), 100);
  sync.$usrTot.data.bag[ITEM_IDS.WATER_DROP] = 7;
  return sync;
}

const NOW = 1_800_000_000_000;

test("五个字段都在工厂里，且每份 state 各拿各的", () => {
  const first = createAutomationState();
  const second = createAutomationState();

  assert.ok(first.statusDocumentContextCache instanceof Map, "上一轮上下文缓存必须是 Map");
  assert.equal(first.statusDocumentContextCache.size, 0, "新状态的缓存必须是空的");
  assert.notEqual(first.statusDocumentContextCache, second.statusDocumentContextCache, "两份状态不能共用同一只 Map");
  assert.equal(first.lastGardenArtifactCompletion, null);
  assert.equal(first.activeAutomationModuleHealth, null);
  assert.equal(first.lastOnlineHeartTickAttemptAtMs, 0, "0 表示本进程还没打过心跳");
  assert.equal(first.lastFmlLandScanAttemptAtMs, 0, "0 表示本进程还没扫过公会土地");
});

test("漏传 state 必须当场 TypeError（不许悄悄新建一份）", () => {
  // 注意：writeStatusDocuments 是同步函数（返回对象、不是 Promise），所以这里必须用 assert.throws。
  // 用 assert.rejects 包它的话，同步抛出的错误会直接逃出断言，测出来的红是「断言用错」而不是「代码错」。
  assert.throws(
    () => writeStatusDocuments(buildSync(), { nowMs: NOW, log: false }),
    (err) => err instanceof TypeError,
    "状态文档线漏传 state 必须抛 TypeError",
  );
  assert.throws(
    () => readStatusDocumentContext("runtime/tmp/di6-missing-state.json"),
    (err) => err instanceof TypeError,
    "读上一轮上下文漏传 state 必须抛 TypeError",
  );
  assert.throws(
    () => rememberStatusDocumentContext("runtime/tmp/di6-missing-state.json", {}),
    (err) => err instanceof TypeError,
    "记住本轮上下文漏传 state 必须抛 TypeError",
  );
  assert.throws(
    () => clearStatusDocumentContextCache(null),
    (err) => err instanceof TypeError,
    "清缓存漏传 state 必须抛 TypeError",
  );
});

test("两份 state 的上一轮上下文互不可见（缓存不是模块级的）", () => {
  const first = createAutomationState();
  const second = createAutomationState();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "di6-cache-isolation-"));
  const jsonPath = path.join(dir, "garden-status.json");
  try {
    rememberStatusDocumentContext(jsonPath, {
      updatedAt: "2027-01-01 00:00:00",
      statusMode: "cycle-action",
      land: { total: 16, rows: [] },
    }, first);

    assert.equal(first.statusDocumentContextCache.size, 1, "写进去的那份 state 必须能看到缓存");
    assert.equal(second.statusDocumentContextCache.size, 0, "另一份 state 必须完全看不到");
    assert.equal(readStatusDocumentContext(jsonPath, second), null, "另一份 state 读回来必须是空");

    clearStatusDocumentContextCache(jsonPath, first);
    assert.equal(first.statusDocumentContextCache.size, 0, "清掉之后就没了");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("同一份 state 连写两轮：第二轮能读到第一轮写下的上一轮上下文", async () => {
  const state = createAutomationState();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "di6-cache-reuse-"));
  try {
    const first = await withFixedStatusDir(dir, () => writeStatusDocuments(buildSync(), {
      step: "di6RoundOne", cycle: 1, nowMs: NOW, log: false,
    }, state));
    assert.ok(first.artifactCompletion.complete, "第一轮必须落盘成功，否则缓存不会回填");
    assert.equal(state.statusDocumentContextCache.size, 1, "第一轮落盘后缓存必须回填 1 条");

    const beforeFlow = readStatusDocumentContext(path.join(dir, "garden-status.json"), state);
    assert.ok(beforeFlow, "第二轮开始前必须能读到上一轮上下文");
    assert.equal(beforeFlow.statusMode, "cycle-action", "上一轮的 statusMode 必须带回来");

    const second = await withFixedStatusDir(dir, () => writeStatusDocuments(buildSync(), {
      step: "di6RoundTwo", cycle: 2, nowMs: NOW + 60000, statusMode: "loop-refresh", log: false,
    }, state));
    assert.ok(second.artifactCompletion.complete, "第二轮也必须落盘成功");
    assert.equal(state.statusDocumentContextCache.size, 1, "同一路径只该有 1 条缓存，不许越写越多");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("反证：换一份 state 就真的读不到上一轮上下文（证明缓存不是摆设）", async () => {
  const writer = createAutomationState();
  const reader = createAutomationState();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "di6-cache-counterproof-"));
  try {
    await withFixedStatusDir(dir, () => writeStatusDocuments(buildSync(), {
      step: "di6Writer", cycle: 1, nowMs: NOW, log: false,
    }, writer));
    assert.equal(writer.statusDocumentContextCache.size, 1, "写端缓存必须有 1 条");

    // 换一份 state、且把磁盘上的文档也删掉：这样读端完全无路可走，必须是 null。
    // 这条是上一条的反证 —— 否则「第二轮读到了」也可能只是巧合。
    fs.rmSync(path.join(dir, "garden-status.json"), { force: true });
    assert.equal(readStatusDocumentContext(path.join(dir, "garden-status.json"), reader), null, "换一份 state 且盘上无文件时必须是 null");
    assert.equal(reader.statusDocumentContextCache.size, 0, "读端不许偷偷共享写端的缓存");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("RQ-3：状态 JSON 带 requestQueue 快照（未激活队列时为 null）", async () => {
  const state = createAutomationState();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rq3-status-doc-"));
  const jsonPath = path.join(dir, "garden-status.json");
  try {
    await withFixedStatusDir(dir, () => writeStatusDocuments(buildSync(), {
      step: "rq3NoQueue", cycle: 1, nowMs: NOW, log: false,
    }, state));
    const plain = JSON.parse(fs.readFileSync(jsonPath, "utf8"));
    assert.equal(plain.requestQueue, null);

    const queue = createRequestQueue({ send: async () => ({ ok: true }) });
    await runWithRequestQueue(queue, async () => {
      queue.beginCycle();
      await queue.send("gs.a.enter", {});
      await queue.send("gs.b.enter", {});
      await withFixedStatusDir(dir, () => writeStatusDocuments(buildSync(), {
        step: "rq3WithQueue", cycle: 2, nowMs: NOW + 1000, log: false,
      }, state));
    });
    const withQueue = JSON.parse(fs.readFileSync(jsonPath, "utf8"));
    assert.equal(withQueue.requestQueue.minIntervalMs, 0);
    assert.equal(withQueue.requestQueue.maxRequestsPerCycle, 0);
    assert.equal(withQueue.requestQueue.cycleSentCount, 2);
    assert.equal(withQueue.requestQueue.totalSentCount, 2);
    assert.equal(withQueue.requestQueue.cycleIfacesCount, 2);
    assert.equal(withQueue.requestQueue.lastRecords.length, 2);
    assert.equal(withQueue.requestQueue.lastRecords[0].iface, "gs.a.enter");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("Batch 4：状态 JSON 带 recentActions（最近动作流水）", async () => {
  const state = createAutomationState();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "action-ledger-status-"));
  try {
    state.actionLedger.record({ at: NOW, ok: true, cycle: 3, feature: "benefitBox", kind: "benefit-box", iface: "gs.benefitBox.draw" });
    state.actionLedger.record({ at: NOW + 1, ok: false, cycle: 3, feature: "dailyTask", kind: "daily-task", iface: "gs.taskDaily.recv", message: "rejected" });
    await withFixedStatusDir(dir, () => writeStatusDocuments(buildSync(), {
      step: "ledger", cycle: 3, nowMs: NOW, log: false,
    }, state));
    const status = JSON.parse(fs.readFileSync(path.join(dir, "garden-status.json"), "utf8"));
    assert.equal(status.recentActions.length, 2);
    assert.equal(status.recentActions[0].ok, true);
    assert.equal(status.recentActions[0].feature, "benefitBox");
    assert.equal(status.recentActions[1].message, "rejected");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
