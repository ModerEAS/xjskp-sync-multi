// AUTO_ONLY=flower-rack 最小隔离门的纯判定与受限动作执行。
//
// 目标：只验证 300206（素蓝青釉 + 黄郁金香/紫罗兰/紫桔梗）的 2 组/24 件与显式单架 1 组/12 件路径。
// 设计依据：docs/specs/2026-12-23-resource-maximization/flower-rack-preflight.md §4.1。
// 约束：
//   - 不读账号设置做写入；不改变默认值；不开启自动选艺。
//   - 自动推荐会随库存/收益变化（不保证给出 300206）；本隔离门仍只固定 300206。
//     显式设置 300206（targetArtSource='profile'）与自动选中 300206（'auto'）都允许。
//   - 阈值只接受显式 2 组/24 件或 1 组/12 件；混合、其它组数与件数一律拒绝。
//   - 只允许 3 个既有接口：gs.flowerArt.makeFlowerArt、gs.flowerRack.sellOneKey、
//     gs.flowerRack.recvSellMoney。任何其它动作/接口/参数在发送前拒绝。
//   - 动作执行不 catch：首条失败/超时直接抛出，后续动作不再发送，不重试。
//   - 本模块无模块级可变状态。

import { readProfileAutomationSettings } from "./automation-settings-normalize.mjs";
import { FLOWER_RACK_IFACES } from "./flower-rack-constants.mjs";
import { summarizeFlowerRackStatus } from "./flower-rack-state.mjs";
import { flowerRackActionLocalDeltas } from "./garden-flower-rack-line.mjs";
import { requestSync } from "./game-protocol-gateway.mjs";
import { mergeGameSync } from "./garden-state.mjs";
import { applyLocalItemDeltasForUnchanged } from "./garden-item-utils.mjs";

export const FLOWER_RACK_ONLY_PHASE_ENV = "FLOWER_RACK_ONLY_PHASE";
export const FLOWER_RACK_ALLOW_DOUBLE_GOLD_ENV = "FLOWER_RACK_ALLOW_DOUBLE_GOLD";
export const FLOWER_RACK_ONLY_TARGET_ART_ID = 300206;
export const FLOWER_RACK_ONLY_TARGET_VASE_ID = 3002;
export const FLOWER_RACK_ONLY_TARGET_FLOWER_IDS = Object.freeze([23006, 23007, 23005]);
export const FLOWER_RACK_ONLY_GROUP_SIZE = 12;
export const FLOWER_RACK_ONLY_MAKE_COUNT = 24;
export const FLOWER_RACK_ONLY_RACK_IDS = Object.freeze([1, 2]);
export const FLOWER_RACK_ONLY_MIN_INTERVAL_MS = 3000;
export const FLOWER_RACK_ONLY_MODES = Object.freeze({
  twoRacks24: Object.freeze({
    name: "twoRacks24",
    targetGroups: 2,
    requiredArtCount: 24,
    sellMapRackIds: Object.freeze([1, 2]),
  }),
  oneRack12: Object.freeze({
    name: "oneRack12",
    targetGroups: 1,
    requiredArtCount: 12,
    sellMapRackIds: Object.freeze([1]),
  }),
});

export const FLOWER_RACK_ONLY_PHASES = Object.freeze({
  make: Object.freeze({
    name: "make",
    maxBusinessActions: 1,
    maxQueueRequests: 5,
    allowedIfaces: Object.freeze([FLOWER_RACK_IFACES.makeFlowerArt]),
  }),
  sell: Object.freeze({
    name: "sell",
    maxBusinessActions: 1,
    maxQueueRequests: 5,
    allowedIfaces: Object.freeze([FLOWER_RACK_IFACES.sellOneKey]),
  }),
  collect: Object.freeze({
    name: "collect",
    maxBusinessActions: 2,
    maxQueueRequests: 6,
    allowedIfaces: Object.freeze([FLOWER_RACK_IFACES.recvSellMoney]),
  }),
});

function gateError(code, message, reasons) {
  const error = new Error(message);
  error.code = code;
  error.reasons = reasons;
  return error;
}

