// AUTO_ONLY=sign-scan 只读签到扫描纯函数测试（合成假 fixture，不含真实账号数据）。
// 覆盖：白名单字段与脱敏、signedToday 三态、完整账本计数、
// 缺账本/畸形/配置不可用一律不得把缺失当 0 或未签。
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  SIGN_SCAN_AUTO_ONLY,
  buildSignScanReport,
  runSignOnlyScan,
} from "./sign-scan.mjs";

const NOW = Date.parse("2026-12-25T12:00:00+08:00");
const DAY_MS = 24 * 60 * 60 * 1000;
const EXPECTED_KEYS = [
  "autoOnly", "businessRequestCount", "claimRequestCount", "configAvailable",
  "dailySignPending", "doneCount", "exists", "gradeClaimableCount",
  "gradeClaimedCount", "gradeThresholdCount", "gradeUnclaimedCount", "known",
  "ledgerSource", "loginRequestCount", "patchCount", "pendingActionCount",
  "phase", "readonlySyncRequestCount", "reasons", "requestAttempted",
  "scanOnly", "signDay", "signLedgerPresent", "signedToday", "step",
  "syncValid", "totalSignDays",
].sort();

function makeSign(overrides = {}) {
  return {
    doneCount: 2,
    patches: [],
    lTime: NOW,
    gradeRecord: [],
    ...overrides,
  };
}

function makeSync(sign, extra = {}) {
  return {
    $usrTot: {
      data: { id: 1, uid: "MARKER_SHOULD_NOT_LEAK_UID", nickname: "MARKER_SHOULD_NOT_LEAK_NICK" },
      sign,
    },
    ...extra,
  };
}

