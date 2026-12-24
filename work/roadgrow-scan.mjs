// AUTO_ONLY=roadgrow-scan：登录回包只读扫描（不发任何业务请求）。
//
// 目标（task-162）：在不重复领取 10000001 的前提下，利用登录回包里的
// roadGrow.progress / recvMap 计算白名单候选并写入 state.lastObservation：
//   - 所有已达标且未领的非 type=4（消费任务）任务 id；
//   - 已知桶的进度计数；
//   - recvMap 已领/未领 key 数；
//   - 成长积分 / 25 分宝箱 VIP 卡的当前与领完候选后的可达性。
// 约束：
//   - 只使用登录后已经拿到的 syncValue，不调用 requestSync / gs.roadGrow.recv。
//   - 未知（缺 progress / 缺 recvMap / 源冲突 / 进度类型不对）一律不产出候选。
//   - 输出只含白名单字段与聚合数字，不输出账号、昵称、uid 或 recvMap 原始 key。
//   - 不修改 state.probe；写入 lastObservation 时原样保留已有 confirmed 记录。
//   - 本模块没有模块级可变状态。

import fs from "node:fs";
import { decodeConfigRows, findConfigTable } from "./flower-level-config.mjs";
import { getDefaultStaticConfigPath } from "./static-config-path.mjs";
import {
  readRoadGrowObject,
  writeRoadGrowObservation,
} from "./roadgrow-only-gate.mjs";

export const ROADGROW_SCAN_CONFIG_TABLE = "c_task_roadGrow";
export const ROADGROW_SCAN_VIP_ITEM_ID = 1008;

