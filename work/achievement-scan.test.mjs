// AUTO_ONLY=achievement-scan：成就只读探针聚焦测试（合成 simple fixture，不涉及真实账号）。
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

import {
  ACHIEVEMENT_SCAN_AUTO_ONLY,
  buildAchievementScanReport,
  createAchievementScanConfig,
  loadAchievementScanConfig,
  runAchievementOnlyScan,
} from "./achievement-scan.mjs";

const ROWS = [
  { id: 10001, type: 1, value: 3, rewards: [[21072, 1]] },
  { id: 20001, type: 1, value: 5, rewards: [[21066, 1]] },
  { id: 30001, type: 1008, value: 2, rewards: [[21070, 1]] },
  { id: -1, $classifications: [[1, 2, 3]] },
];
const config = createAchievementScanConfig(ROWS);
const syncWith = (progress, recvMap, extra = {}) => ({
  taskTot: { ach: { progress, recvMap, ...extra } },
  ...extra,
});

test("achievement-scan：字段缺失/结构非法/fail-closed unknown，不把缺失当已达成未领", () => {
  const missing = buildAchievementScanReport({}, config);
  assert.equal(missing.phase, "scan-blocked");
  assert.equal(missing.known, false);
  assert.equal(missing.eligibleCount, null);
  assert.deepEqual(missing.eligibleTaskIds, []);
  assert.ok(missing.reasons.includes("achievement-ledger-missing"));
  const invalidSync = buildAchievementScanReport(null, config);
  assert.equal(invalidSync.known, false);
  assert.ok(invalidSync.reasons.includes("sync-invalid"));
  const badProgress = buildAchievementScanReport(syncWith([], {}), config);
  assert.equal(badProgress.known, false);
  assert.equal(badProgress.eligibleCount, null);
  assert.deepEqual(badProgress.eligibleTaskIds, []);
  const badValue = buildAchievementScanReport(syncWith({ 1: "3", 2: 5, 3: 2 }, {}), config);
  assert.equal(badValue.known, false);
  const badRecv = buildAchievementScanReport(syncWith({ 1: 3, 2: 5, 3: 2 }, { 1: 2 }), config);
  assert.equal(badRecv.known, false);
  assert.ok(badRecv.reasons.includes("achievement-claimed-count-invalid"));
  const noConfig = buildAchievementScanReport(syncWith({ 1: 3, 2: 5, 3: 2 }, {}), null);
  assert.equal(noConfig.known, false);
  assert.ok(noConfig.reasons.includes("config-unavailable"));
});

test("achievement-scan：按客户端 taskTot.ach 契约读 progress/recvMap，只选已达阈值且未领的下一项", () => {
  const a = buildAchievementScanReport(syncWith({ 1: 3, 2: 4, 3: 5 }, { 1: 0, 2: 0, 3: 1 }), config);
  assert.equal(a.known, true);
  assert.equal(a.phase, "scan-observed");
  assert.equal(a.taskCount, 3);
  assert.equal(a.groupCount, 3);
  assert.equal(a.eligibleCount, 1);
  assert.deepEqual(a.eligibleTaskIds, [10001]);
  assert.equal(a.claimedTaskCount, 1);
  assert.equal(a.claimedGroupCount, 1);
  const b = buildAchievementScanReport(syncWith({ 1: 4, 2: 5, 3: 5 }, { 1: 1, 2: 0, 3: 1 }), config);
  assert.equal(b.known, true);
  assert.deepEqual(b.eligibleTaskIds, [20001]);
  const c = buildAchievementScanReport(syncWith({ 1: 3, 2: 4, 3: 5 }, { 1: 1, 2: 0, 3: 1 }), config);
  assert.equal(c.known, true);
  assert.equal(c.eligibleCount, 0);
  assert.deepEqual(c.eligibleTaskIds, []);
  const zero = buildAchievementScanReport(syncWith({}, {}), config);
  assert.equal(zero.known, true);
  assert.equal(zero.eligibleCount, 0);
});

