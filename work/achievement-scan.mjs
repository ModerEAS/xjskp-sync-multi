// AUTO_ONLY=achievement-scan：登录回包 taskTot.ach 成就资格只读扫描（零业务请求、零状态写法）。
// 证据：客户端 TaskCtrl_ach 用 taskTot.ach.progress[group] / recvMap[group]（缺省按 0）与
// c_task_ach 的 value 比较；recvMap[group] 是该分类已领条数，下一项 = 分类内 tasks[recvCount]。
// 本模块只读登录回包与静态配置，不调用任何请求/不写文件；缺字段/结构不明一律 known=false。
import fs from "node:fs";
import { decodeConfigRows, findConfigTable } from "./flower-level-config.mjs";
import { getDefaultStaticConfigPath } from "./static-config-path.mjs";

export const ACHIEVEMENT_SCAN_AUTO_ONLY = "achievement-scan";
export const ACHIEVEMENT_SCAN_CONFIG_TABLE = "c_task_ach";
// 首批免费候选排除的成就分类：4=购买道具，10=观看视频，14/15/16=使用元宝。
export const ACHIEVEMENT_SCAN_EXCLUDED_GROUPS = Object.freeze([4, 10, 14, 15, 16]);

function isPlainObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}
function isNonNegativeInteger(value) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}
function emptyConfig(error) {
  return { available: false, error, taskCount: 0, groupCount: 0, tasks: [], groupIds: [] };
}

/** 纯函数：从 c_task_ach 解码行构造只读扫描配置；不读文件。 */
export function createAchievementScanConfig(rows = []) {
  const list = Array.isArray(rows) ? rows.filter(isPlainObject) : [];
  const meta = list.find((row) => row.id === -1);
  if (!meta || !Array.isArray(meta.$classifications) || meta.$classifications.length === 0
    || !meta.$classifications.every(Array.isArray)) {
    return emptyConfig("config-classifications-invalid");
  }
  const groupIds = [];
  for (const tab of meta.$classifications) {
    for (const raw of tab) {
      const group = Number(raw);
      if (!Number.isSafeInteger(group) || group <= 0) return emptyConfig("config-classifications-invalid");
      if (!groupIds.includes(group)) groupIds.push(group);
    }
  }
  if (groupIds.length === 0) return emptyConfig("config-classifications-invalid");
  const tasks = [];
  const seenIds = new Set();
  for (const row of list) {
    if (!Number.isSafeInteger(row.id) || row.id <= 0) continue;
    if (seenIds.has(row.id)) return emptyConfig("config-task-duplicate");
    seenIds.add(row.id);
    const group = Math.floor(row.id / 10000);
    if (!groupIds.includes(group)) return emptyConfig("config-task-group-unknown");
    if (typeof row.value !== "number" || !Number.isFinite(row.value) || row.value < 0) {
      return emptyConfig("config-value-invalid");
    }
    tasks.push({ id: row.id, group, value: row.value });
  }
  for (const group of groupIds) {
    const groupTasks = tasks.filter((task) => task.group === group).sort((a, b) => a.id - b.id);
    if (groupTasks.length === 0) return emptyConfig("config-task-missing");
    for (let i = 0; i < groupTasks.length; i += 1) {
      if (groupTasks[i].id !== group * 10000 + i + 1) return emptyConfig("config-task-sequence-invalid");
    }
  }
  if (tasks.length === 0) return emptyConfig("config-task-missing");
  return { available: true, error: null, taskCount: tasks.length, groupCount: groupIds.length, tasks, groupIds };
}

/** 读取当前激活配置里的 c_task_ach；任何失败返回 available=false。 */
export function loadAchievementScanConfig(configPath = null) {
  try {
    const resolvedPath = configPath || getDefaultStaticConfigPath();
    if (!resolvedPath || !fs.existsSync(resolvedPath)) return emptyConfig("config-missing");
    const raw = JSON.parse(fs.readFileSync(resolvedPath, "utf8"));
    const table = findConfigTable(raw, ACHIEVEMENT_SCAN_CONFIG_TABLE);
    if (!table) return emptyConfig("config-table-missing");
    const config = createAchievementScanConfig(decodeConfigRows(table, ACHIEVEMENT_SCAN_CONFIG_TABLE));
    return config;
  } catch {
    return emptyConfig("config-read-failed");
  }
}