function isExactNumber(value, expected) {
  return typeof value === "number" && Number.isFinite(value) && value === expected;
}

function sameNumberArray(value, expected) {
  return Array.isArray(value)
    && value.length === expected.length
    && value.every((item, index) => item === expected[index]);
}

function parseExplicitEnvNumber(raw) {
  if (raw == null || raw === "") return NaN;
  if (typeof raw !== "string" && typeof raw !== "number") return NaN;
  return Number(raw);
}

function formatExpectedSellMap(mode) {
  return `{${mode.sellMapRackIds.map((rackId) => (
    `${rackId}:[${FLOWER_RACK_ONLY_TARGET_ART_ID},${FLOWER_RACK_ONLY_GROUP_SIZE}]`
  )).join(",")}}`;
}

function isExpectedSellMap(sellMap, mode) {
  if (!sellMap || typeof sellMap !== "object" || Array.isArray(sellMap)) return false;
  const keys = Object.keys(sellMap);
  if (keys.length !== mode.sellMapRackIds.length) return false;
  return mode.sellMapRackIds.every((rackId) => (
    Object.hasOwn(sellMap, String(rackId))
    && sameNumberArray(
      sellMap[String(rackId)],
      [FLOWER_RACK_ONLY_TARGET_ART_ID, FLOWER_RACK_ONLY_GROUP_SIZE],
    )
  ));
}

function sameArgs(actual, expected) {
  return JSON.stringify(actual) === JSON.stringify(expected);
}

function throwSetupUnsafe(reasons) {
  throw gateError(
    "AUTO_ONLY_FLOWER_RACK_SETUP_UNSAFE",
    `Unsafe AUTO_ONLY=flower-rack setup: ${reasons.join("; ")}`,
    reasons,
  );
}

function throwPlanUnsafe(reasons) {
  throw gateError(
    "AUTO_ONLY_FLOWER_RACK_PLAN_UNSAFE",
    `Unsafe AUTO_ONLY=flower-rack plan: ${reasons.join("; ")}`,
    reasons,
  );
}

// 门启动所需 env：显式阶段、精确的 2 组/24 件或 1 组/12 件阈值、请求队列最小间隔与每段预算上限。
// 任何一项缺失或不合法都在登录前拒绝（mainInternal 在读取配置/发起网络请求之前调用）。
export function resolveFlowerRackOnlyStage(env = process.env) {
  const reasons = [];
  const phaseName = env?.[FLOWER_RACK_ONLY_PHASE_ENV];
  const phase = Object.hasOwn(FLOWER_RACK_ONLY_PHASES, phaseName ?? "")
    ? FLOWER_RACK_ONLY_PHASES[phaseName]
    : null;
  if (!phase) reasons.push("FLOWER_RACK_ONLY_PHASE must be one of make|sell|collect");

  const targetGroups = parseExplicitEnvNumber(env?.FLOWER_RACK_TARGET_GROUPS);
  const requiredArtCount = parseExplicitEnvNumber(env?.FLOWER_RACK_REQUIRED_ART_COUNT);
  let modeName = null;
  if (targetGroups === 2 && requiredArtCount === 24) modeName = "twoRacks24";
  else if (targetGroups === 1 && requiredArtCount === 12) modeName = "oneRack12";
  if (targetGroups !== 2 && targetGroups !== 1) {
    reasons.push("FLOWER_RACK_TARGET_GROUPS must be explicitly 2 or 1");
  }
  if (requiredArtCount !== 24 && requiredArtCount !== 12) {
    reasons.push("FLOWER_RACK_REQUIRED_ART_COUNT must be explicitly 24 or 12");
  }
  if (modeName == null) {
    reasons.push("FLOWER_RACK_TARGET_GROUPS/FLOWER_RACK_REQUIRED_ART_COUNT must be exactly 2/24 or 1/12");
  }
  if (env?.AUTO_HANDLE_FLOWER_RACK === "0") {
    reasons.push("AUTO_HANDLE_FLOWER_RACK=0 disables the flower rack line and must not be bypassed");
  }

  const minRaw = env?.AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS;
  const minIntervalMs = Number(minRaw);
  if (minRaw == null || minRaw === "" || !Number.isFinite(minIntervalMs)
    || minIntervalMs < FLOWER_RACK_ONLY_MIN_INTERVAL_MS) {
    reasons.push("AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS must be explicitly >= 3000");
  }
  const maxRaw = env?.AUTO_REQUEST_QUEUE_MAX_PER_CYCLE;
  const maxRequestsPerCycle = Number(maxRaw);
  if (maxRaw == null || maxRaw === "" || !Number.isSafeInteger(maxRequestsPerCycle)
    || maxRequestsPerCycle <= 0) {
    reasons.push("AUTO_REQUEST_QUEUE_MAX_PER_CYCLE must be explicitly a positive integer");
  } else if (phase && maxRequestsPerCycle > phase.maxQueueRequests) {
    reasons.push(
      `AUTO_REQUEST_QUEUE_MAX_PER_CYCLE=${maxRequestsPerCycle} exceeds ${phase.name} stage limit ${phase.maxQueueRequests}`,
    );
  }
  if (reasons.length) throwSetupUnsafe(reasons);

  const mode = FLOWER_RACK_ONLY_MODES[modeName];
  return {
    phase: phase.name,
    mode: mode.name,
    targetGroups: mode.targetGroups,
    requiredArtCount: mode.requiredArtCount,
    maxBusinessActions: phase.maxBusinessActions,
    maxQueueRequests: phase.maxQueueRequests,
    allowedIfaces: [...phase.allowedIfaces],
    minIntervalMs,
    maxRequestsPerCycle,
  };
}