const ROADGROW_STATUS_REASONS = Object.freeze({
  "sync-invalid": "sync-not-object",
  missing: "roadgrow-missing",
  invalid: "roadgrow-invalid",
  conflict: "roadgrow-conflict",
});

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function toFiniteNumber(value) {
  if (value == null || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

/** 从解码后的 c_task_roadGrow 行构造扫描用白名单配置（纯函数，不读文件）。 */
export function createRoadGrowScanConfig(roadGrowRows = []) {
  const rows = Array.isArray(roadGrowRows) ? roadGrowRows.filter(isPlainObject) : [];
  const meta = rows.find((row) => Object.keys(row).some((key) => key.startsWith("$"))) || null;
  const gradeThresholds = Array.isArray(meta?.$grade)
    ? meta.$grade.map((value) => toFiniteNumber(value))
    : [];
  const gradeRewards = Array.isArray(meta?.$gradeReward)
    ? meta.$gradeReward.map((reward) => (
      Array.isArray(reward)
        ? [toFiniteNumber(reward[0]), toFiniteNumber(reward[1])]
        : null
    ))
    : [];

  const bucketSet = new Set();
  for (const bucket of Array.isArray(meta?.$classifications) ? meta.$classifications : []) {
    const value = toFiniteNumber(bucket);
    if (value != null && Number.isInteger(value) && value >= 0) bucketSet.add(value);
  }

  const tasks = [];
  for (const row of rows) {
    if (Object.keys(row).some((key) => key.startsWith("$"))) continue;
    const id = toFiniteNumber(row.id);
    if (id == null || !Number.isSafeInteger(id) || id <= 0) continue;
    const bucket = Math.floor(id / 10000);
    bucketSet.add(bucket);
    tasks.push({
      id,
      bucket,
      type: toFiniteNumber(row.type),
      value: toFiniteNumber(row.value),
      score: toFiniteNumber(row.score),
    });
  }
  tasks.sort((left, right) => left.id - right.id);

  let vipGradeIndex = gradeRewards.findIndex((reward) => (
    Array.isArray(reward) && reward[0] === ROADGROW_SCAN_VIP_ITEM_ID
  ));
  if (vipGradeIndex < 0) vipGradeIndex = null;
  const allScoresKnown = tasks.every((task) => task.score != null);
  const configuredTotalScore = allScoresKnown
    ? tasks.reduce((sum, task) => sum + task.score, 0)
    : null;
  const configuredNonConsumptionScore = allScoresKnown
    ? tasks.reduce((sum, task) => sum + (task.type === 4 ? 0 : task.score), 0)
    : null;

  return {
    available: tasks.length > 0,
    error: null,
    tasks,
    buckets: [...bucketSet].sort((left, right) => left - right),
    gradeThresholds,
    gradeRewards,
    vipGradeIndex,
    configuredTotalScore,
    configuredNonConsumptionScore,
  };
}

function emptyScanConfig(error) {
  return { ...createRoadGrowScanConfig([]), error };
}

/** 读取当前激活配置里的 c_task_roadGrow，构造扫描配置。任何失败都返回 available=false。 */
export function loadRoadGrowScanConfig(configPath = null) {
  try {
    const resolvedPath = configPath || getDefaultStaticConfigPath();
    if (!resolvedPath || !fs.existsSync(resolvedPath)) return emptyScanConfig("config-missing");
    const raw = JSON.parse(fs.readFileSync(resolvedPath, "utf8"));
    const table = findConfigTable(raw, ROADGROW_SCAN_CONFIG_TABLE);
    if (!table) return emptyScanConfig("config-table-missing");
    const rows = decodeConfigRows(table, ROADGROW_SCAN_CONFIG_TABLE);
    const config = createRoadGrowScanConfig(rows);
    return config.available ? config : { ...config, error: "roadgrow-config-empty" };
  } catch {
    return emptyScanConfig("config-read-failed");
  }
}

function defaultVipCard() {
  return {
    itemId: ROADGROW_SCAN_VIP_ITEM_ID,
    gradeIndex: null,
    threshold: null,
    rewardCount: null,
    scoreKnown: false,
    gradeRecordKnown: false,
    alreadyClaimed: null,
    reachableNow: null,
    projectedScoreAfterCandidateClaims: null,
    reachableAfterCandidateClaims: null,
    shortfallNow: null,
    shortfallAfterCandidateClaims: null,
  };
}

/**
 * 纯函数：根据登录 syncValue 的 roadGrow.progress / recvMap 与配置生成只读扫描报告。
 * 永不发请求；未知一律不产出候选。
 */
export function buildRoadGrowScanReport(syncValue, config = null) {
  const scanConfig = config && config.available ? config : null;
  const report = {
    mode: "roadgrow-scan",
    phase: "scan-blocked",
    reasons: [],
    roadGrowStatus: "sync-invalid",
    roadGrowPresent: false,
    configAvailable: Boolean(scanConfig),
    progressKnown: false,
    progressRawKeyCount: null,
    progressBucketCount: 0,
    progressBuckets: {},
    unknownProgressBucketCount: 0,
    nonNumericProgressBucketCount: 0,
    recvMapKnown: false,
    recvMapKeyCount: null,
    claimedKeyCount: null,
    unclaimedKeyCount: null,
    unknownRecvMapKeyCount: null,
    configuredTaskCount: scanConfig ? scanConfig.tasks.length : null,
    configuredConsumptionTaskCount: scanConfig
      ? scanConfig.tasks.filter((task) => task.type === 4).length
      : null,
    configuredClaimedTaskCount: null,
    unclaimedConfiguredTaskCount: null,
    reachedConfiguredTaskCount: null,
    reachedClaimedTaskCount: null,
    excludedConsumptionReachedCount: null,
    unknownTypeTaskCount: null,
    unknownProgressTaskCount: null,
    invalidTaskConfigCount: null,
    candidateTaskIds: [],
    candidateCount: 0,
    candidateScoreKnown: false,
    candidateScoreSum: null,
    score: null,
    scoreKnown: false,
    gradeRecord: null,
    gradeRecordKnown: false,
    claimedGradeIndexes: null,
    gradeThresholds: scanConfig ? [...scanConfig.gradeThresholds] : [],
    configuredTotalScore: scanConfig ? scanConfig.configuredTotalScore : null,
    configuredNonConsumptionScore: scanConfig ? scanConfig.configuredNonConsumptionScore : null,
    vipCard: defaultVipCard(),
  };

  if (!scanConfig) report.reasons.push("config-unavailable");

  const found = readRoadGrowObject(syncValue);
  report.roadGrowStatus = found.status;
  if (found.status !== "ok") {
    report.reasons.push(ROADGROW_STATUS_REASONS[found.status] || "roadgrow-invalid");
    return report;
  }
  report.roadGrowPresent = true;
  const roadGrow = found.roadGrow;

  const progress = isPlainObject(roadGrow.progress) ? roadGrow.progress : null;
  report.progressKnown = Boolean(progress);
  if (!progress) report.reasons.push(roadGrow.progress == null ? "progress-missing" : "progress-invalid");

  const recvMap = isPlainObject(roadGrow.recvMap) ? roadGrow.recvMap : null;
  report.recvMapKnown = Boolean(recvMap);
  if (!recvMap) report.reasons.push(roadGrow.recvMap == null ? "ledger-missing" : "ledger-invalid");

  // 与 task-extra-progress 一致：服务端会省略零值字段，roadGrow 存在但 score/gradeRecord
  // 缺失按 0 / [] 处理；类型不符才算未知。
  const rawScore = roadGrow.score;
  if (rawScore == null) {
    report.score = 0;
    report.scoreKnown = true;
  } else {
    const score = toFiniteNumber(rawScore);
    if (score == null) report.reasons.push("score-invalid");
    else {
      report.score = score;
      report.scoreKnown = true;
    }
  }

  const rawGradeRecord = roadGrow.gradeRecord;
  if (rawGradeRecord == null) {
    report.gradeRecord = [];
    report.gradeRecordKnown = true;
  } else if (Array.isArray(rawGradeRecord)) {
    const normalized = rawGradeRecord.map((value) => toFiniteNumber(value));
    if (normalized.every((value) => value != null)) {
      report.gradeRecord = normalized;
      report.gradeRecordKnown = true;
    } else {
      report.reasons.push("grade-record-invalid");
    }
  } else {
    report.reasons.push("grade-record-invalid");
  }
  if (report.gradeRecordKnown) {
    report.claimedGradeIndexes = [...new Set(report.gradeRecord)].sort((left, right) => left - right);
  }

  if (recvMap) {
    report.recvMapKeyCount = Object.keys(recvMap).length;
    let claimedKeyCount = 0;
    let unclaimedKeyCount = 0;
    for (const value of Object.values(recvMap)) {
      if (value) claimedKeyCount += 1;
      else unclaimedKeyCount += 1;
    }
    report.claimedKeyCount = claimedKeyCount;
    report.unclaimedKeyCount = unclaimedKeyCount;
  }

  const knownBuckets = scanConfig ? new Set(scanConfig.buckets) : null;
  if (progress) {
    report.progressRawKeyCount = Object.keys(progress).length;
    if (knownBuckets) {
      for (const [key, value] of Object.entries(progress)) {
        const bucket = /^\d+$/.test(key) ? Number(key) : null;
        if (bucket == null || !knownBuckets.has(bucket)) {
          report.unknownProgressBucketCount += 1;
          continue;
        }
        if (typeof value === "number" && Number.isFinite(value)) {
          report.progressBuckets[String(bucket)] = value;
        } else {
          report.nonNumericProgressBucketCount += 1;
        }
      }
      report.progressBucketCount = Object.keys(report.progressBuckets).length;
    }
  }

  if (scanConfig && recvMap) {
    const configuredIds = new Set(scanConfig.tasks.map((task) => task.id));
    report.unknownRecvMapKeyCount = Object.keys(recvMap).filter((key) => !configuredIds.has(Number(key))).length;
    report.configuredClaimedTaskCount = scanConfig.tasks.filter((task) => Boolean(recvMap[task.id])).length;
    report.unclaimedConfiguredTaskCount = scanConfig.tasks.length - report.configuredClaimedTaskCount;
  }

  if (scanConfig && progress && recvMap) {
    let reached = 0;
    let reachedClaimed = 0;
    let excludedConsumptionReached = 0;
    let unknownType = 0;
    let unknownProgress = 0;
    let invalidTaskConfig = 0;
    const candidateTaskIds = [];
    let candidateScoreSum = 0;
    let candidateScoreKnown = true;
    for (const task of scanConfig.tasks) {
      if (task.type == null) {
        unknownType += 1;
        continue;
      }
      if (task.value == null || !Number.isFinite(task.value) || !Number.isSafeInteger(task.id)) {
        invalidTaskConfig += 1;
        continue;
      }
      const bucketValue = progress[task.bucket];
      if (typeof bucketValue !== "number" || !Number.isFinite(bucketValue)) {
        unknownProgress += 1;
        continue;
      }
      if (bucketValue < task.value) continue;
      if (task.type === 4) {
        excludedConsumptionReached += 1;
        continue;
      }
      reached += 1;
      if (recvMap[task.id]) {
        reachedClaimed += 1;
        continue;
      }
      candidateTaskIds.push(task.id);
      if (task.score == null) candidateScoreKnown = false;
      else candidateScoreSum += task.score;
    }
    report.candidateTaskIds = candidateTaskIds;
    report.candidateCount = candidateTaskIds.length;
    report.candidateScoreKnown = candidateScoreKnown;
    report.candidateScoreSum = candidateScoreKnown ? candidateScoreSum : null;
    report.reachedConfiguredTaskCount = reached;
    report.reachedClaimedTaskCount = reachedClaimed;
    report.excludedConsumptionReachedCount = excludedConsumptionReached;
    report.unknownTypeTaskCount = unknownType;
    report.unknownProgressTaskCount = unknownProgress;
    report.invalidTaskConfigCount = invalidTaskConfig;
    report.phase = "scan-observed";
  }

  const vip = report.vipCard;
  vip.scoreKnown = report.scoreKnown;
  vip.gradeRecordKnown = report.gradeRecordKnown;
  if (scanConfig && scanConfig.vipGradeIndex != null) {
    const index = scanConfig.vipGradeIndex;
    vip.gradeIndex = index;
    vip.threshold = scanConfig.gradeThresholds[index] ?? null;
    const reward = scanConfig.gradeRewards[index];
    vip.rewardCount = Array.isArray(reward) ? (reward[1] ?? null) : null;
  }
  if (vip.gradeIndex != null && vip.threshold != null && report.scoreKnown && report.gradeRecordKnown) {
    vip.alreadyClaimed = report.gradeRecord.includes(vip.gradeIndex);
    vip.shortfallNow = Math.max(0, vip.threshold - report.score);
    vip.reachableNow = vip.alreadyClaimed === false && report.score >= vip.threshold;
    if (report.candidateScoreSum != null) {
      vip.projectedScoreAfterCandidateClaims = report.score + report.candidateScoreSum;
      vip.shortfallAfterCandidateClaims = Math.max(0, vip.threshold - vip.projectedScoreAfterCandidateClaims);
      vip.reachableAfterCandidateClaims = vip.alreadyClaimed === false
        && vip.projectedScoreAfterCandidateClaims >= vip.threshold;
    }
  }
  return report;
}

/**
 * 只读扫描入口：生成报告 → 写入 state.lastObservation（保留 state.probe）→ 输出日志。
 * 全程零业务请求；没有 request 参数，从结构上杜绝领取。
 */
export function runRoadGrowOnlyScan({
  syncValue,
  statePath = null,
  profileId = null,
  nowMs = Date.now(),
  config = undefined,
  log = (entry) => console.log(JSON.stringify(entry)),
} = {}) {
  const at = new Date(nowMs).toISOString();
  const scanConfig = config === undefined ? loadRoadGrowScanConfig() : config;
  const report = buildRoadGrowScanReport(syncValue, scanConfig);
  const observation = { ...report, at };
  const stateWritten = statePath
    ? writeRoadGrowObservation(statePath, profileId, observation, log)
    : false;
  const entry = {
    step: "roadGrowOnlyScan",
    autoOnly: "roadgrow-scan",
    stateWritten,
    requestAttempted: false,
    ...observation,
  };
  log(entry);
  return entry;
}
