import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { ITEM_IDS } from "../garden-state.mjs";
import {
  CYCLIC_NOTE_ACTIVITY_TYPE,
  loadCyclicNoteConfig,
} from "../cyclic-note-state.mjs";
import { CYCLIC_STORY_ACTIVITY_TYPE } from "../cyclic-story-state.mjs";
import {
  RESIDENT_ORDER_MAIN_TASK_TYPES,
  loadMainTaskConfig,
} from "../main-task-state.mjs";
import { createFlowerLevelConfig } from "../flower-level-config.mjs";
import {
  createWaterwheelBucketState,
  saveWaterwheelBucketState,
} from "../waterwheel-bucket-state.mjs";

// 周期用例共用夹具（2026-12-09 从 work/inspect-garden-cycle.test.mjs 原样搬出）
// ────────────────────────────────────────────────────────────────
// 为什么集中在这里：
//   原来这个测试文件有 17894 行，同一个「同步包构造 / mock ws / 环境变量注入」
//   夹具被十几个业务域复用。拆分成多个 *.test.mjs 后，夹具只留这一份，
//   各域测试文件统一 import，禁止每个文件再抄一份。
// 搬迁约束：
//   函数体、常量值、注释与拆分前**逐字一致**，只加了 export 前缀；
//   任何断言/默认值/正则改动都可能悄悄改变被测行为，属于禁止项。

export const EXPECTED_DEFAULT_RACK_ART_ID = 301722;

// 7 项视频/分享奖励在账号设置里默认是**开启**的（profile-store 的 DEFAULT_PROFILE_SETTINGS）。
// 只关心其它业务域动作序列的周期用例，写档案时统一显式关闭，避免同轮多出一串 gs.usr.share
// 与 gs.shopGiftbag.enter（这些入口各自的用例在别处覆盖）。
export const VIDEO_REWARDS_OFF_FOR_CYCLE_TEST = Object.freeze({
  claimShopGiftbagYuanbaoVideo: false,
  claimShopGiftbagWaterVideo: false,
  claimWaterwheelVideoReward: false,
  claimPearlVideoReward: false,
  claimDoubleGoldVideo: false,
  claimWaterSupplementVideo: false,
  claimGuildVideoReward: false,
});
// 周期用例统一夹具（逐用例显式传，**不要**在 assignCycleEnv 里集中注入：
// 实测集中注入会把失败数从 26 顶到 37，因为部分用例依赖「无 settings 文件」的 env 兜底/source 语义）。
// 用法：const settingsPath = writeCycleTestSettings(outDir, { flowerRackTargetArtId: X });
//       assignCycleEnv({ ..., PROFILE_SETTINGS_PATH: settingsPath });
//
// settings 文件统一放在 <outDir>/runtime/settings/ 下（见 cycleTestSettingsPath）：
// 经验保护 / 升级分享奖励 / 花艺首次分享 / 水车桶 这 4 个状态模块都用
// 「settings 文件的上一级目录的上一级」推算 runtime 根，状态文件写到
// <runtimeDir>/system/<域>/<profileId>.json。若把 settings 直接放在 mkdtemp 出来的
// 临时目录根上，上两级就是系统 %TEMP%，所有用例共用同一份状态文件
// （实测 %TEMP%/system/experience-guards/cycle-test-account.json 被改写 842 次，
//  其中 accountUid 属于别的用例，于是本轮被判 identity 不匹配，有经验动作整段跳过）。
// 放进 <outDir>/runtime/settings/ 后祖父目录 = outDir 本身（与生产 runtime/settings 布局一致），
// 状态文件落进各用例自己的临时目录，跑完随 rmSync(outDir) 消失。
// ⚠️ 为什么还要关经验保护（experienceGuardThresholdPercent: 0）：
// 经验保护的状态路径由 PROFILE_SETTINGS_PATH 的「上两级目录」推导（resolveExperienceGuardStatePath）。
// 不写 settings 文件时 resolveExperienceGuardStatePath 返回 null（根本没装布防），所以历史用例
// 一直是「无布防」状态。本 helper 写文件后布防就会启用，必须显式关掉才能保持等价。
// 需要验证布防行为的用例请自己写 settings（不要用本 helper）。
export function cycleTestSettingsPath(outDir, name = "cycle-test-profile-settings.json") {
  const dir = path.join(outDir, "runtime", "settings");
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, name);
}