// 门内生成计划：复用现有 summarizeFlowerRackStatus 与账号设置读取（只读），
// 与 autoHandleFlowerRack 同口径，但不写设置、不发请求。
export function buildFlowerRackOnlyStatus(syncValue, options = {}) {
  const settings = options.settings || readProfileAutomationSettings();
  return summarizeFlowerRackStatus(syncValue, {
    ...(options.nowMs == null ? {} : { nowMs: options.nowMs }),
    settings,
  });
}

function validateCommonStatus(status, target, rows, reasons, mode, allowDoubleGold) {
  if (!isExactNumber(target.groupSize, 12)) reasons.push("groupSize must be 12");
  if (!isExactNumber(target.targetGroups, mode.targetGroups)) {
    reasons.push(`targetGroups must be ${mode.targetGroups}`);
  }
  if (!isExactNumber(target.need, mode.requiredArtCount)) {
    reasons.push(`requiredArtCount must be ${mode.requiredArtCount}`);
  }
  const doubleGoldActive = status.doubleGoldGate?.active;
  if (!allowDoubleGold) {
    if (!isExactNumber(status.collectGoldMultiplier, 1)) reasons.push("collect gold multiplier must be 1");
    if (doubleGoldActive !== false) reasons.push("double gold must be inactive");
  } else if (doubleGoldActive === true) {
    if (!isExactNumber(status.collectGoldMultiplier, 2)) reasons.push("double gold active requires collect gold multiplier exactly 2");
  } else if (doubleGoldActive === false) {
    if (!isExactNumber(status.collectGoldMultiplier, 1)) reasons.push("double gold inactive requires collect gold multiplier exactly 1");
  } else {
    reasons.push("doubleGoldGate.active must be an explicit boolean");
  }
  if (rows.length !== 2) {
    reasons.push(`expected exactly 2 racks, got ${rows.length}`);
    return;
  }
  const rackIds = rows.map((row) => row.rackId);
  if (!sameNumberArray(rackIds, FLOWER_RACK_ONLY_RACK_IDS)) reasons.push("rack ids must be [1, 2]");
}

