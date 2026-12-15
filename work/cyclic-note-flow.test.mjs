import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  autoHandleCyclicNote,
  getCyclicNoteOrdinaryResidentAutoSubmitSetting,
} from "./inspect-garden-dryrun.mjs";
import { createAutomationState } from "./automation-state.mjs";

// P2-①：autoHandleCyclicNote 现在从调用方收 state（透传给自然任务路由的下游订单线），不再读模块级 automationState。
const cyclicNoteState = createAutomationState();
import { loadPearlConfig } from "./pearl-state.mjs";
import { getDryrunSourceFiles } from "./fixtures/dryrun-source-bundle.mjs";
import { cycleTestSettingsPath } from "./fixtures/cycle-test-helpers.mjs";

const NOW_MS = Date.now();
const CONFIG = {
  actCyclicNote: {
    1001: { id: 1001, type: 3002, value: 3, reward: [[1107, 1]] },
    1005: { id: 1005, type: 3014, value: 65, reward: [[1107, 5]] },
    1007: { id: 1007, type: 3016, value: 5, reward: [[1107, 3]] },
    1009: { id: 1009, type: 9999, value: 5, reward: [[1107, 9]] },
    1010: { id: 1010, type: 1010, value: 1, reward: [[1107, 10]] },
  },
  taskType: {},
};

function makeSync(batchId, progress, recvMap = {}, taskList = [1001, 1005, 1007]) {
  return {
    $timeAuthority: {
      version: 1,
      lastAcceptedSample: {
        serverMs: NOW_MS,
        correctedServerMs: NOW_MS,
        requestStartedAtMs: NOW_MS,
        responseAtMs: NOW_MS,
        rttMs: 0,
        serverOffsetMs: 0,
        acceptedAtMs: NOW_MS,
      },
      sampleMaxAgeMs: 120_000,
    },
    actTot: {
      map: {
        [batchId]: {
          tmpId: 4002,
          tmpType: 4002,
          batchId,
          bms: NOW_MS - 60_000,
          ems: NOW_MS + 60_000,
          duration_before: 0,
          duration_after: 0,
          ext: { cyclicNote: { taskList } },
        },
      },
      taskRcdMap: {
        [`${batchId}|0`]: { progress, recvMap },
      },
    },
  };
}

function options(extra = {}) {
  return {
    actionTime: {
      nowMs: NOW_MS,
      timeTrusted: true,
      clockSource: "test",
      timeAuthorityReason: null,
    },
    cyclicNoteConfig: CONFIG,
    itemNameMap: { 1107: "集芳笺" },
    ...extra,
  };
}

function withEnabledSetting() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cyclic-note-flow-"));
  const settingsPath = cycleTestSettingsPath(dir);
  fs.writeFileSync(settingsPath, JSON.stringify({
    autoHandleCyclicNote: true,
    autoCompleteCyclicNoteHighestRewardTask: true,
  }), "utf8");
  return { dir, oldEnv: { ...process.env }, settingsPath };
}

test("cyclic-note resident orders bypass only the profile switch", () => {
  const isolation = withEnabledSetting();
  try {
    process.env.PROFILE_SETTINGS_PATH = isolation.settingsPath;
    delete process.env.AUTO_SUBMIT_SPECIAL_ORDERS;
    delete process.env.AUTO_SUBMIT_ORDINARY_RESIDENT_ORDERS;
    delete process.env.ORDINARY_RESIDENT_ORDER_SINGLE_SAMPLE;

    const setting = getCyclicNoteOrdinaryResidentAutoSubmitSetting();
    assert.equal(setting.ordinaryAutoSubmitEnabled, true);
    assert.equal(setting.source, "cyclic-note-natural-target");
    assert.equal(setting.bypassSpecialOrderDailyLimit, false);

    Object.assign(process.env, {
      ACTION: "auto-loop",
      MAX_CYCLES: "1",
      ORDINARY_RESIDENT_ORDER_SINGLE_SAMPLE: "1",
      ORDINARY_RESIDENT_ORDER_MAX_STEPS_PER_CYCLE: "1",
      AUTO_SUBMIT_ORDINARY_RESIDENT_ORDERS: "1",
      AUTO_SUBMIT_SPECIAL_ORDERS: "0",
      AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
      AUTO_SUBMIT_PALACE_ORDERS: "0",
      AUTO_SUBMIT_MAIN_TASKS: "0",
      AUTO_HANDLE_TEAM_ORDERS: "0",
      AUTO_HANDLE_GARDEN_LAND: "0",
      AUTO_HANDLE_FLOWER_RACK: "0",
      AUTO_HANDLE_PEARL: "0",
      AUTO_HANDLE_FML_LAND: "0",
      AUTO_HANDLE_FREE_WATER: "0",
      AUTO_HANDLE_WATERWHEEL: "0",
      AUTO_HANDLE_MATERIAL_SHOP: "0",
      AUTO_WATER: "0",
      AUTO_SPEEDUP_FREE: "0",
    });
    const validationSetting = getCyclicNoteOrdinaryResidentAutoSubmitSetting();
    assert.equal(validationSetting.ordinaryAutoSubmitEnabled, true);
    assert.equal(validationSetting.bypassSpecialOrderDailyLimit, false);
  } finally {
    process.env = isolation.oldEnv;
    fs.rmSync(isolation.dir, { recursive: true, force: true });
  }
});