export function writeCycleTestSettings(outDir, overrides = {}) {
  const settingsPath = cycleTestSettingsPath(outDir);
  fs.writeFileSync(
    settingsPath,
    JSON.stringify({
      ...VIDEO_REWARDS_OFF_FOR_CYCLE_TEST,
      experienceGuardThresholdPercent: 0,
      ...overrides,
    }),
    "utf8",
  );
  return settingsPath;
}

export const EXPECTED_DEFAULT_RACK_VASE_ID = 3017;
export const EXPECTED_DEFAULT_RACK_FLOWER_IDS = [23126, 23104, 23105];

export function raw(value) {
  return {
    v: value,
  };
}

export function addDefaultExperienceToLazySyncResult(result) {
  const value = result?.v;
  if (!value || typeof value !== "object") return result;
  const usrTot = value.$usrTot || {};
  const dataKey = usrTot.data || !usrTot.usr ? "data" : "usr";
  const data = usrTot[dataKey] || {};
  const hasExperience = data.lvl != null
    || data.level != null
    || data.lvlExp != null
    || data.nextExp != null
    || data.requiredExp != null;
  if (hasExperience) return result;
  return {
    ...result,
    v: {
      ...value,
      $usrTot: {
        ...usrTot,
        [dataKey]: {
          lvl: 40,
          lvlExp: 1000000,
          nextExp: 10000000,
          ...data,
        },
      },
    },
  };
}

export function readWaterDropFromLazySyncResult(result) {
  const value = result?.v;
  const usrTot = value?.$usrTot || {};
  const data = usrTot.data || {};
  const usr = usrTot.usr || {};
  let baseCount = null;
  for (const map of [data.bag, data.itemMap, usr.bag, usr.itemMap, usrTot.bag, usrTot.itemMap, usrTot.oi?.bd, value?.oi?.bd]) {
    if (!map || typeof map !== "object") continue;
    const raw = Object.prototype.hasOwnProperty.call(map, ITEM_IDS.WATER_DROP)
      ? map[ITEM_IDS.WATER_DROP]
      : map[String(ITEM_IDS.WATER_DROP)];
    const count = Number(raw);
    if (Number.isFinite(count)) {
      baseCount = Math.max(0, Math.floor(count));
      break;
    }
  }
  if (baseCount == null) return null;

  let delta = 0;
  const deltaMaps = [
    usrTot.itemAddChg?.itemMap,
    usrTot.itemAddChg?.items,
    usrTot.itemAddChg,
    usrTot.oi?.bi,
    usrTot.oi?.bo,
    value?.itemAddChg?.itemMap,
    value?.itemAddChg,
    value?.oi?.bi,
    value?.oi?.bo,
  ];
  for (const map of deltaMaps) {
    if (!map || typeof map !== "object") continue;
    const raw = Object.prototype.hasOwnProperty.call(map, ITEM_IDS.WATER_DROP)
      ? map[ITEM_IDS.WATER_DROP]
      : map[String(ITEM_IDS.WATER_DROP)];
    const valueDelta = Number(raw);
    if (Number.isFinite(valueDelta)) delta += valueDelta;
  }
  return Math.max(0, Math.floor(baseCount + delta));
}

export function readWaterDropDeltaFromResult(result) {
  const value = result?.v;
  const usrTot = value?.$usrTot || {};
  let delta = 0;
  let found = false;
  const deltaMaps = [
    usrTot.itemAddChg?.itemMap,
    usrTot.itemAddChg?.items,
    usrTot.itemAddChg,
    usrTot.oi?.bi,
    usrTot.oi?.bo,
    value?.itemAddChg?.itemMap,
    value?.itemAddChg,
    value?.oi?.bi,
    value?.oi?.bo,
  ];
  for (const map of deltaMaps) {
    if (!map || typeof map !== "object") continue;
    const raw = Object.prototype.hasOwnProperty.call(map, ITEM_IDS.WATER_DROP)
      ? map[ITEM_IDS.WATER_DROP]
      : map[String(ITEM_IDS.WATER_DROP)];
    const valueDelta = Number(raw);
    if (Number.isFinite(valueDelta)) {
      delta += valueDelta;
      found = true;
    }
  }
  return found ? delta : null;
}

