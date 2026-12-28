// 经验等级布防状态机 —— 持久化层。
// 职责：state 主文件读写与校验、pending 结算副作用文件读写、重新布防请求文件读写。
// 所有可变运行时字段（state / lastDiskText / hadPersistedState / writeFailure / ownedSettlementRequestId）
// 统一挂在共享上下文 ctx 上，由工厂函数统一持有；本模块只读写，不拥有语义（避免扫描器把注释里的名字当成未导入引用）。
import {
  timestamp,
} from "./experience-guard-common.mjs";
import {
  atomicWriteJson,
} from "./experience-guard-paths.mjs";
import {
  validateState,
  validateRearmRequest,
  validateSettlementRecoveryRequest,
  invalidState,
} from "./experience-guard-validation.mjs";

export function createExperienceGuardStateStore(ctx) {
  const {
    profileId,
    nowFn,
    fileSystem,
    resolvedStatePath,
    resolvedRearmPath,
    initializedPath,
    settlementPendingPath,
    settlementRecoveryPath,
  } = ctx;

  const readPendingSettlement = () => {
    if (!settlementPendingPath) return null;
    try {
      const parsed = JSON.parse(fileSystem.readFileSync(settlementPendingPath, "utf8"));
      if (
        !parsed
        || typeof parsed !== "object"
        || Array.isArray(parsed)
        || String(parsed.profileId) !== profileId
        || typeof parsed.requestId !== "string"
        || !parsed.requestId
      ) {
        return {
          invalid: true,
          profileId,
          reason: "experience-guard-settlement-pending-invalid",
        };
      }
      return {
        ...parsed,
        status: parsed.status || "in-flight",
        actionArgs: parsed.actionArgs ?? null,
        actionEvidence: parsed.actionEvidence ?? null,
      };
    } catch (error) {
      if (error?.code === "ENOENT") return null;
      return {
        invalid: true,
        profileId,
        reason: `experience-guard-settlement-pending-read-failed:${error?.code || error?.message || "unknown"}`,
      };
    }
  };

  const readPendingSettlementRecovery = () => {
    if (!settlementRecoveryPath) return null;
    try {
      const parsed = JSON.parse(fileSystem.readFileSync(settlementRecoveryPath, "utf8"));
      return validateSettlementRecoveryRequest(parsed, profileId)
        ? parsed
        : { invalid: true, reason: "experience-guard-settlement-recovery-invalid" };
    } catch (error) {
      if (error?.code === "ENOENT") return null;
      return {
        invalid: true,
        reason: `experience-guard-settlement-recovery-read-failed:${error?.code || error?.message || "unknown"}`,
      };
    }
  };

  const writePendingSettlement = (pending) => {
    if (!settlementPendingPath) return null;
    const text = atomicWriteJson(fileSystem, settlementPendingPath, pending, nowFn);
    const verified = JSON.parse(fileSystem.readFileSync(settlementPendingPath, "utf8"));
    if (
      !verified
      || verified.profileId !== profileId
      || verified.requestId !== pending.requestId
    ) {
      throw new Error("Experience guard settlement verification failed");
    }
    return { ...verified, actionArgs: verified.actionArgs ?? null };
  };

  const applyPendingSettlement = (pending = readPendingSettlement()) => {
    if (!pending) return null;
    if (!pending.invalid && pending.requestId === ctx.ownedSettlementRequestId) return pending;
    if (
      ctx.state?.invalid
      && ctx.state.invalidReason
      && ctx.state.invalidReason !== "experience-guard-settlement-unresolved"
      && !String(ctx.state.invalidReason).startsWith("experience-guard-settlement-pending-")
    ) {
      return pending;
    }
    ctx.state = invalidState(
      profileId,
      pending.invalid
        ? pending.reason
        : "experience-guard-settlement-unresolved",
      nowFn,
      ctx.state,
    );
    return pending;
  };

  // 只读观测可传入已读出的 pending；默认路径仍自行读取并保持原有时序。
  const readDisk = (pendingBeforeRead, forceReload = false) => {
    if (ctx.writeFailure) return ctx.state;
    if (!resolvedStatePath) return ctx.state;
    if (pendingBeforeRead === undefined) {
      pendingBeforeRead = readPendingSettlement();
    }
    let text;
    try {
      text = fileSystem.readFileSync(resolvedStatePath, "utf8");
    } catch (error) {
      if (error?.code === "ENOENT") {
        if (ctx.hadPersistedState || (initializedPath && fileSystem.existsSync(initializedPath))) {
          ctx.state = invalidState(profileId, "experience-guard-state-missing", nowFn, ctx.state);
        }
        ctx.lastDiskText = null;
        applyPendingSettlement(pendingBeforeRead);
        return ctx.state;
      }
      ctx.state = invalidState(
        profileId,
        `experience-guard-state-read-failed:${error?.code || error?.message || "unknown"}`,
        nowFn,
        ctx.state,
      );
      applyPendingSettlement(pendingBeforeRead);
      return ctx.state;
    }
    ctx.hadPersistedState = true;
    if (forceReload || text !== ctx.lastDiskText) {
      ctx.lastDiskText = text;
      try {
        const parsed = JSON.parse(text);
        ctx.state = validateState(parsed, profileId)
          ? parsed
          : invalidState(profileId, "experience-guard-state-invalid", nowFn, ctx.state);
      } catch {
        ctx.state = invalidState(profileId, "experience-guard-state-invalid-json", nowFn, ctx.state);
      }
    }
    applyPendingSettlement(pendingBeforeRead);
    return ctx.state;
  };

  const writeState = (next) => {
    ctx.state = next;
    if (!resolvedStatePath) return ctx.state;
    try {
      const text = atomicWriteJson(fileSystem, resolvedStatePath, next, nowFn);
      const verified = JSON.parse(fileSystem.readFileSync(resolvedStatePath, "utf8"));
      if (!validateState(verified, profileId) || verified.stateRevision !== next.stateRevision) {
        throw new Error("Experience guard state verification failed");
      }
      if (initializedPath && !fileSystem.existsSync(initializedPath)) {
        atomicWriteJson(fileSystem, initializedPath, {
          version: 1,
          profileId,
          initializedAt: next.updatedAt || timestamp(nowFn),
        }, nowFn);
      }
      ctx.lastDiskText = text;
      ctx.hadPersistedState = true;
      ctx.writeFailure = null;
    } catch (error) {
      ctx.writeFailure = error;
      ctx.state = invalidState(
        profileId,
        `experience-guard-state-write-failed:${error?.code || error?.message || "unknown"}`,
        nowFn,
        next,
      );
    }
    return ctx.state;
  };

  const readPendingRearm = () => {
    if (!resolvedRearmPath) return null;
    try {
      const parsed = JSON.parse(fileSystem.readFileSync(resolvedRearmPath, "utf8"));
      return validateRearmRequest(parsed, profileId)
        ? parsed
        : { invalid: true, reason: "experience-guard-rearm-invalid" };
    } catch (error) {
      if (error?.code === "ENOENT") return null;
      return {
        invalid: true,
        reason: `experience-guard-rearm-read-failed:${error?.code || error?.message || "unknown"}`,
      };
    }
  };

  const removeAppliedRearm = () => {
    if (!resolvedRearmPath) return;
    fileSystem.rmSync(resolvedRearmPath, { force: true });
  };

  return {
    readDisk,
    writeState,
    readPendingSettlement,
    readPendingSettlementRecovery,
    writePendingSettlement,
    applyPendingSettlement,
    readPendingRearm,
    removeAppliedRearm,
  };
}