/** 纯函数：只读 taskTot.ach 与配置，输出白名单摘要；未知一律不给候选。 */
export function buildAchievementScanReport(syncValue, config = null) {
  const reasons = [];
  const syncValid = isPlainObject(syncValue);
  const ledger = syncValid && isPlainObject(syncValue.taskTot) && isPlainObject(syncValue.taskTot.ach)
    ? syncValue.taskTot.ach : null;
  const ledgerPresent = Boolean(ledger);
  const scanConfig = config && config.available === true ? config : null;
  if (!syncValid) reasons.push("sync-invalid");
  else if (!ledgerPresent) reasons.push("achievement-ledger-missing");
  if (!scanConfig) reasons.push("config-unavailable");
  let ledgerValid = ledgerPresent;
  let progress = null;
  let recvMap = null;
  if (ledgerPresent) {
    progress = ledger.progress;
    recvMap = ledger.recvMap;
    if (!isPlainObject(progress)) { ledgerValid = false; reasons.push("achievement-progress-invalid"); }
    if (!isPlainObject(recvMap)) { ledgerValid = false; reasons.push("achievement-recv-map-invalid"); }
  }
  if (ledgerValid) {
    for (const [name, object] of [["achievement-progress-invalid", progress], ["achievement-recv-map-invalid", recvMap]]) {
      for (const value of Object.values(object)) {
        if (!isNonNegativeInteger(value)) { ledgerValid = false; if (!reasons.includes(name)) reasons.push(name); break; }
      }
    }
  }
  let claimedTaskCount = null;
  let claimedGroupCount = null;
  let eligibleTaskIds = [];
  let excludedTaskIds = [];
  let progressSeenGroupCount = null;
  let recvMapSeenGroupCount = null;
  if (ledgerValid && scanConfig) {
    const claimed = [];
    const eligible = [];
    const excluded = [];
    let claimedGroups = 0;
    let progressSeen = 0;
    let recvSeen = 0;
    for (const group of scanConfig.groupIds) {
      const groupTasks = scanConfig.tasks.filter((task) => task.group === group).sort((a, b) => a.id - b.id);
      if (Object.hasOwn(progress, group)) progressSeen += 1;
      if (Object.hasOwn(recvMap, group)) recvSeen += 1;
      const recvCount = recvMap[group] === undefined ? 0 : recvMap[group];
      const progressCount = progress[group] === undefined ? 0 : progress[group];
      if (!isNonNegativeInteger(recvCount) || recvCount > groupTasks.length) {
        ledgerValid = false;
        if (!reasons.includes("achievement-claimed-count-invalid")) reasons.push("achievement-claimed-count-invalid");
        break;
      }
      claimed.push(recvCount);
      if (recvCount === groupTasks.length) { claimedGroups += 1; continue; }
      const nextId = 10000 * group + recvCount + 1;
      const nextTask = scanConfig.tasks.find((task) => task.id === nextId);
      if (!nextTask) {
        ledgerValid = false;
        if (!reasons.includes("achievement-next-task-missing")) reasons.push("achievement-next-task-missing");
        break;
      }
      if (progressCount >= nextTask.value) {
        if (ACHIEVEMENT_SCAN_EXCLUDED_GROUPS.includes(group)) excluded.push(nextTask.id);
        else eligible.push(nextTask.id);
      }
    }
    if (ledgerValid) {
      claimedTaskCount = claimed.reduce((sum, count) => sum + count, 0);
      claimedGroupCount = claimedGroups;
      eligibleTaskIds = eligible.sort((a, b) => a - b);
      excludedTaskIds = excluded.sort((a, b) => a - b);
      progressSeenGroupCount = progressSeen;
      recvMapSeenGroupCount = recvSeen;
    }
  }
  const known = syncValid && ledgerPresent && ledgerValid && Boolean(scanConfig);
  return {
    step: "achievementOnlyScan",
    autoOnly: ACHIEVEMENT_SCAN_AUTO_ONLY,
    scanOnly: true,
    phase: known ? "scan-observed" : "scan-blocked",
    reasons,
    syncValid,
    requestAttempted: false,
    loginRequestCount: 1,
    readonlySyncRequestCount: 0,
    businessRequestCount: 0,
    claimRequestCount: 0,
    configAvailable: Boolean(scanConfig),
    ledgerPresent,
    known,
    taskCount: scanConfig ? scanConfig.taskCount : null,
    groupCount: scanConfig ? scanConfig.groupCount : null,
    progressKeyCount: isPlainObject(progress) ? Object.keys(progress).length : null,
    recvMapKeyCount: isPlainObject(recvMap) ? Object.keys(recvMap).length : null,
    claimedTaskCount: known ? claimedTaskCount : null,
    unclaimedTaskCount: known && scanConfig ? scanConfig.taskCount - claimedTaskCount : null,
    claimedGroupCount: known ? claimedGroupCount : null,
    eligibleCount: known ? eligibleTaskIds.length : null,
    eligibleTaskIds: known ? eligibleTaskIds : [],
    excludedCount: known ? excludedTaskIds.length : null,
    excludedTaskIds: known ? excludedTaskIds : [],
    progressSeenGroupCount: known ? progressSeenGroupCount : null,
    recvMapSeenGroupCount: known ? recvMapSeenGroupCount : null,
  };
}

/** 扫描入口：只读登录回包，打印并返回白名单摘要；不发请求、不写文件。 */
export function runAchievementOnlyScan({ syncValue, configPath = null, config = null, log = (entry) => console.log(JSON.stringify(entry)) } = {}) {
  const resolvedConfig = config || loadAchievementScanConfig(configPath);
  const report = buildAchievementScanReport(syncValue, resolvedConfig);
  log(report);
  return report;
}