function validateFixedTarget(target, reasons) {
  if (target.enabled !== true) reasons.push("target art must be enabled");
  // 自动推荐结果不保证仍是 300206；来源只接受 auto/profile，目标 artId 仍被下方固定为 300206。
  if (target.targetArtSource !== "auto" && target.targetArtSource !== "profile") {
    reasons.push("target art source must be auto or profile");
  }
  if (target.artId !== FLOWER_RACK_ONLY_TARGET_ART_ID) reasons.push("target art must be 300206");
  if (target.vaseId !== FLOWER_RACK_ONLY_TARGET_VASE_ID) reasons.push("vaseId must be 3002");
  if (!sameNumberArray(target.flowerIds, FLOWER_RACK_ONLY_TARGET_FLOWER_IDS)) {
    reasons.push("flowerIds must be [23006, 23007, 23005]");
  }
  if (target.recipe?.exists !== true) reasons.push("recipe must exist");
  if (target.recipe?.vaseId !== FLOWER_RACK_ONLY_TARGET_VASE_ID) reasons.push("recipe vaseId must be 3002");
  if (!sameNumberArray(target.recipe?.flowerIds, FLOWER_RACK_ONLY_TARGET_FLOWER_IDS)) {
    reasons.push("recipe flowerIds must be [23006, 23007, 23005]");
  }
  if (target.vaseOwned !== true) reasons.push("vase 3002 must be owned");
}

function validateEmptyRacks(rows, reasons) {
  for (const row of rows) {
    if (row.empty !== true || row.selling !== false || row.collectable !== false) {
      reasons.push(`rack ${row.rackId} must be empty`);
    }
  }
}

function validateMakeAction(action, reasons, mode) {
  if (action.type !== "makeFlowerArt" || action.iface !== FLOWER_RACK_IFACES.makeFlowerArt) {
    reasons.push("only gs.flowerArt.makeFlowerArt is allowed in make phase");
    return false;
  }
  if (!sameArgs(action.args, {
    vaseId: FLOWER_RACK_ONLY_TARGET_VASE_ID,
    flowersIds: [...FLOWER_RACK_ONLY_TARGET_FLOWER_IDS],
    num: mode.requiredArtCount,
  })) {
    reasons.push(
      `make args must be exactly vaseId=3002, flowersIds=[23006,23007,23005], num=${mode.requiredArtCount}`,
    );
    return false;
  }
  return true;
}

function validateSellAction(action, reasons, mode) {
  if (action.type !== "sell" || action.iface !== FLOWER_RACK_IFACES.sellOneKey) {
    reasons.push("only gs.flowerRack.sellOneKey is allowed in sell phase");
    return false;
  }
  if (!isExpectedSellMap(action.args?.sellMap, mode)) {
    reasons.push(`sellMap must be exactly ${formatExpectedSellMap(mode)}`);
    return false;
  }
  return true;
}

function validateMakePlan(status, target, rows, actions, reasons, mode) {
  validateFixedTarget(target, reasons);
  validateEmptyRacks(rows, reasons);
  if (!isExactNumber(target.have, 0)) reasons.push("inventory of 300206 must be 0 before make");
  if (!isExactNumber(target.makeNeededCount, mode.requiredArtCount)) {
    reasons.push(`makeNeededCount must be ${mode.requiredArtCount}`);
  }
  if (!isExactNumber(target.availableAfterMake, mode.requiredArtCount)) {
    reasons.push(`availableAfterMake must be ${mode.requiredArtCount}`);
  }
  if (!(target.craftableCount >= mode.requiredArtCount)) {
    reasons.push(`craftableCount must be >= ${mode.requiredArtCount}`);
  }

  const makeActions = actions.filter((action) => action.type === "makeFlowerArt");
  const sellActions = actions.filter((action) => action.type === "sell");
  const collectActions = actions.filter((action) => action.type === "recvSellMoney");
  if (collectActions.length) reasons.push("make phase plan must not contain collect actions");
  if (actions.length !== makeActions.length + sellActions.length) {
    reasons.push("make phase plan contains unexpected action types");
  }
  if (makeActions.length !== 1) reasons.push("make phase plan must contain exactly one makeFlowerArt action");
  if (sellActions.length > 1) reasons.push("make phase plan may contain at most one pending sell action");
  for (const action of sellActions) validateSellAction(action, reasons, mode);
  if (makeActions.length === 1 && validateMakeAction(makeActions[0], reasons, mode) && !reasons.length) {
    return [makeActions[0]];
  }
  return null;
}