export function addDefaultWaterToLazySyncResult(result, defaultWaterDropCount = 99) {
  const value = result?.v;
  if (!value || typeof value !== "object") return result;
  const usrTot = value.$usrTot || {};
  const dataKey = usrTot.data || !usrTot.usr ? "data" : "usr";
  const data = usrTot[dataKey] || {};
  const bag = data.bag || data.itemMap || usrTot.bag || usrTot.itemMap || {};
  const hasWater = Object.prototype.hasOwnProperty.call(bag, ITEM_IDS.WATER_DROP)
    || Object.prototype.hasOwnProperty.call(bag, String(ITEM_IDS.WATER_DROP));
  if (hasWater) return result;
  return {
    ...result,
    v: {
      ...value,
      $usrTot: {
        ...usrTot,
        [dataKey]: {
          ...data,
          bag: {
            ...bag,
            [ITEM_IDS.WATER_DROP]: Math.max(0, Math.floor(Number(defaultWaterDropCount) || 0)),
          },
        },
      },
    },
  };
}

export function withDefaultExperienceLazySync(ws, options = {}) {
  const allowUnknownExperience = options.allowUnknownExperience === true || ws.allowUnknownExperience === true;
  const allowUnknownWater = options.allowUnknownWater === true || ws.allowUnknownWater === true;
  let lastWaterDropCount = Number.isFinite(Number(options.defaultWaterDropCount))
    ? Math.max(0, Math.floor(Number(options.defaultWaterDropCount)))
    : null;
  return {
    ...ws,
    async request(iface, args, token) {
      try {
        const result = await ws.request(iface, args, token);
        const observedWaterDropCount = readWaterDropFromLazySyncResult(result);
        if (observedWaterDropCount != null) lastWaterDropCount = observedWaterDropCount;
        if (observedWaterDropCount == null && iface !== "gs.usr.lazySync" && lastWaterDropCount != null) {
          const observedWaterDropDelta = readWaterDropDeltaFromResult(result);
          if (observedWaterDropDelta != null) {
            lastWaterDropCount = Math.max(0, Math.floor(lastWaterDropCount + observedWaterDropDelta));
          }
        }
        if (iface === "gs.usr.lazySync" && !allowUnknownExperience) {
          const withExperience = addDefaultExperienceToLazySyncResult(result);
          return allowUnknownWater ? withExperience : addDefaultWaterToLazySyncResult(withExperience, lastWaterDropCount ?? 99);
        }
        return result;
      } catch (err) {
        if (iface === "gs.usr.lazySync" && String(err?.message || "").includes("unexpected iface gs.usr.lazySync")) {
          const result = raw({});
          if (allowUnknownExperience) return result;
          const withExperience = addDefaultExperienceToLazySyncResult(result);
          return allowUnknownWater ? withExperience : addDefaultWaterToLazySyncResult(withExperience, lastWaterDropCount ?? 99);
        }
        throw err;
      }
    },
  };
}

export function ifacesWithoutLazySync(requestLog) {
  return requestLog
    .map((item) => item.iface)
    .filter((iface) => iface !== "gs.usr.lazySync");
}

// 只给「单一业务域」的周期用例用：同一条 runGardenCycle 里其它模块也会发请求，
// 其中 gs.*.enter 这类纯进入（订单/每日任务/宝箱…）是只读、无副作用的进入请求，
// 不属于被测域的动作序列，因此按后缀整体忽略（不硬列具体 iface，
// 否则别的模块每加一个 enter 就要改一次这里）。
// ⚠️ 只排掉 .enter；动作类 iface（buy/recv/sell/plant/water/share…）一律保留，
// 它**不是**万能过滤器，不要拿它去比较「某模块没有发动作」。
export function ifacesIgnoringLazySyncAndEnters(requestLog) {
  return ifacesWithoutLazySync(requestLog).filter((iface) => !String(iface).endsWith(".enter"));
}

