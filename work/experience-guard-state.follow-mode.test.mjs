import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  createExperienceGuardRearmRequest,
  createExperienceGuardSettlementRecoveryRequest,
  createPersistentExperienceLevelGuard,
  resolveExperienceGuardStatePath,
} from "./experience-guard-state.mjs";

function createModeGuard(t, mode, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "experience-level-guard-mode-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let nowMs = Date.parse("2026-08-11T00:00:00.000Z");
  const statePath = path.join(dir, "mode.json");
  const events = [];
  const create = (overrides = {}) => createPersistentExperienceLevelGuard({
    profileId: "mode",
    statePath,
    experienceGuardMode: mode,
    onEvent: (event) => events.push(event),
    nowFn: () => nowMs++,
    ...options,
    ...overrides,
  });
  return { dir, statePath, create, events };
}

test("follow mode auto-follows a single level gain without breaching", (t) => {
  const { create, events, statePath } = createModeGuard(t, "follow");
  const guard = create();

  guard.observeAuthoritative({
    level: 5,
    currentExp: 147,
    requiredExp: 3_250,
    enabled: true,
    source: "account-session-start",
  });
  assert.equal(guard.getState().ceilingLevel, 5);

  const followed = guard.observeAuthoritative({
    level: 6,
    currentExp: 80,
    requiredExp: 4_000,
    enabled: true,
    source: "gs.usrLand.harvest",
  });
  assert.equal(followed.breached, false);
  assert.equal(followed.ceilingLevel, 6);
  assert.equal(followed.armedLevel, 6);
  assert.equal(followed.autoFollowCount, 1);
  assert.equal(typeof followed.lastAutoFollowAt, "string");
  assert.deepEqual(followed.lastAutoFollow, {
    fromLevel: 5,
    toLevel: 6,
    source: "gs.usrLand.harvest",
    observedAt: followed.lastAutoFollowAt,
  });

  const decision = guard.getDecision({ enabled: true, mode: "follow" });
  assert.equal(decision.blocked, false);
  assert.equal(decision.mode, "follow");
  assert.equal(decision.reason, "experience-level-ceiling-ok");

  assert.equal(events.length, 1);
  assert.deepEqual(events[0], {
    step: "experienceGuardAutoFollow",
    profileId: "mode",
    fromLevel: 5,
    toLevel: 6,
    source: "gs.usrLand.harvest",
    observedAt: followed.lastAutoFollowAt,
  });

  // 跟进结果落盘：重启后 ceiling 仍是 6，不会回退
  const restarted = create();
  assert.equal(restarted.getState().ceilingLevel, 6);
  assert.equal(restarted.getState().autoFollowCount, 1);
  assert.equal(restarted.getDecision({ enabled: true }).blocked, false);
  assert.equal(fs.existsSync(statePath), true);
});

test("follow mode follows a two-to-four level gain because low levels level fast", (t) => {
  // 用户 2026-12-09 拍板：9905 放开等级后单轮涨 2~3 级是正常现象
  // （公会解锁 = c_task_main#1150001「等级提升至 13 级」，9905 卡 8 级连公会都开不了）。
  const { create, events } = createModeGuard(t, "follow");
  const guard = create();
  guard.observeAuthoritative({
    level: 8, currentExp: 900, requiredExp: 3_250, enabled: true, source: "session-start",
  });

  const jumped = guard.observeAuthoritative({
    level: 11, currentExp: 120, requiredExp: 6_000, enabled: true, source: "gs.usr.lazySync",
  });
  assert.equal(jumped.breached, false);
  assert.equal(jumped.ceilingLevel, 11);
  assert.equal(jumped.armedLevel, 11);
  assert.equal(jumped.autoFollowCount, 1);
  assert.equal(guard.getDecision({ enabled: true, mode: "follow" }).blocked, false);
  assert.equal(events.length, 1);
  assert.equal(events[0].fromLevel, 8);
  assert.equal(events[0].toLevel, 11);
});

