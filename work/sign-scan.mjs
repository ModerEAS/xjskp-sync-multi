// AUTO_ONLY=sign-scan：登录回包签到账本只读扫描（不发任何业务请求、不写任何状态）。
// 账本口径复用 sign-state.summarizeSignStatus（真正来源 $usrTot.sign，回退 usrTot.sign /
// $usrTot.usr.sign / usrTot.usr.sign）；本模块只取白名单标量与计数，不输出原始账本、路径或账号字段。
// 缺账本或结构不完整一律 known=false / exists=false 且数值 null，绝不把缺失当成 0 或未签。
// 七日登录只读字段同样 fail-closed：未知为 null，candidateCount 只在全部条件成立时为 1；不生成/发送任何动作。
import fs from "node:fs";

import { decodeConfigRows, findConfigTable } from "./flower-level-config.mjs";
import { summarizeMainTaskStatus } from "./main-task-state.mjs";
import { summarizeSignStatus } from "./sign-state.mjs";
import { getDefaultStaticConfigPath } from "./static-config-path.mjs";

export const SIGN_SCAN_AUTO_ONLY = "sign-scan";
const SEVEN_SIGN_MAX_DAY = 7;
const SEVEN_GATE_TASK_THRESHOLD = 260001;
const SEVEN_GATE_OPEN_ID = "sys_loginSeven";

function isPlainObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isValidGradeIndex(value) {
  if (value == null || value === "") return false;
  const number = Number(value);
  return Number.isInteger(number) && number >= 0;
}

function readRawLedger(syncValue, sourcePath) {
  if (!isPlainObject(syncValue) || typeof sourcePath !== "string" || !sourcePath) return null;
  let cursor = syncValue;
  for (const key of sourcePath.split(".")) {
    if (!cursor || typeof cursor !== "object") return null;
    cursor = cursor[key];
  }
  return cursor === undefined ? null : cursor;
}

function ledgerIssues(rawLedger, status) {
  if (!isPlainObject(rawLedger)) return ["sign-ledger-invalid"];
  const issues = [];
  if (status.doneCount == null) issues.push("done-count-invalid");
  if (!Array.isArray(rawLedger.patches) || status.patchCount == null) issues.push("patches-invalid");
  if (!Array.isArray(rawLedger.gradeRecord)
    || !rawLedger.gradeRecord.every(isValidGradeIndex)) {
    issues.push("grade-record-invalid");
  }
  if (status.signedAtMs == null || status.signedToday == null) issues.push("l-time-invalid");
  return issues;
}

function parseSevenTimeMs(value) {
  if (value == null || value === "") return null;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    return value < 1_000_000_000_000 ? value * 1000 : value;
  }
  if (typeof value === "object") return parseSevenTimeMs(value.time ?? value.ms ?? null);
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function sameLocalDay(leftMs, rightMs) {
  const left = new Date(leftMs);
  const right = new Date(rightMs);
  return left.getFullYear() === right.getFullYear()
    && left.getMonth() === right.getMonth()
    && left.getDate() === right.getDate();
}

function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

function readSevenGateRow(configPath) {
  const key = configPath || getDefaultStaticConfigPath();
  let row = null;
  try {
    if (fs.existsSync(key)) {
      const raw = JSON.parse(fs.readFileSync(key, "utf8"));
      const table = findConfigTable(raw, "c_open");
      if (table) row = decodeConfigRows(table, "c_open").find((item) => item.id === SEVEN_GATE_OPEN_ID) || null;
    }
  } catch {
    row = null;
  }
  return row;
}

function isNeutralOpenExt(ext) {
  if (ext == null) return true;
  let value = ext;
  if (typeof value === "string") {
    if (value.trim() === "") return true;
    try { value = JSON.parse(value); } catch { return false; }
  }
  return isPlainObject(value) && Object.keys(value).length === 0;
}

function readMainTaskAboveSevenThreshold(syncValue, configPath) {
  try {
    const main = summarizeMainTaskStatus(syncValue, { configPath });
    const taskId = main?.taskId;
    if (!Number.isInteger(taskId) || taskId <= 0) return null;
    return taskId > SEVEN_GATE_TASK_THRESHOLD;
  } catch {
    return null;
  }
}

function readSevenGateOpen(syncValue, mainTaskAbove, configPath) {
  const usrTot = syncValue?.$usrTot;
  if (!isPlainObject(usrTot) || !isPlainObject(usrTot.openMap)) return null;
  if (hasOwn(usrTot.openMap, SEVEN_GATE_OPEN_ID)) {
    const entry = usrTot.openMap[SEVEN_GATE_OPEN_ID];
    if (!isPlainObject(entry)) return null;
    if (entry.closed) return false;
    if (entry.lvl != null || entry.vip != null || entry.isOr || entry.isCndOr) return null;
    if (entry.cnd != null && (!Array.isArray(entry.cnd) || entry.cnd.length > 0)) return null;
    if (!isNeutralOpenExt(entry.ext)) return null;
    return true;
  }
  const row = readSevenGateRow(configPath);
  if (!row) return null;
  if (row.closed) return false;
  if (row.lvl != null || row.vip != null || row.isOr || row.isCndOr) return null;
  if (!isNeutralOpenExt(row.ext)) return null;
  const cnd = row.cnd;
  const expectedCnd = Array.isArray(cnd) && cnd.length === 1
    && Array.isArray(cnd[0]) && cnd[0].length === 2
    && cnd[0][0] === "$mainTask" && Number(cnd[0][1]) === SEVEN_GATE_TASK_THRESHOLD;
  if (!expectedCnd || mainTaskAbove == null) return null;
  return mainTaskAbove;
}