export function makeSync(landMap, flowerCount = 0) {
  return {
    $usrTot: {
      data: {
        lvl: 40,
        lvlExp: 1000000,
        nextExp: 10000000,
        bag: {
          7: 99,
          23001: flowerCount,
        },
      },
    },
    cultivateTot: {
      cultivateMap: {
        23001: {
          flowerId: 23001,
          lvl: 2,
          cTime: "2026-06-16T00:00:00.000Z",
        },
      },
    },
    rchgTot: {
      cardMap: {},
    },
    usrLandTot: {
      usrLand: {
        landMap,
      },
    },
  };
}

export function makeTrustedTimeAuthority(nowMs = Date.now()) {
  return {
    version: 1,
    lastAcceptedSample: {
      serverMs: nowMs,
      correctedServerMs: nowMs,
      requestStartedAtMs: nowMs,
      responseAtMs: nowMs,
      rttMs: 0,
      serverOffsetMs: 0,
      acceptedAtMs: nowMs,
    },
    sampleMaxAgeMs: 120_000,
  };
}

export function customerNpcConfigForTest(npcIds, sourcePath = "fixture:c_orderCustomerNpc") {
  return {
    sourcePath,
    npcIds,
    npcs: Object.fromEntries(npcIds.map((npcId) => [npcId, { id: npcId, maintaskId: 0 }])),
    npcMaxDay: 350,
  };
}

export function assignCycleEnv(values) {
  const statusDir = values.STATUS_DOC_DIR || process.env.STATUS_DOC_DIR;
  const bucketStatePath = values.WATERWHEEL_BUCKET_STATE_PATH
    || (statusDir ? path.join(statusDir, "waterwheel-bucket-state.json") : null);
  Object.assign(process.env, {
    PROFILE_ID: "cycle-test-account",
    PLANT_FILL_EMPTY_IMMEDIATE: "0",
    AUTO_HANDLE_MATERIAL_SHOP: "0",
    AUTO_HANDLE_FML_LAND: "0",
    AUTO_HANDLE_FREE_WATER: "0",
    AUTO_HANDLE_WATERWHEEL: "0",
    AUTO_SUBMIT_PALACE_ORDERS: "0",
    ...(bucketStatePath ? { WATERWHEEL_BUCKET_STATE_PATH: bucketStatePath } : {}),
    ...values,
  });
  if (values.AUTO_HANDLE_WATERWHEEL === "1" && bucketStatePath) {
    const state = {
      ...createWaterwheelBucketState({
        profileId: process.env.PROFILE_ID || "cycle-test-account",
        nowMs: Date.now(),
        config: { bucketCreateCd: 30, bucketExistMax: 8, bucketGetMax: 60 },
      }),
      storedBucketCount: 1,
      nextGenerationAtMs: null,
    };
    saveWaterwheelBucketState({ statePath: bucketStatePath, state });
  }
}

export function makeLandIds(startLandId, count) {
  return Array.from({ length: count }, (_, index) => startLandId + index);
}

export function makeLandEntries(startLandId, count, value) {
  return makeLandIds(startLandId, count).map((landId) => [landId, { ...value }]);
}

export function getResidentOrderMainTaskForTest() {
  const config = loadMainTaskConfig();
  const task = [...config.tasks.values()]
    .find((row) => RESIDENT_ORDER_MAIN_TASK_TYPES.has(Number(row.type)) && Number(row.value) >= 3);
  assert.ok(task, "expected bundled c_task_main to contain a resident order task");
  return task;
}

export function getLevelUpMainTaskForTest() {
  const config = loadMainTaskConfig();
  const task = [...config.tasks.values()]
    .find((row) => Number(row.type) === 2 && Number(row.value) >= 4);
  assert.ok(task, "expected bundled c_task_main to contain a level-up task");
  return task;
}

export function getCyclicNoteTasksForTest(count = 2) {
  const config = loadCyclicNoteConfig();
  const tasks = [...config.actCyclicNote.values()]
    .map((row) => ({
      id: Number(row.id),
      value: Number(row.value),
      type: Number(row.type),
    }))
    .filter((row) => Number.isFinite(row.id) && Number.isFinite(row.value) && row.value > 0)
    .sort((a, b) => a.id - b.id);
  assert.ok(tasks.length >= count, `expected bundled c_actCyclicNote to contain at least ${count} tasks`);
  return tasks.slice(0, count);
}

