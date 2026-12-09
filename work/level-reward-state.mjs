import { toNumber, isPlainObject, loadLevelRewardConfig } from "./level-reward-config.mjs";
import { resolveLevelRewardSettings, getLevelRewardProgress, buildSysEntries, buildRoadEntries, toSysAction, toRoadAction } from "./level-reward-progress.mjs";
export { LEVEL_REWARD_IFACES, LEVEL_REWARD_TABLES, DEFAULT_LEVEL_SYS_CLASSIFY, DEFAULT_LEVEL_SYS_REWARD_COLUMN, DEFAULT_LEVEL_SYS_MAX_LVL, DEFAULT_ROAD_GROW_LEVEL_TYPE, describeLevelRewardItems, createLevelRewardConfig, loadLevelRewardConfig } from "./level-reward-config.mjs";
export { resolveLevelRewardSettings, getLevelRewardProgress } from "./level-reward-progress.mjs";

export const DEFAULT_MAX_CLAIMS_PER_ROUND = 5;
export const LEVEL_REWARD_FAILURE_COOLDOWN_MS = 10 * 60 * 1000;

export function createLevelRewardClaimTracker() {
  return { claimed: new Set(), cooldownUntil: new Map() };
}

function isActionBlocked(action, tracker, nowMs) {
  if (!tracker) return false;
  if (tracker.claimed?.has(action.key)) return true;
  const until = tracker.cooldownUntil?.get(action.key);
  return Number.isFinite(until) && until > nowMs;
}

/**
 * 纯函数：算「本轮可补领清单」。
 * 已领判定：lvlRwds/recvMap 缺失 => unknown => 一律不领；存在但为空 => 视为全部未领。
 */
export function summarizeLevelRewardStatus(sync, options = {}) {
  const config = options.config || loadLevelRewardConfig(options.configPath);
  const settings = resolveLevelRewardSettings(options.settings);
  const nowMs = toNumber(options.nowMs, Date.now());
  const tracker = options.tracker || null;
  const maxActions = toNumber(options.maxPerRound, DEFAULT_MAX_CLAIMS_PER_ROUND);
  const progress = getLevelRewardProgress(sync, { classify: config.classify });
  const levelSys = buildSysEntries(config, progress, settings);
  const roadGrow = buildRoadEntries(config, progress, settings);
  const candidates = [
    ...levelSys.filter((entry) => entry.claimable).map((entry) => toSysAction(config, entry)),
    ...roadGrow.filter((entry) => entry.claimable).map((entry) => toRoadAction(entry)),
  ];
  const actions = candidates.filter((action) => !isActionBlocked(action, tracker, nowMs));
  const limited = maxActions != null && maxActions >= 0
    ? actions.slice(0, Math.floor(maxActions))
    : actions;
  const sysProgressKnown = progress.sys.known;
  const roadProgressKnown = progress.roadGrow.known;
  let status = "idle";
  let statusText = "暂无可补领档位";
  if (!config.available) {
    status = "unavailable";
    statusText = "缺少等级奖励配置";
  } else if (!sysProgressKnown && !roadProgressKnown) {
    status = "unknown";
    statusText = "等级奖励进度未知，保守不领";
  } else if (limited.length) {
    status = "ready";
    statusText = `可补领 ${limited.length} 项`;
  }
  return {
    configAvailable: config.available,
    configSourcePath: config.sourcePath,
    maxLvl: config.maxLvl,
    classify: config.classify,
    settings,
    levelSys,
    roadGrow,
    candidates,
    actions: limited,
    pendingCount: limited.length,
    candidateCount: candidates.length,
    sysProgressKnown,
    roadProgressKnown,
    sysLevel: progress.sys.level,
    currentLevel: progress.roadGrow.currentLevel,
    currentLevelSource: progress.roadGrow.levelSource,
    status,
    statusText,
  };
}

export function getAutoClaimLevelRewardActions(status, options = {}) {
  if (!Array.isArray(status?.actions)) return [];
  const maxActions = toNumber(options.maxActions, null);
  const actions = status.actions.map((action) => ({ ...action }));
  return maxActions != null && maxActions >= 0 ? actions.slice(0, Math.floor(maxActions)) : actions;
}

/** 只发一次领取请求；失败返回 {ok:false,error}，不抛（与 video-reward 的注入式 helper 一致）。 */
export async function claimLevelRewardAction({ action, request } = {}) {
  if (typeof request !== "function") throw new Error("request function is required");
  if (!action?.iface) throw new Error("level reward action iface is required");
  try {
    const result = await request(action.iface, action.args || {}, `${action.iface} failed`);
    return { ok: true, action, result, value: result?.value ?? null };
  } catch (error) {
    return { ok: false, action, error };
  }
}