function validateSellPlan(status, target, rows, actions, reasons, mode) {
  validateFixedTarget(target, reasons);
  validateEmptyRacks(rows, reasons);
  if (!isExactNumber(target.have, mode.requiredArtCount)) {
    reasons.push(`inventory of 300206 must be ${mode.requiredArtCount} before sell`);
  }
  if (!isExactNumber(target.makeNeededCount, 0)) reasons.push("makeNeededCount must be 0 in sell phase");
  if (!isExactNumber(target.availableAfterMake, mode.requiredArtCount)) {
    reasons.push(`availableAfterMake must be ${mode.requiredArtCount} in sell phase`);
  }
  if (!isExactNumber(target.sellableGroups, mode.targetGroups)) {
    reasons.push(`sellableGroups must be ${mode.targetGroups}`);
  }
  if (actions.length !== 1) reasons.push("sell phase plan must contain exactly one action");
  const action = actions[0];
  if (actions.length === 1 && validateSellAction(action, reasons, mode) && !reasons.length) {
    return [action];
  }
  return null;
}

function validateCollectPlan(status, target, rows, actions, reasons, mode) {
  if (target.enabled !== false || target.targetArtSource !== "none") {
    reasons.push("collect phase requires auto-select/target restored off");
  }
  if (mode.targetGroups === 1) {
    const collectableRackIds = [];
    for (const row of rows) {
      const isEmptyRack = row.empty === true
        && row.selling === false
        && row.collectable === false;
      if (isEmptyRack) continue;
      const isCollectableRack = row.empty === false
        && row.collectable === true
        && row.selling === false
        && row.artId === FLOWER_RACK_ONLY_TARGET_ART_ID
        && row.num === FLOWER_RACK_ONLY_GROUP_SIZE
        && row.remainingMs === 0;
      if (!isCollectableRack) {
        reasons.push(`rack ${row.rackId} must be collectable 300206 x12 with remainingMs=0 or empty`);
        continue;
      }
      collectableRackIds.push(row.rackId);
    }
    if (collectableRackIds.length < 1 || collectableRackIds.length > 2) {
      reasons.push("single-rack collect phase requires 1 or 2 collectable 300206 x12 racks");
    }
    if (actions.length !== collectableRackIds.length) {
      reasons.push("collect phase plan must contain exactly one recvSellMoney action per collectable rack");
    } else {
      collectableRackIds.forEach((rackId, index) => {
        const action = actions[index];
        if (!action || action.type !== "recvSellMoney"
          || action.iface !== FLOWER_RACK_IFACES.recvSellMoney) {
          reasons.push("only gs.flowerRack.recvSellMoney is allowed in collect phase");
        } else if (!sameArgs(action.args, { rackId })) {
          reasons.push(`collect action ${index + 1} must target rackId ${rackId} only`);
        }
      });
    }
    if (collectableRackIds.length >= 1
      && collectableRackIds.length <= 2
      && actions.length === collectableRackIds.length
      && !reasons.length) {
      return [...actions];
    }
    return null;
  }
  for (const row of rows) {
    const ok = row.empty === false
      && row.collectable === true
      && row.selling === false
      && row.artId === FLOWER_RACK_ONLY_TARGET_ART_ID
      && row.num === 12
      && row.remainingMs === 0;
    if (!ok) reasons.push(`rack ${row.rackId} must be collectable 300206 x12 with remainingMs=0`);
  }
  if (actions.length !== 2) reasons.push("collect phase plan must contain exactly two recvSellMoney actions");
  if (actions.length === 2) {
    FLOWER_RACK_ONLY_RACK_IDS.forEach((rackId, index) => {
      const action = actions[index];
      if (action.type !== "recvSellMoney" || action.iface !== FLOWER_RACK_IFACES.recvSellMoney) {
        reasons.push("only gs.flowerRack.recvSellMoney is allowed in collect phase");
      } else if (!sameArgs(action.args, { rackId })) {
        reasons.push(`collect action ${index + 1} must target rackId ${rackId} only`);
      }
    });
  }
  if (actions.length === 2 && !reasons.length) return [actions[0], actions[1]];
  return null;
}