test("follow mode still breaches when one observation gains five or more levels", (t) => {
  const { create, events } = createModeGuard(t, "follow");
  const guard = create();
  guard.observeAuthoritative({
    level: 10, currentExp: 100, requiredExp: 5_000, enabled: true, source: "session-start",
  });

  const jumped = guard.observeAuthoritative({
    level: 15, currentExp: 20, requiredExp: 12_000, enabled: true, source: "gs.usr.lazySync",
  });
  assert.equal(jumped.breached, true);
  assert.equal(jumped.ceilingLevel, 10);
  assert.equal(jumped.armedLevel, 10);
  assert.equal(jumped.autoFollowCount ?? 0, 0);
  assert.equal(jumped.breachEvidence.autoFollowAnomaly, true);
  assert.equal(jumped.breachEvidence.autoFollowAnomalyReason, "experience-guard-auto-follow-level-jump");
  assert.equal(jumped.breachEvidence.jumpLevels, 5);

  const decision = guard.getDecision({ enabled: true, mode: "follow" });
  assert.equal(decision.blocked, true);
  assert.equal(decision.autoFollowAnomaly, true);
  // 熔断期间不会发「自动跟进」日志
  assert.equal(events.length, 0);

  // 同一等级重复观察不会解除熔断，也不会自动跟进
  const repeated = guard.observeAuthoritative({
    level: 15, currentExp: 25, requiredExp: 12_000, enabled: true, source: "gs.usr.heartTick",
  });
  assert.equal(repeated.breached, true);
  assert.equal(repeated.ceilingLevel, 10);
  assert.equal(guard.getDecision({ enabled: true, mode: "follow" }).blocked, true);
});

test("follow mode breaches when a single action grants an abnormal multiple of the level requirement", (t) => {
  // 经验倍数是比「涨了几级」更稳的标尺：等级越高，同样的绝对经验越不可能是异常。
  const { create, events } = createModeGuard(t, "follow");
  const guard = create();
  guard.observeAuthoritative({
    level: 8, currentExp: 147, requiredExp: 5_000, enabled: true, source: "session-start",
  });

  // 一次动作灌进 100000 经验（= 本级所需 5000 的 20 倍）：封号前兆/数据异常，必须熔断。
  const anomalous = guard.observeAuthoritative({
    level: 9,
    currentExp: 800,
    requiredExp: 6_000,
    enabled: true,
    source: "gs.usrLand.harvest",
    evidence: { actualExpDelta: 100_000, beforeLevel: 8, responseLevel: 9 },
  });
  assert.equal(anomalous.breached, true);
  assert.equal(anomalous.ceilingLevel, 8);
  assert.equal(
    anomalous.breachEvidence.autoFollowAnomalyReason,
    "experience-guard-auto-follow-exp-gain-anomaly",
  );
  assert.equal(anomalous.breachEvidence.jumpLevels, 1);
  assert.equal(anomalous.breachEvidence.expGain, 100_000);
  assert.equal(events.length, 0);
  // 熔断后必须人工重新布防
  assert.equal(guard.getDecision({ enabled: true, mode: "follow" }).blocked, true);
});

test("follow mode tolerates a large but plausible batch reward", (t) => {
  // 系统任务 173 条共 11489 经验：对 8 级所需 5000 只有 ~2.3 倍，属于正常批量奖励。
  const { create } = createModeGuard(t, "follow");
  const guard = create();
  guard.observeAuthoritative({
    level: 8, currentExp: 147, requiredExp: 5_000, enabled: true, source: "session-start",
  });
  const followed = guard.observeAuthoritative({
    level: 9,
    currentExp: 900,
    requiredExp: 6_000,
    enabled: true,
    source: "gs.taskMain.recv",
    evidence: { actualExpDelta: 11_489 },
  });
  assert.equal(followed.breached, false);
  assert.equal(followed.ceilingLevel, 9);
  assert.equal(followed.autoFollowCount, 1);
});

