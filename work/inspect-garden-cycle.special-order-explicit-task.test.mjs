import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { estimateExperienceAction, loadExperienceSettlementConfig } from "./experience-settlement.mjs";

import {
  assignCycleEnv,
  makeSync,
  raw,
  writeCycleTestSettings,
  cycleTestSettingsPath,
} from "./fixtures/cycle-test-helpers.mjs";

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：特殊订单显式当前任务与中央同步字段合并。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("runGardenCycle uses the explicit current satin task without enter", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-satin-state-regression-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  const oldLog = console.log;
  const logs = [];
  Date.now = () => Date.parse("2026-09-01T22:20:00.000+08:00");
  console.log = (line = "") => logs.push(String(line));
  const settingsPath = writeCycleTestSettings(outDir);
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_SUBMIT_SPECIAL_ORDERS: "1",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_SUBMIT_MAIN_TASKS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { runGardenCycle } = await import(
      `./inspect-garden-dryrun.mjs?satin-state-regression=${Date.now()}`
    );
    const requestLog = [];
    const baseSync = makeSync({}, 0);
    const oldSatin = {
      flowers: [[23238, 6]],
      finishCnt: 52,
      isVideo: 0,
      cTime: "2026-09-01T14:10:00.000Z",
      cdTime: "2026-09-01T14:10:00.000Z",
    };
    const currentSatin = {
      flowers: [[23078, 1], [23095, 5]],
      finishCnt: 53,
      isVideo: 0,
      cTime: "2026-09-01T14:16:43.000Z",
      cdTime: "2026-09-01T14:16:43.000Z",
    };
    const staleSync = {
      ...baseSync,
      $usrTot: {
        ...baseSync.$usrTot,
        data: {
          ...baseSync.$usrTot.data,
          bag: {
            ...baseSync.$usrTot.data.bag,
            23238: 6,
            23078: 1,
            23095: 5,
          },
        },
        cntMap: {
          105: { type: 105, tdyCnt: 40, totCnt: 40, rTime: "2026-09-01T18:00:00.000+08:00" },
          109: { type: 109, tdyCnt: 1, totCnt: 11, rTime: "2026-09-01T18:00:00.000+08:00" },
          116: { type: 116, tdyCnt: 1, totCnt: 1, rTime: "2026-09-01T18:00:00.000+08:00" },
        },
      },
      orderFlowerTot: {
        orderFlower: {
          orderSatin: oldSatin,
          orderDecorate: {
            flowers: [[23001, 1]], finishCnt: 1, isVideo: 0,
            cTime: "2026-09-01T14:10:00.000Z", cdTime: "2099-09-01T14:10:00.000Z",
          },
        },
      },
    };
    const currentSync = {
      ...staleSync,
      orderFlowerTot: {
        orderFlower: {
          ...staleSync.orderFlowerTot.orderFlower,
          orderSatin: currentSatin,
        },
      },
    };
    let authoritativeExp = 1_000_000;
    const currentAuthoritySync = () => ({
      ...currentSync,
      $usrTot: {
        ...currentSync.$usrTot,
        data: {
          ...currentSync.$usrTot.data,
          lvl: 40,
          lvlExp: authoritativeExp,
          nextExp: 10_000_000,
        },
      },
    });
    const defaultExperienceConfig = loadExperienceSettlementConfig();
    const recordedExperienceConfig = {
      ...defaultExperienceConfig,
      flowers: new Map(defaultExperienceConfig.flowers),
    };
    // The captured current task settled for 520: 23078 x1 (300) and 23095 x5
    // (44 each). Keep this recorded task configuration local to this replay;
    // it exercises the state-authority path without changing production data.
    recordedExperienceConfig.flowers.set(23095, { id: 23095, experience: 44 });
    const estimatedOld = estimateExperienceAction({
      iface: "gs.orderFlower.finishSatinOrder",
      arg: {},
      syncValue: staleSync,
      config: recordedExperienceConfig,
      nowMs: Date.now(),
    });
    const estimatedCurrent = estimateExperienceAction({
      iface: "gs.orderFlower.finishSatinOrder",
      arg: {},
      syncValue: currentSync,
      config: recordedExperienceConfig,
      nowMs: Date.now(),
    });
    assert.equal(estimatedOld.maxExp, 360);
    assert.equal(estimatedCurrent.maxExp, 520);

    let orderEnterCount = 0;
    let landRefreshCount = 0;
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") {
          landRefreshCount += 1;
          return raw(currentAuthoritySync());
        }
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw(currentAuthoritySync());
        if (iface === "gs.orderFlower.enter") {
          orderEnterCount += 1;
          return raw(currentAuthoritySync());
        }
        if (iface === "gs.orderFlower.finishSatinOrder") {
          authoritativeExp = 1_000_520;
          return raw({
            ...currentAuthoritySync(),
            orderFlowerTot: { orderFlower: { orderSatin: currentSatin } },
          });
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    const result = await runGardenCycle(ws, "test-token", currentSync, 1, {
      experienceConfig: recordedExperienceConfig,
    });

    assert.deepEqual(
      requestLog.filter((entry) => entry.iface === "gs.orderFlower.finishSatinOrder"),
      [{ iface: "gs.orderFlower.finishSatinOrder", args: {} }],
    );
    assert.equal(orderEnterCount, 0);
    assert.equal(result.orderFlowerTot.orderFlower.orderSatin.finishCnt, 53);
    assert.deepEqual(result.orderFlowerTot.orderFlower.orderSatin.flowers, [[23078, 1], [23095, 5]]);
    assert.equal(result.$usrTot.data.lvlExp, 1_000_520);
    const parsedLogs = logs.map((line) => {
      try { return JSON.parse(line); } catch { return null; }
    }).filter(Boolean);
    assert.equal(parsedLogs.some((entry) => (
      entry.step === "specialOrderSubmitted" && entry.kind === "satin"
    )), true);
    const satinAudit = parsedLogs.find((entry) => (
      entry.step === "experienceSettlementAudit"
      && entry.iface === "gs.orderFlower.finishSatinOrder"
    ));
    assert.equal(satinAudit?.predictedMaxExp, 520);
    assert.equal(satinAudit?.actualExpDelta, 520);
    assert.equal(parsedLogs.some((entry) => entry.step === "experienceGuardActionSkip"), false);
    assert.equal(parsedLogs.some((entry) => entry.step === "experienceUnexpectedSettlement"), false);
    assert.equal(parsedLogs.some((entry) => entry.step === "experienceSnapshotRegression"), false);
  } finally {
    console.log = oldLog;
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("central game sync replaces explicit order fields and preserves omitted fields", async () => {
  const { mergeGameSync } = await import("./garden-state.mjs");
  const oldSatin = { flowers: [[23238, 6]], finishCnt: 52, isVideo: 0, cTime: "old", cdTime: "old" };
  const oldDecorate = { flowers: [[23067, 5]], finishCnt: 51, isVideo: 0, cTime: "old", cdTime: "old" };
  const oldMap = { 8: { boxId: 8, flowers: [[23001, 1]], finishCnt: 7 } };
  const base = {
    orderFlowerTot: {
      orderFlower: {
        orderSatin: oldSatin,
        orderDecorate: oldDecorate,
        orderMap: oldMap,
      },
    },
    taskTot: { main: { curTaskId: 1 } },
  };
  const authority = {
    orderFlowerTot: {
      orderFlower: {
        orderSatin: { flowers: [[23078, 1], [23095, 5]], finishCnt: 53, isVideo: 0, cTime: "new", cdTime: "new" },
        orderDecorate: { flowers: [[23067, 1]], finishCnt: 52, isVideo: 0, cTime: "new", cdTime: "new" },
        orderMap: { 9: { boxId: 9, flowers: [[23002, 1]], finishCnt: 8 } },
      },
    },
  };
  const merged = mergeGameSync(base, authority);
  assert.deepEqual(merged.orderFlowerTot.orderFlower, authority.orderFlowerTot.orderFlower);

  const partial = mergeGameSync(merged, { taskTot: { main: { curTaskId: 2 } } });
  assert.deepEqual(partial.orderFlowerTot.orderFlower, authority.orderFlowerTot.orderFlower);
  assert.equal(partial.taskTot.main.curTaskId, 2);
});