function deepFreeze(value) {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

test("sign-scan constant is exact", () => {
  assert.equal(SIGN_SCAN_AUTO_ONLY, "sign-scan");
});

test("valid ledger signedToday=true reports whitelist counts and no pending daily sign", () => {
  const report = buildSignScanReport(makeSync(makeSign()), { nowMs: NOW });
  assert.equal(report.step, "signOnlyScan");
  assert.equal(report.autoOnly, "sign-scan");
  assert.equal(report.scanOnly, true);
  assert.equal(report.phase, "scan-observed");
  assert.deepEqual(report.reasons, []);
  assert.equal(report.syncValid, true);
  assert.equal(report.signLedgerPresent, true);
  assert.equal(report.ledgerSource, "$usrTot.sign");
  assert.equal(report.exists, true);
  assert.equal(report.known, true);
  assert.equal(report.signedToday, true);
  assert.equal(report.doneCount, 2);
  assert.equal(report.patchCount, 0);
  assert.equal(report.signDay, 3);
  assert.equal(report.totalSignDays, 2);
  assert.equal(report.dailySignPending, false);
  assert.equal(report.configAvailable, true);
  assert.equal(report.gradeThresholdCount, 4);
  assert.equal(report.gradeClaimedCount, 0);
  assert.equal(report.gradeUnclaimedCount, 4);
  assert.equal(report.gradeClaimableCount, 0);
  assert.equal(report.pendingActionCount, 0);
  assert.equal(report.requestAttempted, false);
  assert.equal(report.loginRequestCount, 1);
  assert.equal(report.readonlySyncRequestCount, 0);
  assert.equal(report.businessRequestCount, 0);
  assert.equal(report.claimRequestCount, 0);
});

test("valid ledger signedToday=false reports daily sign pending and keeps counters", () => {
  const sign = makeSign({ doneCount: 0, patches: [], lTime: NOW - DAY_MS, gradeRecord: [] });
  const report = buildSignScanReport(makeSync(sign), { nowMs: NOW });
  assert.equal(report.known, true);
  assert.equal(report.exists, true);
  assert.equal(report.signedToday, false);
  assert.equal(report.doneCount, 0);
  assert.equal(report.patchCount, 0);
  assert.equal(report.signDay, 1);
  assert.equal(report.totalSignDays, 0);
  assert.equal(report.dailySignPending, true);
  assert.equal(report.pendingActionCount, 1);
  assert.equal(report.gradeClaimedCount, 0);
  assert.equal(report.gradeUnclaimedCount, 4);
  assert.equal(report.gradeClaimableCount, 0);
});

test("grade thresholds claimed/unclaimed/claimable counts reuse sign-state semantics", () => {
  const sign = makeSign({ doneCount: 27, patches: [1, 2, 3], gradeRecord: [0, 1] });
  const report = buildSignScanReport(makeSync(sign), { nowMs: NOW });
  assert.equal(report.known, true);
  assert.equal(report.signedToday, true);
  assert.equal(report.doneCount, 27);
  assert.equal(report.patchCount, 3);
  assert.equal(report.signDay, 31);
  assert.equal(report.totalSignDays, 30);
  assert.equal(report.gradeThresholdCount, 4);
  assert.equal(report.gradeClaimedCount, 2);
  assert.equal(report.gradeUnclaimedCount, 2);
  assert.equal(report.gradeClaimableCount, 2);
  assert.equal(report.pendingActionCount, 2);
  assert.deepEqual(report.reasons, []);
});

test("new-cycle reset semantics come from sign-state, not raw gradeRecord", () => {
  const sign = makeSign({ doneCount: 0, patches: [], gradeRecord: [0, 1] });
  const report = buildSignScanReport(makeSync(sign), { nowMs: NOW });
  assert.equal(report.known, true);
  assert.equal(report.signDay, 1);
  assert.equal(report.totalSignDays, 0);
  assert.equal(report.gradeClaimedCount, 0);
  assert.equal(report.gradeUnclaimedCount, 4);
  assert.equal(report.gradeClaimableCount, 0);
});

test("missing, malformed or incomplete ledger is unknown with null numbers and never fake zero", () => {
  const base = makeSync(makeSign());
  const cases = [
    ["missing", {}, "sign-ledger-missing"],
    ["null-sign", { $usrTot: { data: {} } }, "sign-ledger-missing"],
    ["empty-object", makeSync({}), "done-count-invalid"],
    ["array-sign", { $usrTot: { sign: [] } }, "sign-ledger-invalid"],
    ["string-sign", { $usrTot: { sign: "bad" } }, "sign-ledger-missing"],
    ["bad-doneCount", makeSync(makeSign({ doneCount: "NaN" })), "done-count-invalid"],
    ["negative-doneCount", makeSync(makeSign({ doneCount: -1 })), "done-count-invalid"],
    ["bad-patches", makeSync(makeSign({ patches: "bad" })), "patches-invalid"],
    ["missing-gradeRecord", makeSync(makeSign({ gradeRecord: undefined })), "grade-record-invalid"],
    ["bad-gradeRecord-entry", makeSync(makeSign({ gradeRecord: ["x"] })), "grade-record-invalid"],
    ["bad-lTime", makeSync(makeSign({ lTime: "not-a-date" })), "l-time-invalid"],
    ["missing-lTime", makeSync(makeSign({ lTime: null })), "l-time-invalid"],
  ];
  for (const [label, sync, reason] of cases) {
    const report = buildSignScanReport(sync, { nowMs: NOW });
    assert.equal(report.known, false, label);
    assert.equal(report.exists, false, label);
    assert.equal(report.signedToday, null, label);
    assert.equal(report.doneCount, null, label);
    assert.equal(report.patchCount, null, label);
    assert.equal(report.signDay, null, label);
    assert.equal(report.totalSignDays, null, label);
    assert.equal(report.dailySignPending, null, label);
    assert.equal(report.pendingActionCount, null, label);
    assert.equal(report.gradeThresholdCount, null, label);
    assert.equal(report.gradeClaimedCount, null, label);
    assert.equal(report.gradeUnclaimedCount, null, label);
    assert.equal(report.gradeClaimableCount, null, label);
    assert.equal(report.phase, "scan-blocked", label);
    assert.ok(report.reasons.includes(reason), label + ":" + report.reasons.join(","));
  }
  const invalidRoot = buildSignScanReport(null, { nowMs: NOW });
  assert.equal(invalidRoot.syncValid, false);
  assert.equal(invalidRoot.known, false);
  assert.equal(invalidRoot.exists, false);
  assert.ok(invalidRoot.reasons.includes("sync-invalid"));
  assert.equal(base.$usrTot.sign.doneCount, 2);
});

test("only real sign-state paths count; top-level sign/signTot decoys are ignored", () => {
  const valid = makeSign();
  const decoySync = { sign: valid, signTot: valid, $usrTot: { data: {} } };
  const decoy = buildSignScanReport(decoySync, { nowMs: NOW });
  assert.equal(decoy.known, false);
  assert.equal(decoy.signLedgerPresent, false);
  assert.equal(decoy.ledgerSource, null);
  assert.equal(decoy.signedToday, null);
  assert.ok(decoy.reasons.includes("sign-ledger-missing"));
  const fallback = buildSignScanReport({ usrTot: { usr: { sign: valid } } }, { nowMs: NOW });
  assert.equal(fallback.known, true);
  assert.equal(fallback.ledgerSource, "usrTot.usr.sign");
  assert.equal(fallback.signedToday, true);
});

test("config unavailable keeps known ledger counters but grade counts stay null", () => {
  const missingConfigPath = path.join(os.tmpdir(), "sign-scan-missing-config-" + process.pid + ".text");
  const report = buildSignScanReport(makeSync(makeSign()), { nowMs: NOW, configPath: missingConfigPath });
  assert.equal(report.known, true);
  assert.equal(report.exists, true);
  assert.equal(report.signedToday, true);
  assert.equal(report.doneCount, 2);
  assert.equal(report.signDay, 3);
  assert.equal(report.configAvailable, false);
  assert.equal(report.gradeThresholdCount, null);
  assert.equal(report.gradeClaimedCount, null);
  assert.equal(report.gradeUnclaimedCount, null);
  assert.equal(report.gradeClaimableCount, null);
  assert.equal(report.pendingActionCount, null);
  assert.ok(report.reasons.includes("config-unavailable"));
});

test("runner returns/logs the same whitelist report, never mutates input and leaks no raw fields", () => {
  const sync = deepFreeze({
    ...makeSync(makeSign({ patches: ["MARKER_SHOULD_NOT_LEAK_PATCH"] })),
    $other: { token: "MARKER_SHOULD_NOT_LEAK_TOKEN" },
  });
  const logs = [];
  const result = runSignOnlyScan({ syncValue: sync, nowMs: NOW, log: (entry) => logs.push(entry) });
  assert.equal(logs.length, 1);
  assert.deepEqual(logs[0], result);
  assert.deepEqual(Object.keys(result).sort(), EXPECTED_KEYS);
  const serialized = JSON.stringify(result);
  for (const marker of ["MARKER_SHOULD_NOT_LEAK", "MARKER_SHOULD_NOT_LEAK_TOKEN", "MARKER_SHOULD_NOT_LEAK_PATCH"]) {
    assert.equal(serialized.includes(marker), false, marker);
  }
  for (const banned of ["sourcePath", "profileId", "openId", "nickname", "token", "lTime", "gradeRecord", "patches"]) {
    assert.equal(serialized.includes(banned), false, banned);
  }
  assert.equal(result.patchCount, 1);
});