test("follow mode breaches on inconsistent exp-versus-level evidence", (t) => {
  const { create } = createModeGuard(t, "follow");
  const guard = create();
  guard.observeAuthoritative({
    level: 20, currentExp: 100, requiredExp: 5_000, enabled: true, source: "session-start",
  });

  const mismatched = guard.observeAuthoritative({
    // 等级 +1，但当前经验已经 >= 本级升级所需经验：数据自相矛盾。
    level: 21, currentExp: 5_400, requiredExp: 5_000, enabled: true, source: "gs.usrLand.harvest",
  });
  assert.equal(mismatched.breached, true);
  assert.equal(mismatched.ceilingLevel, 20);
  assert.equal(
    mismatched.breachEvidence.autoFollowAnomalyReason,
    "experience-guard-auto-follow-exp-level-mismatch",
  );
});

test("follow mode never counts the same level twice", (t) => {
  const { create, events } = createModeGuard(t, "follow");
  const guard = create();
  guard.observeAuthoritative({
    level: 30, currentExp: 100, requiredExp: 5_000, enabled: true, source: "session-start",
  });
  guard.observeAuthoritative({
    level: 31, currentExp: 200, requiredExp: 6_000, enabled: true, source: "gs.usrLand.harvest",
  });
  const repeated = guard.observeAuthoritative({
    level: 31, currentExp: 260, requiredExp: 6_000, enabled: true, source: "gs.usr.heartTick",
  });
  assert.equal(repeated.ceilingLevel, 31);
  assert.equal(repeated.autoFollowCount, 1);
  assert.equal(events.length, 1);
});

test("an abnormal jump breach needs an explicit rearm before follow mode resumes", (t) => {
  const { create, statePath, events } = createModeGuard(t, "follow");
  const guard = create();
  guard.observeAuthoritative({
    level: 40, currentExp: 100, requiredExp: 5_000, enabled: true, source: "session-start",
  });
  // 一次观察涨 5 级 = 安全阀熔断（默认 maxAutoFollowLevelJump = 5）。
  guard.observeAuthoritative({
    level: 45, currentExp: 10, requiredExp: 12_000, enabled: true, source: "gs.usr.lazySync",
  });
  assert.equal(guard.getDecision({ enabled: true, mode: "follow" }).blocked, true);

  const request = createExperienceGuardRearmRequest({
    profileId: "mode",
    statePath,
    expectedStateRevision: guard.getState().stateRevision,
    confirmed: true,
    requestId: "follow-rearm",
  });
  guard.observeAuthoritative({
    level: 45,
    currentExp: 20,
    requiredExp: 12_000,
    enabled: true,
    source: "explicit-rearm",
    eligibleRearmRequestId: request.requestId,
  });
  const rearmed = guard.getState();
  assert.equal(rearmed.ceilingLevel, 45);
  assert.equal(rearmed.breached, false);

  const followed = guard.observeAuthoritative({
    level: 46, currentExp: 30, requiredExp: 13_000, enabled: true, source: "gs.usrLand.harvest",
  });
  assert.equal(followed.breached, false);
  assert.equal(followed.ceilingLevel, 46);
  assert.equal(followed.autoFollowCount, 1);
  assert.equal(events.length, 1);
});

test("switching an already-breached protect guard to follow adopts the current level", (t) => {
  // 模拟 9905 现状：protect 模式把等级 5 布防后等级涨到 7 触发熔断，
  // 之后权威等级一路到 8。切到 follow 模式后不需要人工重新布防。
  const { create } = createModeGuard(t, "protect");
  const protectGuard = create();
  protectGuard.observeAuthoritative({
    level: 5, currentExp: 900, requiredExp: 3_250, enabled: true, source: "session-start",
  });
  protectGuard.observeAuthoritative({
    level: 7, currentExp: 10, requiredExp: 4_000, enabled: true, source: "gs.usrLand.harvest",
  });
  protectGuard.observeAuthoritative({
    level: 8, currentExp: 147, requiredExp: 5_000, enabled: true, source: "gs.usr.lazySync",
  });
  assert.equal(protectGuard.getState().breached, true);
  assert.equal(protectGuard.getState().ceilingLevel, 5);

  const followGuard = create({ experienceGuardMode: "follow" });
  const adopted = followGuard.observeAuthoritative({
    level: 8,
    currentExp: 147,
    requiredExp: 5_000,
    enabled: true,
    source: "gs.usr.lazySync",
  });
  assert.equal(adopted.breached, false);
  assert.equal(adopted.ceilingLevel, 8);
  assert.equal(adopted.armedLevel, 8);
  assert.equal(adopted.autoFollowCount, 1);
  assert.equal(adopted.lastAutoFollow.fromLevel, 5);
  assert.equal(adopted.lastAutoFollow.toLevel, 8);
  assert.equal(followGuard.getDecision({ enabled: true, mode: "follow" }).blocked, false);
});

