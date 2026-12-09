// 账号删除/重置的静止性检查与停止协调。
import fs from "node:fs/promises";
import { withTimeout } from "./server-helpers.mjs";

export function createProfileDelete(ctx) {
  const {
    deleteQuiescenceTimeoutMs,
    deleteQuiescencePollMs,
    deleteStopTimeoutMs,
    deleteQuiescenceProbeTimeoutMs,
    runner,
  } = ctx;

  async function assertProfileResetQuiescent(profileId, resetPlan) {
    const runtime = await (runner.snapshot ? runner.snapshot() : runner.runtime());
    const target = resetPlan?.targets?.find((candidate) => candidate.profileId === profileId);
    const unresolvedActiveArtifact = target?.artifacts?.find((artifact) => artifact.kind === "active-task") || null;
    const desiredArtifact = target?.artifacts?.find((artifact) => artifact.kind === "desired-run") || null;
    let persistedDesired = null;
    if (desiredArtifact) {
      try {
        persistedDesired = JSON.parse(await fs.readFile(desiredArtifact.path, "utf8"));
      } catch (error) {
        if (error?.code !== "ENOENT") persistedDesired = { desiredState: "unresolved" };
      }
    }
    const active = runtime.activeByProfile?.[profileId]
      || runtime.activeTasks?.find((task) => task.profileId === profileId)
      || (runtime.active?.profileId === profileId ? runtime.active : null)
      || (runtime.activeTask?.task?.profileId === profileId ? runtime.activeTask : null);
    const recovery = runtime.recoveryByProfile?.[profileId]
      || runtime.desiredRuns?.find((record) => record.profileId === profileId)
      || null;
    const desiredState = recovery?.desiredState || persistedDesired?.desiredState || null;
    const recoveryStatus = String(recovery?.recoveryStatus || "").toLowerCase();
    const recoveryBlocking = recovery?.recoveryPending === true
      || ["scheduled", "starting", "running"].includes(recoveryStatus);
    if (!active && !unresolvedActiveArtifact && desiredState !== "running" && desiredState !== "unresolved" && !recoveryBlocking) return;
    const error = new Error("请先停止账号任务，并等待自动恢复和 active-task 状态完全收敛后再重置凭据");
    error.statusCode = 409;
    error.code = "PROFILE_RESET_REQUIRES_STOP";
    error.active = active || undefined;
    error.recovery = recovery || undefined;
    error.desiredState = desiredState || undefined;
    throw error;
  }

  async function inspectProfileDeleteQuiescence(profileId, deletePlan) {
    const runtime = await (runner.snapshot ? runner.snapshot() : runner.runtime());
    const target = deletePlan?.targets?.find((candidate) => candidate.profileId === profileId) || null;
    const unresolvedActiveArtifact = target?.artifacts?.find((artifact) => artifact.kind === "active-task") || null;
    const desiredArtifact = target?.artifacts?.find((artifact) => artifact.kind === "desired-run") || null;
    let persistedDesired = null;
    if (desiredArtifact) {
      try {
        persistedDesired = JSON.parse(await fs.readFile(desiredArtifact.path, "utf8"));
      } catch (error) {
        if (error?.code !== "ENOENT") persistedDesired = { desiredState: "unresolved" };
      }
    }
    const active = runtime.activeByProfile?.[profileId]
      || runtime.activeTasks?.find((task) => task.profileId === profileId)
      || (runtime.active?.profileId === profileId ? runtime.active : null)
      || (runtime.activeTask?.task?.profileId === profileId ? runtime.activeTask : null);
    const recovery = runtime.recoveryByProfile?.[profileId]
      || runtime.desiredRuns?.find((record) => record.profileId === profileId)
      || null;
    const desiredState = recovery?.desiredState || persistedDesired?.desiredState || null;
    const recoveryStatus = String(recovery?.recoveryStatus || "").toLowerCase();
    const recoveryBlocking = recovery?.recoveryPending === true
      || ["scheduled", "starting", "running"].includes(recoveryStatus);
    const quiescent = !active
      && !unresolvedActiveArtifact
      && desiredState !== "running"
      && desiredState !== "unresolved"
      && !recoveryBlocking;
    return { quiescent, active: active || null, recovery, desiredState };
  }

  async function assertProfileDeleteQuiescent(profileId, deletePlan) {
    const state = await inspectProfileDeleteQuiescenceBounded(profileId, deletePlan);
    if (state.quiescent) return;
    throw profileDeleteRequiresStopError(state);
  }

  async function waitForProfileDeleteQuiescence(profileId) {
    const deadline = Date.now() + deleteQuiescenceTimeoutMs;
    for (;;) {
      const state = await inspectProfileDeleteQuiescenceBounded(profileId, null);
      if (state.quiescent) return;
      if (Date.now() >= deadline) throw profileDeleteRequiresStopError(state);
      await new Promise((resolve) => setTimeout(resolve, deleteQuiescencePollMs));
    }
  }

  // runner.snapshot() 会枚举系统进程；底层调用若卡住，这里必须有上限，
  // 否则删除请求会一直持有该 profile 的串行队列。
  async function inspectProfileDeleteQuiescenceBounded(profileId, deletePlan) {
    return await withTimeout(
      inspectProfileDeleteQuiescence(profileId, deletePlan),
      deleteQuiescenceProbeTimeoutMs,
      () => profileDeleteQuiescenceTimeoutError(),
    );
  }

  async function stopProfileForDelete(profileId) {
    try {
      await withTimeout(
        Promise.resolve().then(() => runner.stop(profileId)),
        deleteStopTimeoutMs,
        () => {
          const error = new Error("停止账号任务超时");
          error.code = "PROFILE_DELETE_STOP_TIMEOUT";
          return error;
        },
      );
    } catch (error) {
      // 与原有行为一致：停止失败不直接中断删除，交给静止检查判定；
      // 超时只记录告警，避免删除请求无限等待。
      if (error?.code === "PROFILE_DELETE_STOP_TIMEOUT") {
        console.warn(JSON.stringify({
          step: "profileDeleteStopTimeout",
          profileId,
          timeoutMs: deleteStopTimeoutMs,
        }));
      }
    }
  }

  function profileDeleteQuiescenceTimeoutError() {
    const error = new Error("检查账号运行状态超时，无法确认账号已静止，请稍后重试");
    error.statusCode = 503;
    error.code = "PROFILE_DELETE_QUIESCENCE_TIMEOUT";
    return error;
  }

  function profileDeleteOperationTimeoutError() {
    const error = new Error("删除账号超时，操作未完成，请稍后重试");
    error.statusCode = 503;
    error.code = "PROFILE_DELETE_TIMEOUT";
    return error;
  }

  function profileDeleteRequiresStopError(state) {
    const error = new Error("请先停止账号任务，并等待运行状态完全收敛后再删除账号");
    error.statusCode = 409;
    error.code = "PROFILE_DELETE_REQUIRES_STOP";
    error.active = state.active || undefined;
    error.recovery = state.recovery || undefined;
    error.desiredState = state.desiredState || undefined;
    return error;
  }

  return { assertProfileResetQuiescent, inspectProfileDeleteQuiescence, assertProfileDeleteQuiescent, waitForProfileDeleteQuiescence, inspectProfileDeleteQuiescenceBounded, stopProfileForDelete, profileDeleteQuiescenceTimeoutError, profileDeleteOperationTimeoutError, profileDeleteRequiresStopError };
}
