// AUTO_ONLY=sign-scan 只读签到扫描纯函数测试（合成假 fixture，不含真实账号数据）。
// 覆盖：白名单字段与脱敏、signedToday 三态、完整账本计数、
// 缺账本/畸形/配置不可用一律不得把缺失当 0 或未签。
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  SIGN_SCAN_AUTO_ONLY,
  buildSignScanReport,
  runSignOnlyScan,
} from "./sign-scan.mjs";
import { getDefaultStaticConfigPath } from "./static-config-path.mjs";

const NOW = Date.parse("2026-12-25T12:00:00+08:00");
const DAY_MS = 24 * 60 * 60 * 1000;
const EXPECTED_KEYS = [
  "autoOnly", "businessRequestCount", "candidateCount", "claimRequestCount", "configAvailable",
  "dailySignPending", "doneCount", "exists", "expectedDay", "gradeClaimableCount",
  "gradeClaimedCount", "gradeThresholdCount", "gradeUnclaimedCount", "known",
  "ledgerSource", "loginRequestCount", "mainTaskAbove260001", "patchCount", "pendingActionCount",
  "phase", "readonlySyncRequestCount", "reasons", "recordIdxOfSeven", "recordIdxPresent",
  "recordIdxValid", "requestAttempted", "scanOnly", "sevenGateOpen", "signDay",
  "signLedgerKnown", "signLedgerPresent", "signedSevenToday", "signedToday", "step",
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

function trustedTime(nowMs = NOW) {
  return {
    lastAcceptedSample: {
      serverMs: nowMs,
      correctedServerMs: nowMs,
      requestStartedAtMs: nowMs - 50,
      responseAtMs: nowMs,
      rttMs: 50,
      serverOffsetMs: 0,
      acceptedAtMs: nowMs,
      lastValidatedAtMs: nowMs,
      source: "server-hard-sync",
    },
    sampleMaxAgeMs: 10 * 60 * 1000,
  };
}

function makeSevenSync(overrides = {}, options = {}) {
  const sync = makeSync(makeSign({
    recordIdxOfSeven: 0,
    lTime_seven: null,
    ...overrides,
  }), {});
  if (Object.hasOwn(options, "mainTaskId")) {
    if (options.mainTaskId != null) sync.taskTot = { main: { curTaskId: options.mainTaskId } };
  } else {
    sync.taskTot = { main: { curTaskId: 520001 } };
  }
  if (options.openMap !== null) sync.$usrTot.openMap = options.openMap ?? {};
  return sync;
}

function buildTrustedReport(sync, extraOptions = {}) {
  return buildSignScanReport(sync, {
    nowMs: NOW,
    timeAuthority: trustedTime(),
    ...extraOptions,
  });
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
    assert.equal(report.signLedgerKnown, false, label);
    assert.equal(report.recordIdxPresent, false, label);
    assert.equal(report.recordIdxOfSeven, null, label);
    assert.equal(report.expectedDay, null, label);
    assert.equal(report.candidateCount, 0, label);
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

test("seven-day read scan reports a whitelisted candidate next day only with trusted time", () => {
  const sync = makeSevenSync({ recordIdxOfSeven: 3, lTime_seven: NOW - DAY_MS });
  const report = buildTrustedReport(sync);
  assert.equal(report.signLedgerKnown, true);
  assert.equal(report.recordIdxPresent, true);
  assert.equal(report.recordIdxValid, true);
  assert.equal(report.recordIdxOfSeven, 3);
  assert.equal(report.signedSevenToday, false);
  assert.equal(report.mainTaskAbove260001, true);
  assert.equal(report.sevenGateOpen, true);
  assert.equal(report.expectedDay, 4);
  assert.equal(report.candidateCount, 1);
  const serialized = JSON.stringify(report);
  assert.equal(serialized.includes("lTime_seven"), false);
  assert.equal(serialized.includes("2026-12-24"), false);
});

test("seven-day read scan covers recordIdx 0..7 boundaries and never invents a missing record as zero", () => {
  for (let recordIdx = 0; recordIdx <= 6; recordIdx += 1) {
    const report = buildTrustedReport(makeSevenSync({ recordIdxOfSeven: recordIdx, lTime_seven: null }));
    assert.equal(report.recordIdxValid, true, String(recordIdx));
    assert.equal(report.recordIdxOfSeven, recordIdx);
    assert.equal(report.expectedDay, recordIdx + 1);
    assert.equal(report.candidateCount, 1);
  }
  const done = buildTrustedReport(makeSevenSync({ recordIdxOfSeven: 7, lTime_seven: null }));
  assert.equal(done.recordIdxValid, true);
  assert.equal(done.recordIdxOfSeven, 7);
  assert.equal(done.expectedDay, null);
  assert.equal(done.candidateCount, 0);

  const missing = makeSevenSync({ recordIdxOfSeven: 0, lTime_seven: null });
  delete missing.$usrTot.sign.recordIdxOfSeven;
  const missingReport = buildTrustedReport(missing);
  assert.equal(missingReport.signLedgerKnown, true);
  assert.equal(missingReport.recordIdxPresent, false);
  assert.equal(missingReport.recordIdxValid, false);
  assert.equal(missingReport.recordIdxOfSeven, null);
  assert.equal(missingReport.expectedDay, null);
  assert.equal(missingReport.candidateCount, 0);
});

test("seven-day read scan rejects non-integer, out-of-range and wrong-type recordIdx values", () => {
  const invalidValues = [null, undefined, -1, 8, 1.5, "3", "0", NaN, Infinity, true];
  for (const value of invalidValues) {
    const report = buildTrustedReport(makeSevenSync({ recordIdxOfSeven: value, lTime_seven: null }));
    assert.equal(report.recordIdxPresent, true, String(value));
    assert.equal(report.recordIdxValid, false, String(value));
    assert.equal(report.recordIdxOfSeven, null, String(value));
    assert.equal(report.expectedDay, null, String(value));
    assert.equal(report.candidateCount, 0, String(value));
  }
});

test("seven-day read scan distinguishes today, old/null, invalid, missing and untrusted time", () => {
  const today = buildTrustedReport(makeSevenSync({ recordIdxOfSeven: 2, lTime_seven: NOW }));
  assert.equal(today.signedSevenToday, true);
  assert.equal(today.expectedDay, null);
  assert.equal(today.candidateCount, 0);

  const old = buildTrustedReport(makeSevenSync({
    recordIdxOfSeven: 2,
    lTime_seven: Math.floor((NOW - DAY_MS) / 1000),
  }));
  assert.equal(old.signedSevenToday, false);
  assert.equal(old.expectedDay, 3);
  assert.equal(old.candidateCount, 1);

  const never = buildTrustedReport(makeSevenSync({ recordIdxOfSeven: 2, lTime_seven: null }));
  assert.equal(never.signedSevenToday, false);
  assert.equal(never.expectedDay, 3);
  assert.equal(never.candidateCount, 1);

  for (const lTime of ["not-a-date", "", {}]) {
    const invalid = buildTrustedReport(makeSevenSync({ recordIdxOfSeven: 2, lTime_seven: lTime }));
    assert.equal(invalid.signedSevenToday, null, String(lTime));
    assert.equal(invalid.expectedDay, null, String(lTime));
    assert.equal(invalid.candidateCount, 0, String(lTime));
  }
  const missingTime = makeSevenSync({ recordIdxOfSeven: 2, lTime_seven: null });
  delete missingTime.$usrTot.sign.lTime_seven;
  const missingTimeReport = buildTrustedReport(missingTime);
  assert.equal(missingTimeReport.signedSevenToday, null);
  assert.equal(missingTimeReport.expectedDay, null);
  assert.equal(missingTimeReport.candidateCount, 0);

  const untrusted = buildSignScanReport(
    makeSevenSync({ recordIdxOfSeven: 2, lTime_seven: NOW - DAY_MS }),
    { nowMs: NOW },
  );
  assert.equal(untrusted.signedSevenToday, null);
  assert.equal(untrusted.expectedDay, null);
  assert.equal(untrusted.candidateCount, 0);
});

test("seven-day read scan blocks the gate on mainTask <= 260001, missing openMap or override closed", () => {
  const equalThreshold = buildTrustedReport(makeSevenSync(
    { recordIdxOfSeven: 0, lTime_seven: null }, { mainTaskId: 260001 },
  ));
  assert.equal(equalThreshold.mainTaskAbove260001, false);
  assert.equal(equalThreshold.sevenGateOpen, false);
  assert.equal(equalThreshold.candidateCount, 0);

  const aboveThreshold = buildTrustedReport(makeSevenSync(
    { recordIdxOfSeven: 0, lTime_seven: null }, { mainTaskId: 260002 },
  ));
  assert.equal(aboveThreshold.mainTaskAbove260001, true);
  assert.equal(aboveThreshold.sevenGateOpen, true);
  assert.equal(aboveThreshold.candidateCount, 1);

  const mainUnknown = buildTrustedReport(makeSevenSync(
    { recordIdxOfSeven: 0, lTime_seven: null }, { mainTaskId: null },
  ));
  assert.equal(mainUnknown.mainTaskAbove260001, null);
  assert.equal(mainUnknown.sevenGateOpen, null);
  assert.equal(mainUnknown.candidateCount, 0);

  const noOpenMap = buildTrustedReport(makeSevenSync(
    { recordIdxOfSeven: 0, lTime_seven: null }, { openMap: null },
  ));
  assert.equal(noOpenMap.sevenGateOpen, null);
  assert.equal(noOpenMap.candidateCount, 0);

  const overrideClosed = buildTrustedReport(makeSevenSync(
    { recordIdxOfSeven: 0, lTime_seven: null },
    { openMap: { sys_loginSeven: { closed: 1 } } },
  ));
  assert.equal(overrideClosed.sevenGateOpen, false);
  assert.equal(overrideClosed.candidateCount, 0);

  const overrideOpen = buildTrustedReport(makeSevenSync(
    { recordIdxOfSeven: 0, lTime_seven: null },
    { openMap: { sys_loginSeven: { closed: 0, lvl: null, vip: null, cnd: [], ext: {} } } },
  ));
  assert.equal(overrideOpen.sevenGateOpen, true);
  assert.equal(overrideOpen.candidateCount, 1);
});

test("missing config blocks the seven-day gate while keeping the ledger fields readable", () => {
  const missingConfigPath = path.join(os.tmpdir(), "sign-scan-seven-missing-config-" + process.pid + ".text");
  const report = buildTrustedReport(makeSevenSync({ recordIdxOfSeven: 3, lTime_seven: null }), {
    configPath: missingConfigPath,
  });
  assert.equal(report.signLedgerKnown, true);
  assert.equal(report.recordIdxPresent, true);
  assert.equal(report.recordIdxValid, true);
  assert.equal(report.recordIdxOfSeven, 3);
  assert.equal(report.mainTaskAbove260001, true);
  assert.equal(report.sevenGateOpen, null);
  assert.equal(report.expectedDay, null);
  assert.equal(report.candidateCount, 0);
});

test("seven-day gate config is read fresh per call, not from a module-level path cache", () => {
  const tmpConfigPath = path.join(os.tmpdir(), "sign-scan-seven-hot-" + process.pid + "-" + Date.now() + ".text");
  fs.copyFileSync(getDefaultStaticConfigPath(), tmpConfigPath);
  try {
    const sync = makeSevenSync({ recordIdxOfSeven: 0, lTime_seven: null });
    const first = buildTrustedReport(sync, { configPath: tmpConfigPath });
    assert.equal(first.sevenGateOpen, true);
    assert.equal(first.candidateCount, 1);
    fs.unlinkSync(tmpConfigPath);
    const second = buildTrustedReport(sync, { configPath: tmpConfigPath });
    assert.equal(second.signLedgerKnown, true);
    assert.equal(second.sevenGateOpen, null);
    assert.equal(second.expectedDay, null);
    assert.equal(second.candidateCount, 0);
  } finally {
    try { fs.unlinkSync(tmpConfigPath); } catch { /* already absent */ }
  }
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