export function makeCyclicNoteSync({
  batchId = 88001,
  includeBatchId = true,
  mapKey = null,
  phase = 2,
  taskList = [],
  progress = {},
  recvMap = {},
  score = 7,
  bms = Date.now() - 60_000,
  ems = Date.now() + 60_000,
  durationBefore = 0,
  durationAfter = 0,
  timeAuthority = makeTrustedTimeAuthority(),
} = {}) {
  const act = {
    tmpId: CYCLIC_NOTE_ACTIVITY_TYPE,
    tmpType: CYCLIC_NOTE_ACTIVITY_TYPE,
    phase,
    bms,
    ems,
    duration_before: durationBefore,
    duration_after: durationAfter,
    score,
    ext: {
      cyclicNote: {
        taskList,
      },
    },
  };
  if (includeBatchId) {
    act.batchId = batchId;
  }
  return {
    actTot: {
      map: {
        [mapKey ?? (includeBatchId ? batchId : "cyclic-note-test")]: act,
      },
      taskRcdMap: {
        [`${batchId}|0`]: { progress, recvMap },
      },
    },
    $timeAuthority: timeAuthority,
  };
}

export const FORBIDDEN_CYCLIC_NOTE_ACTIONS = new Set([
  "reRandomTask",
  "unlockTaskSlot",
  "directRecvTaskRwd",
  "giftBuy",
  "recv",
  "resetGiftCd",
]);

export function makeCyclicNoteRequestFixture({
  refreshSync,
  enterResponses = [],
  recvTaskRwdResponses = [],
  lazySyncResponses = [],
}) {
  const requestLog = [];
  const enterQueue = [...enterResponses];
  const recvQueue = [...recvTaskRwdResponses];
  const lazySyncQueue = [...lazySyncResponses];

  const takeResponse = (queue, fallback, args) => {
    if (!queue.length) return fallback;
    const next = queue.shift();
    if (typeof next === "function") return next(args);
    return next;
  };

  return {
    requestLog,
    ws: {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface.startsWith("gs.actCyclicNote.")) {
          const actionName = iface.slice("gs.actCyclicNote.".length);
          assert.equal(
            FORBIDDEN_CYCLIC_NOTE_ACTIONS.has(actionName),
            false,
            `forbidden cyclic note iface ${iface}`,
          );
        }
        if (iface === "gs.usrLand.refresh") return raw(refreshSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.actCyclicNote.enter") {
          return raw(takeResponse(enterQueue, refreshSync, args));
        }
        if (iface === "gs.actCyclicNote.recvTaskRwd") {
          const response = takeResponse(recvQueue, {}, args);
          if (response instanceof Error) throw response;
          return raw(response);
        }
        if (iface === "gs.usr.lazySync") {
          return raw(takeResponse(lazySyncQueue, {}, args));
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    },
  };
}

export function makeCyclicStorySync({
  batchId = 99001,
  includeBatchId = true,
  phase = 2,
  expOrderNum = 12,
  orderInfo = {},
  score = 21,
} = {}) {
  const act = {
    tmpId: CYCLIC_STORY_ACTIVITY_TYPE,
    tmpType: CYCLIC_STORY_ACTIVITY_TYPE,
    phase,
    score,
    ext: {
      cyclicStory: {
        expOrderNum,
        orderInfo,
      },
    },
  };
  if (includeBatchId) act.batchId = batchId;
  return {
    actTot: {
      map: {
        [batchId]: act,
      },
    },
  };
}

export const FORBIDDEN_CYCLIC_STORY_ACTIONS = new Set([
  "giftBuy",
  "recv",
  "resetGiftCd",
  "reRandomOrder",
  "removeOrderCd",
]);

