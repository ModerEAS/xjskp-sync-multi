// AUTO_ONLY=sign-scan：登录回包签到账本只读扫描（不发任何业务请求、不写任何状态）。
// 账本口径复用 sign-state.summarizeSignStatus（真正来源 $usrTot.sign，回退 usrTot.sign /
// $usrTot.usr.sign / usrTot.usr.sign）；本模块只取白名单标量与计数，不输出原始账本、路径或账号字段。
// 缺账本或结构不完整一律 known=false / exists=false 且数值 null，绝不把缺失当成 0 或未签。
import { summarizeSignStatus } from "./sign-state.mjs";

export const SIGN_SCAN_AUTO_ONLY = "sign-scan";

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