// 严格断言当前计划只含阶段允许的动作；返回本轮实际要执行的动作（默认关/空花架时可为空数组）。
export function assertFlowerRackOnlyPlan(status, phaseName, modeName = "twoRacks24", env = process.env) {
  const phase = Object.hasOwn(FLOWER_RACK_ONLY_PHASES, phaseName ?? "")
    ? FLOWER_RACK_ONLY_PHASES[phaseName]
    : null;
  if (!phase) throwPlanUnsafe([`unknown flower-rack-only phase: ${String(phaseName)}`]);
  const mode = Object.hasOwn(FLOWER_RACK_ONLY_MODES, modeName ?? "")
    ? FLOWER_RACK_ONLY_MODES[modeName]
    : null;
  if (!mode) throwPlanUnsafe([`unknown flower-rack-only mode: ${String(modeName)}`]);
  if (!status || typeof status !== "object") throwPlanUnsafe(["flower-rack status is missing"]);
  const target = status.targetArt;
  const rows = Array.isArray(status.rows) ? status.rows : [];
  const actions = Array.isArray(status.actions) ? status.actions : [];
  const reasons = [];
  if (!target || typeof target !== "object") throwPlanUnsafe(["targetArt is missing"]);
  if (!Array.isArray(status.rows)) reasons.push("rows must be an array");
  if (!Array.isArray(status.actions)) reasons.push("actions must be an array");
  validateCommonStatus(status, target, rows, reasons, mode, env?.[FLOWER_RACK_ALLOW_DOUBLE_GOLD_ENV] === "1");

  // G0 默认关：没有目标花艺、两格空、计划为空才是安全零动作；其他任何组合都要显式失败。
  const defaultOffNoop = target.enabled === false
    && target.targetArtSource === "none"
    && rows.length === 2
    && rows.every((row) => row.empty === true && row.selling === false && row.collectable === false)
    && actions.length === 0
    && isExactNumber(target.makeNeededCount, 0)
    && isExactNumber(target.have, 0);
  if (defaultOffNoop) {
    if (reasons.length) throwPlanUnsafe(reasons);
    return [];
  }

  let selected = null;
  if (phase.name === "make") selected = validateMakePlan(status, target, rows, actions, reasons, mode);
  else if (phase.name === "sell") selected = validateSellPlan(status, target, rows, actions, reasons, mode);
  else selected = validateCollectPlan(status, target, rows, actions, reasons, mode);
  if (reasons.length || !selected) {
    throwPlanUnsafe(reasons.length ? reasons : ["flower-rack plan did not match the selected phase"]);
  }
  return selected;
}

// 受限执行：只按已验证的动作逐个发请求；不 catch、不重试、不继续下一条。
// 回包缺 value 视为结果未知，按失败抛出（宁可不记成功，也不猜）。
export async function executeFlowerRackOnlyActions(ws, gsToken, syncValue, actions) {
  let next = syncValue;
  const recorded = [];
  for (const action of actions) {
    const beforeActionSync = next;
    const rsp = await requestSync(
      ws,
      gsToken,
      action.iface,
      action.args,
      "Flower rack only action failed",
    );
    if (!rsp || !rsp.value || typeof rsp.value !== "object") {
      throw gateError(
        "AUTO_ONLY_FLOWER_RACK_UNCERTAIN_RESPONSE",
        `Flower rack only action uncertain: missing response value for ${action.iface}`,
        [`missing response value for ${action.iface}`],
      );
    }
    next = mergeGameSync(next, rsp.value);
    next = applyLocalItemDeltasForUnchanged(
      beforeActionSync,
      next,
      flowerRackActionLocalDeltas(action),
    );
    recorded.push({
      ...action,
      outcome: "done",
      dsName: rsp.dsName ?? null,
      err: null,
    });
  }
  return { syncValue: next, actions: recorded };
}