export function makeCyclicStoryRequestFixture({
  refreshSync,
  enterResponses = [],
  recvOrderRwdResponses = [],
  lazySyncResponses = [],
}) {
  const requestLog = [];
  const enterQueue = [...enterResponses];
  const recvQueue = [...recvOrderRwdResponses];
  const lazySyncQueue = [...lazySyncResponses];
  const takeResponse = (queue, fallback, args) => {
    if (!queue.length) return fallback;
    const next = queue.shift();
    return typeof next === "function" ? next(args) : next;
  };

  return {
    requestLog,
    ws: {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface.startsWith("gs.actCyclicStory.")) {
          const actionName = iface.slice("gs.actCyclicStory.".length);
          assert.equal(
            FORBIDDEN_CYCLIC_STORY_ACTIONS.has(actionName),
            false,
            `forbidden cyclic story iface ${iface}`,
          );
        }
        if (iface === "gs.usrLand.refresh") return raw(refreshSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.actCyclicStory.enter") {
          return raw(takeResponse(enterQueue, refreshSync, args));
        }
        if (iface === "gs.actCyclicStory.recvOrderRwd") {
          const response = takeResponse(recvQueue, {}, args);
          if (response instanceof Error) throw response;
          return raw(response);
        }
        if (iface === "gs.usr.lazySync") {
          return raw(takeResponse(lazySyncQueue, {}, args));
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    },
  };
}

export function makeUpgradeLevelConfig() {
  return createFlowerLevelConfig({
    flowerLvlRows: [
      { id: -1, $lvlMax: 20 },
      { id: 23001, gldCost: 100 },
      { id: 23002, gldCost: 100 },
    ],
    flowerLvlCfgRows: [
      { id: 1, gldCost: 100, lvlUpCost: 1 },
      { id: 2, gldCost: 200, lvlUpCost: 2 },
      { id: 3, gldCost: 300, lvlUpCost: 3 },
    ],
    flowerRows: [
      { id: 23001, eliteId: 22001 },
      { id: 23002, eliteId: 22002 },
    ],
  });
}

export function makeUpgradeSync(gld = 1000) {
  return {
    $usrTot: {
      data: {
        gld,
        bag: { 22001: 10, 22002: 10 },
      },
    },
    cultivateTot: {
      cultivateMap: {
        23001: { flowerId: 23001, lvl: 1 },
        23002: { flowerId: 23002, lvl: 2 },
      },
    },
  };
}

export const ORDER_MILESTONE_TEST_CONFIG = Object.freeze({
  targets: [15, 30, 45, 60],
  known: true,
  sourcePath: "fixture:c_orderRwd",
});

export function makeOrderMilestoneSync(counts) {
  const [ordinary = 0, satin = 0, decorate = 0] = counts || [];
  const rTime = "2026-06-16T01:00:00.000Z";
  // 官方口径：105 为普通单数；109/116 是原始计数，客户端公式会 max(tdyCnt-1,0)，
  // 因此这里补 1 让"有效完成数"正好等于传入的 satin/decorate；0 单时不伪造记录。
  const cntMap = {};
  if (ordinary > 0) cntMap[105] = { type: 105, tdyCnt: ordinary, rTime };
  if (satin > 0) cntMap[109] = { type: 109, tdyCnt: satin + 1, rTime };
  if (decorate > 0) cntMap[116] = { type: 116, tdyCnt: decorate + 1, rTime };
  return {
    $usrTot: {
      data: { lvl: 40, lvlExp: 1000000, nextExp: 10000000, bag: {} },
      cntMap,
    },
    orderFlowerTot: {
      orderFlower: {
        recvIds: [],
        // 特殊单 cTime 完整：refreshSpecialOrdersWhenRequired 不会因此发送
        // gs.orderFlower.enter，用于复现"里程碑领取前实际没进入面板"的旧行为。
        orderSatin: {
          flowers: [[23001, 1]], finishCnt: 5, isVideo: 0,
          cTime: "2026-06-16T01:00:00.000Z", cdTime: "2026-06-16T01:00:00.000Z",
        },
        orderDecorate: {
          flowers: [[23001, 1]], finishCnt: 4, isVideo: 0,
          cTime: "2026-06-16T01:00:00.000Z", cdTime: "2026-06-16T01:00:00.000Z",
        },
      },
    },
  };
}