// 截取一个顶层函数的源码片段：结束边界取「下一个顶格声明」。
// 刻意不数花括号——字符串/注释/正则里的花括号会让计数错位（今天已有数括号砍坏文件的先例）。
function extractFunctionSource(source, signature) {
  const match = signature.exec(source);
  assert.ok(match, `inspect-garden-dryrun.mjs 里应存在 ${signature}`);
  const start = match.index;
  const declarationEnd = source.indexOf("\n", start);
  assert.ok(declarationEnd > start, `${signature} 应是独占一行的顶层函数声明`);
  const rest = source.slice(declarationEnd + 1);
  const nextDeclaration = /\n(?=(?:export\s+)?(?:async\s+)?(?:function|const|let|var|class)\b)/.exec(rest);
  // 目标函数可能是所在文件的最后一个顶层声明（搬进独立模块后很常见），
  // 此时以「文件结尾」为边界；下面的右花括号守卫仍然生效，截短照样会报错。
  const bodyEnd = nextDeclaration ? nextDeclaration.index : rest.length;
  let extracted = source.slice(start, declarationEnd + 1 + bodyEnd);
  // 结束边界与下一个声明之间可能夹着空行/注释（同 account-command-gateway-lifecycle.test.mjs）；
  // 先裁掉尾部空行与整行注释，剩下的必须正好以函数体的右花括号收尾。
  const lines = extracted.split("\n");
  while (lines.length && /^\s*(\/\/.*)?$/.test(lines[lines.length - 1])) lines.pop();
  extracted = lines.join("\n");
  // 守卫：截出来的必须真的以函数体的右花括号收尾，防止边界退化时静默截短。
  assert.match(extracted, /\}\s*$/);
  return extracted;
}

// 按「声明片段」在 dryrun 的 import 闭包里定位函数所在的**单个模块**，再从该模块源码里截函数体。
// 为什么不直接对整个拼接源截：拼接源是多个文件首尾相接，函数若是某模块的最后一个顶层声明，
// 「下一个顶层声明」会越界到下一个模块（把别人的代码算进来），doesNotMatch 会假红。
// 单文件截取没有这个问题，且函数搬到哪个模块都不会打断断言。
function readDeclaringModule(fragment) {
  for (const file of getDryrunSourceFiles()) {
    const content = fs.readFileSync(path.join("work", file), "utf8");
    if (content.includes(fragment)) return content;
  }
  assert.fail(`dryrun 的 import 闭包里找不到包含「${fragment}」的模块`);
}