test("achievement-scan：报告只含白名单 ID/计数/布尔/短码，不泄露无关原始字段", () => {
  const secret = syncWith({ 1: 3, 2: 5, 3: 5 }, { 1: 0, 2: 0, 3: 1 }, { nickname: "secret-nick", token: "secret-token" });
  const report = buildAchievementScanReport(secret, config);
  const text = JSON.stringify(report);
  assert.equal(text.includes("secret-nick"), false);
  assert.equal(text.includes("secret-token"), false);
  assert.equal(Object.hasOwn(report, "progress"), false);
  assert.equal(Object.hasOwn(report, "recvMap"), false);
  assert.equal(Object.hasOwn(report, "ach_hist"), false);
  assert.equal(Object.hasOwn(report, "uid"), false);
  assert.equal(report.requestAttempted, false);
  assert.equal(report.businessRequestCount, 0);
  assert.equal(report.claimRequestCount, 0);
  const allowed = new Set(["step","autoOnly","scanOnly","phase","reasons","syncValid","requestAttempted","loginRequestCount","readonlySyncRequestCount","businessRequestCount","claimRequestCount","configAvailable","ledgerPresent","known","taskCount","groupCount","progressKeyCount","recvMapKeyCount","claimedTaskCount","unclaimedTaskCount","claimedGroupCount","eligibleCount","eligibleTaskIds","excludedCount","excludedTaskIds","progressSeenGroupCount","recvMapSeenGroupCount"]);
  assert.deepEqual(Object.keys(report).filter((k) => !allowed.has(k)), []);
  const logged = [];
  const out = runAchievementOnlyScan({ syncValue: secret, config, log: (entry) => logged.push(entry) });
  assert.deepEqual(out, report);
  assert.equal(logged.length, 1);
  assert.deepEqual(logged[0], report);
});

test("achievement-scan：激活的 c_task_ach 解包为 17 个成就/17 组，且模块无请求/写状态源码", async () => {
  const real = loadAchievementScanConfig();
  assert.equal(real.available, true);
  assert.equal(real.taskCount, 17);
  assert.equal(real.groupCount, 17);
  const all = buildAchievementScanReport(syncWith(Object.fromEntries(real.groupIds.map((g) => [g, 9999])), {}), real);
  assert.equal(all.known, true);
  assert.equal(all.eligibleCount, 12);
  assert.equal(all.eligibleTaskIds.length, 12);
  assert.equal(all.excludedCount, 5);
  assert.deepEqual(all.excludedTaskIds, [40001, 100001, 140001, 150001, 160001]);
  assert.equal(all.eligibleTaskIds.some((id) => [40001, 100001, 140001, 150001, 160001].includes(id)), false);
  assert.equal(all.progressSeenGroupCount, 17);
  assert.equal(all.recvMapSeenGroupCount, 0);
  const source = fs.readFileSync(new URL("./achievement-scan.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(source, /requestSync|rawRequest|\.request\(|writeFileSync|writeFile\(|writeStatusDocuments|appendFileSync|fs\.promises\.write/);
  const auto = await import("./automation-settings-readers.mjs");
  assert.doesNotThrow(() => auto.assertAutoOnlyValueKnown({ AUTO_ONLY: "achievement-scan" }));
  assert.equal(auto.resolveAchievementScanAutoLoop({ AUTO_ONLY: "achievement-scan", ACTION: "auto-loop", MAX_CYCLES: "1" }).enabled, true);
  assert.throws(() => auto.resolveAchievementScanAutoLoop({ AUTO_ONLY: "achievement-scan", ACTION: "auto-loop", MAX_CYCLES: "2" }), (e) => e.code === "AUTO_ONLY_ACHIEVEMENT_SCAN_UNSAFE");
  assert.deepEqual(auto.resolveAchievementScanAutoLoop({}), { requested: false, enabled: false, reason: null });
});