function fillSevenSignFields(report, syncValue, status, rawLedger, options) {
  report.signLedgerKnown = true;
  const recordIdxPresent = hasOwn(rawLedger, "recordIdxOfSeven");
  const rawRecordIdx = rawLedger.recordIdxOfSeven;
  const recordIdxValid = recordIdxPresent && typeof rawRecordIdx === "number"
    && Number.isInteger(rawRecordIdx) && rawRecordIdx >= 0 && rawRecordIdx <= SEVEN_SIGN_MAX_DAY;
  report.recordIdxPresent = recordIdxPresent;
  report.recordIdxValid = recordIdxValid;
  report.recordIdxOfSeven = recordIdxValid ? rawRecordIdx : null;

  if (status.timeTrusted === true && Number.isFinite(status.nowMs) && hasOwn(rawLedger, "lTime_seven")) {
    if (rawLedger.lTime_seven == null) {
      report.signedSevenToday = false;
    } else {
      const sevenTimeMs = parseSevenTimeMs(rawLedger.lTime_seven);
      report.signedSevenToday = sevenTimeMs == null ? null : sameLocalDay(sevenTimeMs, status.nowMs);
    }
  }

  report.mainTaskAbove260001 = readMainTaskAboveSevenThreshold(syncValue, options.configPath);
  const sevenConfigAvailable = status.configAvailable === true
    && Array.isArray(status.sevenDayNotice) && status.sevenDayNotice.length === SEVEN_SIGN_MAX_DAY;
  report.sevenGateOpen = sevenConfigAvailable
    ? readSevenGateOpen(syncValue, report.mainTaskAbove260001, options.configPath) : null;
  const canOffer = sevenConfigAvailable && recordIdxValid && rawRecordIdx < SEVEN_SIGN_MAX_DAY
    && report.signedSevenToday === false && report.mainTaskAbove260001 === true
    && report.sevenGateOpen === true;
  if (canOffer) {
    report.expectedDay = rawRecordIdx + 1;
    report.candidateCount = 1;
  }
}

/**
 * 纯函数：只读登录回包签到账本并生成白名单摘要。
 * @param {unknown} syncValue
 * @param {{ nowMs?: number, configPath?: string, timeAuthority?: unknown }} [options]
 */
export function buildSignScanReport(syncValue, options = {}) {
  const status = summarizeSignStatus(syncValue, {
    nowMs: options.nowMs,
    configPath: options.configPath,
    timeAuthority: options.timeAuthority,
  });
  const syncValid = isPlainObject(syncValue);
  const rawLedger = readRawLedger(syncValue, status.sourcePath);
  const signLedgerPresent = isPlainObject(rawLedger);
  const configAvailable = Boolean(status.configAvailable) && Array.isArray(status.gradeTiers);
  const reasons = [];
  if (!syncValid) reasons.push("sync-invalid");
  if (syncValid && !status.exists) {
    reasons.push("sign-ledger-missing");
  } else if (syncValid) {
    for (const issue of ledgerIssues(rawLedger, status)) {
      if (!reasons.includes(issue)) reasons.push(issue);
    }
  }
  if (!configAvailable) reasons.push("config-unavailable");
  const known = syncValid && status.exists && signLedgerPresent
    && reasons.every((reason) => reason === "config-unavailable");
  const report = {
    step: "signOnlyScan",
    autoOnly: SIGN_SCAN_AUTO_ONLY,
    scanOnly: true,
    phase: known ? "scan-observed" : "scan-blocked",
    reasons,
    syncValid,
    requestAttempted: false,
    loginRequestCount: 1,
    readonlySyncRequestCount: 0,
    businessRequestCount: 0,
    claimRequestCount: 0,
    signLedgerPresent,
    ledgerSource: typeof status.sourcePath === "string" && status.sourcePath
      ? status.sourcePath : null,
    exists: known,
    known,
    configAvailable,
    signedToday: null,
    doneCount: null,
    patchCount: null,
    signDay: null,
    totalSignDays: null,
    dailySignPending: null,
    pendingActionCount: null,
    gradeThresholdCount: null,
    gradeClaimedCount: null,
    gradeUnclaimedCount: null,
    gradeClaimableCount: null,
    signLedgerKnown: known,
    recordIdxPresent: false,
    recordIdxValid: false,
    recordIdxOfSeven: null,
    signedSevenToday: null,
    sevenGateOpen: null,
    mainTaskAbove260001: null,
    expectedDay: null,
    candidateCount: 0,
  };
  if (!known) return report;
  report.signedToday = status.signedToday;
  report.doneCount = status.doneCount;
  report.patchCount = status.patchCount;
  report.signDay = status.signDay;
  report.totalSignDays = status.totalSignDays;
  report.dailySignPending = status.signedToday === false;
  if (configAvailable) {
    const tiers = status.gradeTiers;
    const claimed = tiers.filter((tier) => tier.received === true).length;
    report.gradeThresholdCount = tiers.length;
    report.gradeClaimedCount = claimed;
    report.gradeUnclaimedCount = tiers.length - claimed;
    report.gradeClaimableCount = tiers.filter((tier) => tier.claimable === true).length;
    report.pendingActionCount = status.pendingCount;
  }
  fillSevenSignFields(report, syncValue, status, rawLedger, options);
  return report;
}

/** 扫描入口：只读登录回包，打印并返回白名单摘要；不发请求、不写文件。 */
export function runSignOnlyScan({
  syncValue,
  nowMs,
  configPath,
  log = (entry) => console.log(JSON.stringify(entry)),
} = {}) {
  const summary = buildSignScanReport(syncValue, { nowMs, configPath });
  log(summary);
  return summary;
}