test("follow mode adopts a stored breach even when the ceiling already equals the observed level", (t) => {
  const { create } = createModeGuard(t, "protect");
  const protectGuard = create();
  protectGuard.observeAuthoritative({
    level: 50, currentExp: 900, requiredExp: 5_000, enabled: true, source: "session-start",
  });
  protectGuard.observeAuthoritative({
    level: 51, currentExp: 10, requiredExp: 6_000, enabled: true, source: "gs.usrLand.harvest",
  });
  assert.equal(protectGuard.getState().breached, true);

  // 模拟外部把 ceiling 抬到 51（例如另一个会话刚重新布防）但 breach 仍是 true：
  // 直接把落盘状态改成 ceiling=51、breached=true，验证 follow 模式同等级接管熔断。
  const seededPath = path.join(path.dirname(protectGuard.statePath), "mode.json");
  const seeded = JSON.parse(fs.readFileSync(seededPath, "utf8"));
  seeded.ceilingLevel = 51;
  seeded.armedLevel = 51;
  fs.writeFileSync(seededPath, JSON.stringify(seeded, null, 2), "utf8");

  const followGuard = create({ experienceGuardMode: "follow" });
  const adopted = followGuard.observeAuthoritative({
    level: 51, currentExp: 12, requiredExp: 6_000, enabled: true, source: "gs.usr.heartTick",
  });
  assert.equal(adopted.breached, false);
  assert.equal(adopted.ceilingLevel, 51);
  assert.equal(adopted.autoFollowCount ?? 0, 0);
  assert.equal(adopted.lastAutoFollow.adoption, true);
});

test("follow mode honours a configurable abnormal jump threshold", (t) => {
  const { create } = createModeGuard(t, "follow", { maxAutoFollowLevelJump: 3 });
  const guard = create();
  guard.observeAuthoritative({
    level: 60, currentExp: 100, requiredExp: 5_000, enabled: true, source: "session-start",
  });
  const followed = guard.observeAuthoritative({
    level: 62, currentExp: 100, requiredExp: 7_000, enabled: true, source: "gs.usr.lazySync",
  });
  assert.equal(followed.breached, false);
  assert.equal(followed.ceilingLevel, 62);
  assert.equal(followed.autoFollowCount, 1);
});

test("protect mode keeps the legacy breach semantics even when the factory defaults to follow", (t) => {
  const { create } = createModeGuard(t, "follow");
  const guard = create();
  guard.observeAuthoritative({
    level: 70, currentExp: 100, requiredExp: 5_000, enabled: true, source: "session-start",
  });
  // 逐次观察显式声明 protect：必须与旧行为一致（等级 +1 就熔断）。
  const breach = guard.observeAuthoritative({
    level: 71,
    currentExp: 10,
    requiredExp: 6_000,
    enabled: true,
    source: "gs.usrLand.harvest",
    mode: "protect",
  });
  assert.equal(breach.breached, true);
  assert.equal(breach.ceilingLevel, 70);
  assert.equal(breach.autoFollowCount ?? 0, 0);
});

test("follow mode is opt-in: the factory default stays protect", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "experience-level-guard-default-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const guard = createPersistentExperienceLevelGuard({
    profileId: "default-mode",
    statePath: path.join(dir, "default.json"),
  });
  guard.observeAuthoritative({
    level: 80, currentExp: 100, requiredExp: 5_000, enabled: true, source: "session-start",
  });
  const breach = guard.observeAuthoritative({
    level: 81, currentExp: 10, requiredExp: 6_000, enabled: true, source: "gs.usrLand.harvest",
  });
  assert.equal(breach.breached, true);
  assert.equal(guard.getDecision({ enabled: true }).blocked, true);
});