/**
 * 单轮补领：计划 -> 逐条请求 -> 成功记账/失败进入 10 分钟冷却。
 * request/log/tracker 全部注入，便于 dryrun 接线与单测（mock request）复用同一实现。
 */
export async function runLevelRewardClaimRound(options = {}) {
  const { request, log } = options;
  const emit = typeof log === "function" ? log : () => {};
  const nowMs = toNumber(options.nowMs, Date.now());
  const tracker = options.tracker || createLevelRewardClaimTracker();
  const mergeSync = typeof options.mergeSync === "function" ? options.mergeSync : null;
  let sync = options.sync ?? null;
  const status = summarizeLevelRewardStatus(sync, {
    config: options.config,
    configPath: options.configPath,
    settings: options.settings,
    maxPerRound: options.maxPerRound,
    tracker,
    nowMs,
  });
  const bothDisabled = !status.settings.claimLevelSysReward
    && !status.settings.claimRoadGrowReward;
  if (bothDisabled) {
    // 两个开关都关时必须**一个请求都不发**（含不订阅 sync），只留一行诊断日志。
    // 这条与 video-reward 的历史教训直接相关：状态文档显示「关」但代码照发。
    emit({
      step: "levelRewardPlan",
      cycle: options.cycle ?? null,
      status: "disabled",
      statusText: "等级奖励补领已关闭（默认关闭，待实机验证）",
      sysProgressKnown: status.sysProgressKnown,
      roadProgressKnown: status.roadProgressKnown,
      sysLevel: status.sysLevel,
      currentLevel: status.currentLevel,
      maxLvl: status.maxLvl,
      candidateCount: 0,
      planCount: 0,
      claimLevelSysReward: false,
      claimRoadGrowReward: false,
      candidates: [],
    });
    return {
      status: { ...status, status: "disabled", statusText: "等级奖励补领已关闭（默认关闭，待实机验证）", candidates: [], actions: [], pendingCount: 0 },
      syncValue: sync,
      claimed: [],
      failed: [],
      claimedCount: 0,
      failedCount: 0,
      disabled: true,
    };
  }
  emit({
    step: "levelRewardPlan",
    cycle: options.cycle ?? null,
    status: status.status,
    statusText: status.statusText,
    sysProgressKnown: status.sysProgressKnown,
    roadProgressKnown: status.roadProgressKnown,
    sysLevel: status.sysLevel,
    currentLevel: status.currentLevel,
    maxLvl: status.maxLvl,
    candidateCount: status.candidateCount,
    planCount: status.pendingCount,
    claimLevelSysReward: status.settings.claimLevelSysReward,
    claimRoadGrowReward: status.settings.claimRoadGrowReward,
    candidates: status.candidates.map((action) => ({
      kind: action.kind,
      tier: action.tier,
      nodeId: action.nodeId ?? null,
      iface: action.iface,
      args: action.args,
      items: action.itemsText,
    })),
  });
  const claimed = [];
  const failed = [];
  for (const action of status.actions) {
    const outcome = await claimLevelRewardAction({ action, request });
    if (outcome.ok) {
      claimed.push(action);
      tracker.claimed.add(action.key);
      tracker.cooldownUntil.delete(action.key);
      if (mergeSync && isPlainObject(outcome.value)) sync = mergeSync(sync, outcome.value);
      emit({
        step: "levelRewardClaim",
        cycle: options.cycle ?? null,
        kind: action.kind,
        tier: action.tier,
        nodeId: action.nodeId ?? null,
        iface: action.iface,
        args: action.args,
        items: action.itemsText,
        dsName: outcome.result?.dsName ?? null,
        err: null,
      });
      continue;
    }
    failed.push(action);
    tracker.cooldownUntil.set(action.key, nowMs + LEVEL_REWARD_FAILURE_COOLDOWN_MS);
    emit({
      step: "levelRewardClaimFailed",
      cycle: options.cycle ?? null,
      kind: action.kind,
      tier: action.tier,
      nodeId: action.nodeId ?? null,
      iface: action.iface,
      args: action.args,
      cooldownMs: LEVEL_REWARD_FAILURE_COOLDOWN_MS,
      message: String(outcome.error?.message || outcome.error),
    });
  }
  return {
    status,
    syncValue: sync,
    claimed,
    failed,
    claimedCount: claimed.length,
    failedCount: failed.length,
  };
}
