import fs from "node:fs";
import path from "node:path";

import {
  EXPERIENCE_GUARD_MODES,
  DEFAULT_EXPERIENCE_GUARD_MODE,
  DEFAULT_EXPERIENCE_GUARD_MAX_AUTO_FOLLOW_LEVEL_JUMP,
  DEFAULT_EXPERIENCE_GUARD_MAX_AUTO_FOLLOW_EXP_MULTIPLIER,
  normalizeExperienceGuardMode,
  normalizeMaxAutoFollowLevelJump,
  normalizeMaxAutoFollowExpMultiplier,
  normalizeProfileId,
  clone,
} from "./experience-guard-common.mjs";
import {
  resolveExperienceGuardRearmPath,
  resolveExperienceGuardSettlementRecoveryPath,
} from "./experience-guard-paths.mjs";
import { createExperienceGuardStateStore } from "./experience-guard-state-store.mjs";
import { createExperienceGuardFollowMode } from "./experience-guard-state-follow-mode.mjs";
import { createExperienceGuardObserve } from "./experience-guard-state-observe.mjs";
import { createExperienceGuardSettlementActions } from "./experience-guard-state-settlement-actions.mjs";

export function createPersistentExperienceLevelGuard({
  profileId: rawProfileId = "default",
  statePath = null,
  rearmPath = null,
  requireIdentity = false,
  // 默认 protect（现状）：调用方不传模式时行为与旧版本完全一致。
  experienceGuardMode = DEFAULT_EXPERIENCE_GUARD_MODE,
  // follow 模式安全阀（口径见上方常量注释）：
  //   单次观察等级跳跃 >= maxAutoFollowLevelJump 即熔断（默认 5 级）；
  //   单次动作经验 >= 当前等级所需经验 × maxAutoFollowExpMultiplier 即熔断（默认 10 倍）。
  maxAutoFollowLevelJump = DEFAULT_EXPERIENCE_GUARD_MAX_AUTO_FOLLOW_LEVEL_JUMP,
  maxAutoFollowExpMultiplier = DEFAULT_EXPERIENCE_GUARD_MAX_AUTO_FOLLOW_EXP_MULTIPLIER,
  // 可选事件回调：目前只发 experienceGuardAutoFollow（自动跟进）日志。
  // 回调异常绝不影响布防状态机（日志失败不能拖垮收益保护）。
  onEvent = null,
  nowFn = Date.now,
  fileSystem = fs,
} = {}) {
  const profileId = normalizeProfileId(rawProfileId);
  const defaultGuardMode = normalizeExperienceGuardMode(experienceGuardMode);
  const autoFollowMaxLevelJump = normalizeMaxAutoFollowLevelJump(maxAutoFollowLevelJump);
  const autoFollowMaxExpMultiplier = normalizeMaxAutoFollowExpMultiplier(
    maxAutoFollowExpMultiplier,
  );
  const emitGuardEvent = (event) => {
    if (typeof onEvent !== "function") return;
    try {
      onEvent(event);
    } catch {
      // 事件回调只用于记录日志，失败必须静默，不能影响布防状态推进。
    }
  };
  const resolvedStatePath = statePath ? path.resolve(String(statePath)) : null;
  const resolvedRearmPath = resolvedStatePath
    ? resolveExperienceGuardRearmPath({ rearmPath, statePath: resolvedStatePath, profileId })
    : null;
  const initializedPath = resolvedStatePath
    ? `${resolvedStatePath}.initialized.json`
    : null;
  const settlementPendingPath = resolvedStatePath
    ? `${resolvedStatePath}.settlement-pending.json`
    : null;
  const settlementRecoveryPath = resolvedStatePath
    ? resolveExperienceGuardSettlementRecoveryPath({
        statePath: resolvedStatePath,
        profileId,
      })
    : null;

  // 共享上下文：不可变配置在左，5 个可变运行时字段在右（原闭包变量集中挂在 ctx 上）。
  const ctx = {
    profileId,
    defaultGuardMode,
    autoFollowMaxLevelJump,
    autoFollowMaxExpMultiplier,
    requireIdentity,
    nowFn,
    fileSystem,
    emitGuardEvent,
    resolvedStatePath,
    resolvedRearmPath,
    initializedPath,
    settlementPendingPath,
    settlementRecoveryPath,
    state: null,
    lastDiskText: null,
    hadPersistedState: false,
    writeFailure: null,
    ownedSettlementRequestId: null,
  };

  const stateStore = createExperienceGuardStateStore(ctx);
  const followMode = createExperienceGuardFollowMode(ctx);
  const { observeAuthoritative } = createExperienceGuardObserve({
    ctx,
    store: stateStore,
    follow: followMode,
  });
  const {
    beginProtectedAction,
    completeProtectedAction,
    cancelProtectedActionBeforeSend,
    markProtectedActionUncertain,
    recordProtectedActionCheck,
    resolveProtectedAction,
  } = createExperienceGuardSettlementActions({ ctx, store: stateStore });
  const {
    readDisk,
    readPendingSettlement,
    readPendingSettlementRecovery,
    readPendingRearm,
  } = stateStore;

  const getDecision = ({ enabled = true, mode = null } = {}) => {
    readDisk();
    const guardMode = normalizeExperienceGuardMode(mode ?? defaultGuardMode);
    // follow 模式额外信息：阈值被忽略、熔断是否由安全阀（异常跳跃）触发。
    // protect 模式的返回对象保持与旧版本完全一致（不新增字段）。
    const followExtra = guardMode === EXPERIENCE_GUARD_MODES.FOLLOW
      ? {
          mode: guardMode,
          thresholdIgnored: true,
        }
      : {};
    if (!enabled) {
      return {
        blocked: false,
        reason: "experience-level-guard-disabled",
        state: clone(ctx.state),
        ...followExtra,
      };
    }
    if (ctx.state?.invalid) {
      return {
        blocked: true,
        reason: ctx.state.invalidReason || "experience-guard-state-invalid",
        state: clone(ctx.state),
        ...followExtra,
      };
    }
    if (ctx.state?.breached) {
      return {
        blocked: true,
        reason: "experience-level-ceiling-breached",
        state: clone(ctx.state),
        ...(guardMode === EXPERIENCE_GUARD_MODES.FOLLOW
          ? { autoFollowAnomaly: ctx.state.breachEvidence?.autoFollowAnomaly === true }
          : {}),
        ...followExtra,
      };
    }
    return {
      blocked: false,
      reason: ctx.state?.ceilingLevel == null
        ? "experience-level-ceiling-unarmed"
        : "experience-level-ceiling-ok",
      state: clone(ctx.state),
      ...followExtra,
    };
  };

  readDisk();
  return Object.freeze({
    profileId,
    statePath: resolvedStatePath,
    rearmPath: resolvedRearmPath,
    settlementPendingPath,
    settlementRecoveryPath,
    observeAuthoritative,
    getDecision,
    beginProtectedAction,
    completeProtectedAction,
    cancelProtectedActionBeforeSend,
    markProtectedActionUncertain,
    // 只读观测快照：同一批读取同时决定 state 的临时 invalid 投影与各 pending 字段。
    // 仅供 GET 展示；不写盘、不改变保护判定，并强制重读排除构造期瞬时视图的影响。
    getObservationSnapshot() {
      const pendingSettlement = readPendingSettlement();
      const pendingRearm = readPendingRearm();
      const pendingSettlementRecovery = readPendingSettlementRecovery();
      readDisk(pendingSettlement, true);
      return {
        state: clone(ctx.state),
        pendingRearm: clone(pendingRearm),
        pendingSettlement: clone(pendingSettlement),
        pendingSettlementRecovery: clone(pendingSettlementRecovery),
      };
    },
    getPendingSettlement() {
      return clone(readPendingSettlement());
    },
    getPendingSettlementRecovery() {
      return clone(readPendingSettlementRecovery());
    },
    recordProtectedActionCheck,
    resolveProtectedAction,
    getPendingRearm() {
      return clone(readPendingRearm());
    },
    getState() {
      readDisk();
      return clone(ctx.state);
    },
  });
}