test("cyclic-note routes preserve full flower-rack batches and immediate empty-land planting", () => {
  // 断言口径不变（仍是 runCyclicNoteTaskHandler 的**函数体**），只是不再死盯 dryrun 单文件：
  // 这个函数正在随「花笺集芳线」拆分搬出模块，改成「自动定位所在模块 + 单文件截函数体」后，
  // 无论它留在 dryrun 还是搬进新模块，断言都还在验同一段代码。
  // PLANT_LAND_GROUP_SIZE 随种植分组逻辑搬进了 garden-plant-land-group.mjs。
  const landGroupSource = fs.readFileSync(new URL("./garden-plant-land-group.mjs", import.meta.url), "utf8");
  // autoHandleFlowerRack 随花架线搬进了 garden-flower-rack-line.mjs；断言不变，只改「读哪个文件」。
  const flowerRackSource = fs.readFileSync(new URL("./garden-flower-rack-line.mjs", import.meta.url), "utf8");
  const routeHandler = extractFunctionSource(
    readDeclaringModule("async function runCyclicNoteTaskHandler"),
    /async function runCyclicNoteTaskHandler\([^)]*\)\s*\{/,
  );
  const flowerRackHandler = extractFunctionSource(flowerRackSource, /export async function autoHandleFlowerRack\([^)]*\)\s*\{/);

  assert.match(landGroupSource, /export const PLANT_LAND_GROUP_SIZE = 16;/);
  assert.match(routeHandler, /planImmediatePlantFill\(syncValue, \{/);
  assert.match(routeHandler, /maxPlantCount: 1/);
  assert.doesNotMatch(routeHandler, /maxActions|maxHarvestCount|maxWaterCount/);
  assert.doesNotMatch(routeHandler, /emptyLandIds\.length <= remainingProgress|seededLandIds\.length > remainingProgress/);
  assert.match(flowerRackHandler, /const plannedActions = status\.actions;/);
  assert.doesNotMatch(flowerRackHandler, /cyclicNoteTargetOnly\s*\?/);
});

test("cyclic-note pearl hire fills every executable free slot despite the normal reserve", async () => {
  const isolation = withEnabledSetting();
  try {
    fs.writeFileSync(isolation.settingsPath, JSON.stringify({
      autoHandleCyclicNote: true,
      autoCompleteCyclicNoteHighestRewardTask: true,
      pearlHireItemReserveCount: 5,
    }), "utf8");
    process.env.PROFILE_SETTINGS_PATH = isolation.settingsPath;
    process.env.AUTO_HANDLE_CYCLIC_NOTE = "1";
    process.env.AUTO_HANDLE_PEARL = "1";
    process.env.PEARL_CHECK_HIRE_STATE = "0";

    const pearlConfig = loadPearlConfig();
    const placeIds = Object.keys(pearlConfig.places).slice(0, 3).map(Number);
    const hireItemId = pearlConfig.hireItemId;
    const sync = makeSync(329, { 1010: 0, 1001: 0, 1007: 0 }, {}, [1010, 1001, 1007]);
    sync.$usrTot = { data: { bag: { [hireItemId]: 3 } } };
    sync.pearlTot = {
      pearl: { recvDailyDate: new Date(NOW_MS).toISOString() },
      placeMap: Object.fromEntries(placeIds.map((placeId) => [placeId, {
          placeId,
          everyMakeNum: 0,
          recvCnt: 0,
          surplusRecvNum: 0,
          eventId: 0,
        }])),
      recommendUserMap: {
        7001: { uid: 7001, nickname: "活动雇员" },
        7002: { uid: 7002, nickname: "活动雇员二" },
        7003: { uid: 7003, nickname: "活动雇员三" },
      },
      recommendList: [7001, 7002, 7003],
      otherHireMap: {},
    };
    const requests = [];
    await autoHandleCyclicNote({
      async request(iface, args) {
        requests.push({ iface, args });
        if (iface === "gs.actCyclicNote.enter") return { v: sync };
        if (iface === "gs.pearlPlace.hire") {
          const placeId = Number(args.placeId);
          const dstUid = Number(args.dstUid);
          return {
            v: {
              pearlTot: {
                placeMap: {
                  [placeId]: {
                    placeId,
                    laborUid: dstUid,
                    laborEndTime: new Date(NOW_MS + 60_000).toISOString(),
                    everyMakeNum: 1,
                    recvCnt: 0,
                    surplusRecvNum: 1,
                    eventId: 1,
                  },
                },
              },
            },
          };
        }
        throw new Error(`unexpected request ${iface}`);
      },
    }, "token", sync, 1, options(), cyclicNoteState);

    const hires = requests.filter(({ iface }) => iface === "gs.pearlPlace.hire");
    assert.equal(hires.length, 3);
    assert.deepEqual(hires.map(({ args }) => Number(args.placeId)).sort((a, b) => a - b), [...placeIds].sort((a, b) => a - b));
    assert.deepEqual(hires.map(({ args }) => Number(args.dstUid)).sort((a, b) => a - b), [7001, 7002, 7003]);
  } finally {
    process.env = isolation.oldEnv;
    fs.rmSync(isolation.dir, { recursive: true, force: true });
  }
});

test("disabled cyclic-note parent never enters or receives, even when the child strategy remains saved", async () => {
  const isolation = withEnabledSetting();
  try {
    fs.writeFileSync(isolation.settingsPath, JSON.stringify({
      autoHandleCyclicNote: false,
      autoCompleteCyclicNoteHighestRewardTask: true,
    }), "utf8");
    process.env.PROFILE_SETTINGS_PATH = isolation.settingsPath;
    process.env.AUTO_HANDLE_CYCLIC_NOTE = "1";
    const sync = makeSync(329, { 1001: 0, 1005: 65, 1007: 4 });
    const requests = [];
    const result = await autoHandleCyclicNote({
      async request(iface, args) {
        requests.push({ iface, args });
        throw new Error(`unexpected request ${iface}`);
      },
    }, "token", sync, 1, options(), cyclicNoteState);
    assert.deepEqual(requests, []);
    assert.equal(result.actionCount, 0);
    assert.equal(result.receivedCount, 0);
  } finally {
    process.env = isolation.oldEnv;
    fs.rmSync(isolation.dir, { recursive: true, force: true });
  }
});

test("AUTO_HANDLE_CYCLIC_NOTE=0 remains a hard stop when the parent is enabled", async () => {
  const isolation = withEnabledSetting();
  try {
    process.env.PROFILE_SETTINGS_PATH = isolation.settingsPath;
    process.env.AUTO_HANDLE_CYCLIC_NOTE = "0";
    const sync = makeSync(329, { 1001: 0, 1005: 65, 1007: 4 });
    const requests = [];
    const result = await autoHandleCyclicNote({
      async request(iface, args) {
        requests.push({ iface, args });
        throw new Error(`unexpected request ${iface}`);
      },
    }, "token", sync, 1, options(), cyclicNoteState);
    assert.deepEqual(requests, []);
    assert.equal(result.actionCount, 0);
  } finally {
    process.env = isolation.oldEnv;
    fs.rmSync(isolation.dir, { recursive: true, force: true });
  }
});

test("all-task strategy falls through a blocked candidate to the next supported task", async () => {
  const isolation = withEnabledSetting();
  try {
    fs.writeFileSync(isolation.settingsPath, JSON.stringify({
      autoHandleCyclicNote: true,
      autoCompleteCyclicNoteHighestRewardTask: false,
    }), "utf8");
    process.env.PROFILE_SETTINGS_PATH = isolation.settingsPath;
    process.env.AUTO_HANDLE_CYCLIC_NOTE = "1";
    const sync = makeSync(329, { 1001: 0, 1005: 4, 1007: 0 });
    const attempted = [];
    const result = await autoHandleCyclicNote({
      async request(iface) {
        if (iface === "gs.actCyclicNote.enter") return { v: sync };
        throw new Error(`unexpected request ${iface}`);
      },
    }, "token", sync, 1, options({
      cyclicNoteTaskHandler: async ({ target }) => {
        attempted.push(target.taskId);
        return target.taskId === 1001
          ? { syncValue: sync, actionCount: 0, reason: "resource-blocked" }
          : { syncValue: sync, actionCount: 1, actions: [{ taskId: target.taskId }] };
      },
    }), cyclicNoteState);
    assert.deepEqual(attempted, [1001, 1005]);
    assert.equal(result.actionCount, 1);
  } finally {
    process.env = isolation.oldEnv;
    fs.rmSync(isolation.dir, { recursive: true, force: true });
  }
});

test("successful receive is closed only after the authoritative enter confirms recvMap", async () => {
  const isolation = withEnabledSetting();
  try {
    process.env.PROFILE_SETTINGS_PATH = isolation.settingsPath;
    const before = makeSync(329, { 1001: 0, 1005: 65, 1007: 4 });
    const receivedResponse = {
      actTot: {
        map: {
          329: {
            score: 11,
            ext: { cyclicNote: { taskList: [1001, 1009, 1007] } },
          },
        },
        taskRcdMap: {
          "329|0": {
            progress: { 1001: 0, 1009: 0, 1007: 4 },
            recvMap: { 1005: 1 },
          },
        },
      },
    };
    const confirmed = makeSync(329, { 1001: 0, 1005: 65, 1007: 4 }, { 1005: 1 });
    confirmed.actTot.map[329].score = 11;
    const requests = [];
    let enterCount = 0;
    const result = await autoHandleCyclicNote({
      async request(iface, args) {
        requests.push({ iface, args });
        if (iface === "gs.actCyclicNote.enter") return { v: enterCount++ === 0 ? before : confirmed };
        if (iface === "gs.actCyclicNote.recvTaskRwd") return { v: receivedResponse };
        throw new Error(`unexpected request ${iface}`);
      },
    }, "token", before, 1, options(), cyclicNoteState);

    assert.deepEqual(requests, [
      { iface: "gs.actCyclicNote.enter", args: { batchId: 329 } },
      { iface: "gs.actCyclicNote.recvTaskRwd", args: { batchId: 329, taskId: 1005 } },
      { iface: "gs.actCyclicNote.enter", args: { batchId: 329 } },
    ]);
    assert.equal(result.receivedCount, 1);
    assert.equal(result.failedCount, 0);
    assert.deepEqual(result.actions.map((action) => action.taskId), [1005]);
    assert.equal(result.syncValue.actTot.map[329].score, 11);
    assert.equal(result.status.taskSlots.find((slot) => slot.taskId === 1005)?.received, true);
    assert.deepEqual(result.syncValue.actTot.taskRcdMap["329|0"].progress, {
      1001: 0,
      1005: 65,
      1007: 4,
    });
    assert.equal(result.syncValue.actTot.map[329].bms, before.actTot.map[329].bms);
    assert.equal(result.syncValue.actTot.map[329].ems, before.actTot.map[329].ems);
    assert.deepEqual(result.syncValue.$timeAuthority, before.$timeAuthority);
    assert.equal(requests.some(({ iface }) => /direct|refresh|unlock|gift|shop/i.test(iface)), false);
  } finally {
    process.env = isolation.oldEnv;
    fs.rmSync(isolation.dir, { recursive: true, force: true });
  }
});

test("unconfirmed receive is not resent during the same cyclic-note round", async () => {
  const isolation = withEnabledSetting();
  try {
    process.env.PROFILE_SETTINGS_PATH = isolation.settingsPath;
    const sync = makeSync(329, { 1001: 0, 1005: 65, 1007: 4 });
    const requests = [];
    const result = await autoHandleCyclicNote({
      async request(iface, args) {
        requests.push({ iface, args });
        if (iface === "gs.actCyclicNote.enter") return { v: sync };
        if (iface === "gs.actCyclicNote.recvTaskRwd") return { v: {} };
        throw new Error(`unexpected request ${iface}`);
      },
    }, "token", sync, 1, options(), cyclicNoteState);

    assert.equal(requests.filter(({ iface }) => iface === "gs.actCyclicNote.recvTaskRwd").length, 1);
    assert.equal(result.receivedCount, 0);
    assert.equal(result.failedCount, 1);
    assert.equal(result.failedActions[0]?.reason, "recv-task-rwd-unconfirmed");
  } finally {
    process.env = isolation.oldEnv;
    fs.rmSync(isolation.dir, { recursive: true, force: true });
  }
});

test("no cyclic note action still returns the latest partial enter sync", async () => {
  const isolation = withEnabledSetting();
  try {
    process.env.PROFILE_SETTINGS_PATH = isolation.settingsPath;
    const baseline = makeSync(329, { 1001: 2, 1005: 64, 1007: 4 }, {
      1001: 0,
      1005: 0,
      1007: 0,
    });
    const partialEnter = {
      actTot: {
        map: { 329: { score: 13 } },
        taskRcdMap: {
          "329|0": {
            progress: { 1001: 3, 1005: 65, 1007: 5 },
            recvMap: { 1001: 0, 1005: 0, 1007: 0 },
          },
        },
      },
    };
    const requests = [];
    const result = await autoHandleCyclicNote({
      async request(iface, args) {
        requests.push({ iface, args });
        if (iface === "gs.actCyclicNote.enter") return { v: partialEnter };
        throw new Error(`unexpected request ${iface}`);
      },
    }, "token", baseline, 1, options(), cyclicNoteState);

    assert.deepEqual(requests, [
      { iface: "gs.actCyclicNote.enter", args: { batchId: 329 } },
    ]);
    assert.equal(result.actionCount, 0);
    assert.equal(result.receivedCount, 0);
    assert.notEqual(result.syncValue, baseline);
    assert.equal(result.syncValue.actTot.map[329].score, 13);
    assert.deepEqual(result.syncValue.actTot.taskRcdMap["329|0"].progress, {
      1001: 3,
      1005: 65,
      1007: 5,
    });
    assert.deepEqual(result.syncValue.actTot.taskRcdMap["329|0"].recvMap, {
      1001: 0,
      1005: 0,
      1007: 0,
    });
    assert.equal(result.syncValue.actTot.map[329].bms, baseline.actTot.map[329].bms);
    assert.equal(result.syncValue.actTot.map[329].ems, baseline.actTot.map[329].ems);
    assert.deepEqual(result.syncValue.$timeAuthority, baseline.$timeAuthority);
    assert.equal(result.status.timeTrusted, true);
    assert.equal(result.status.clockSource, "server-heartbeat-corrected");
    assert.equal(result.status.timeAuthorityReason, null);
    assert.equal(result.status.taskSlots.length, 3);
    assert.deepEqual(result.status.taskSlots.map(({ taskId, current }) => ({ taskId, current })), [
      { taskId: 1001, current: 3 },
      { taskId: 1005, current: 65 },
      { taskId: 1007, current: 5 },
    ]);
  } finally {
    process.env = isolation.oldEnv;
    fs.rmSync(isolation.dir, { recursive: true, force: true });
  }
});

test("without a completed slot, only the highest reward route handler is called once", async () => {
  const isolation = withEnabledSetting();
  try {
    process.env.PROFILE_SETTINGS_PATH = isolation.settingsPath;
    const sync = makeSync(329, { 1001: 0, 1005: 4, 1007: 0 });
    const requests = [];
    let enters = 0;
    let handlerCalls = 0;
    const result = await autoHandleCyclicNote({
      async request(iface, args) {
        requests.push({ iface, args });
        if (iface === "gs.actCyclicNote.enter") return { v: sync };
        throw new Error(`unexpected request ${iface}`);
      },
    }, "token", sync, 2, options({
      cyclicNoteTaskHandler: async ({ target }) => {
        handlerCalls += 1;
        assert.equal(target.taskId, 1005);
        assert.equal(target.route, "water");
        return { syncValue: sync, actionCount: 1, actions: [{ taskId: target.taskId }] };
      },
    }), cyclicNoteState);

    assert.equal(handlerCalls, 1);
    assert.equal(result.actionCount, 1);
    assert.deepEqual(requests, [
      { iface: "gs.actCyclicNote.enter", args: { batchId: 329 } },
      { iface: "gs.actCyclicNote.enter", args: { batchId: 329 } },
    ]);
  } finally {
    process.env = isolation.oldEnv;
    fs.rmSync(isolation.dir, { recursive: true, force: true });
  }
});

test("highest unsupported reward delegates to the next highest supported route handler", async () => {
  const isolation = withEnabledSetting();
  try {
    process.env.PROFILE_SETTINGS_PATH = isolation.settingsPath;
    const sync = makeSync(
      329,
      { 1009: 0, 1005: 4, 1007: 0 },
      {},
      [1009, 1005, 1007],
    );
    const requests = [];
    let handlerCalls = 0;
    const result = await autoHandleCyclicNote({
      async request(iface, args) {
        requests.push({ iface, args });
        if (iface === "gs.actCyclicNote.enter") return { v: sync };
        throw new Error(`unexpected request ${iface}`);
      },
    }, "token", sync, 3, options({
      cyclicNoteTaskHandler: async ({ target }) => {
        handlerCalls += 1;
        assert.equal(target.taskId, 1005);
        assert.equal(target.route, "water");
        return { syncValue: sync, actionCount: 1, actions: [{ taskId: target.taskId }] };
      },
    }), cyclicNoteState);

    assert.equal(handlerCalls, 1);
    assert.equal(result.actionCount, 1);
    assert.deepEqual(requests, [
      { iface: "gs.actCyclicNote.enter", args: { batchId: 329 } },
      { iface: "gs.actCyclicNote.enter", args: { batchId: 329 } },
    ]);
    assert.equal(requests.some(({ iface }) => iface === "gs.actCyclicNote.recvTaskRwd"), false);
    assert.equal(requests.some(({ iface }) => /direct|refresh|unlock|gift|box|shop/i.test(iface)), false);
  } finally {
    process.env = isolation.oldEnv;
    fs.rmSync(isolation.dir, { recursive: true, force: true });
  }
});
