import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  VIDEO_REWARDS_OFF_FOR_CYCLE_TEST,
  assignCycleEnv,
  cycleTestSettingsPath,
  makeSync,
  raw,
  withDefaultExperienceLazySync,
} from "./fixtures/cycle-test-helpers.mjs";

const FIXED_NOW_MS = Date.parse("2026-06-16T02:30:00.000Z");

function buildPearlSync(overrides = {}) {
  return {
    ...makeSync({}, 0),
    $usrTot: {
      data: {
        bag: { 7: 99, 23001: 0, 9001: overrides.hireItemCount ?? 6 },
      },
    },
    pearlTot: {
      pearl: {
        recvDailyDate: overrides.recvDailyDate ?? "2026-06-16T02:00:00.000Z",
      },
      placeMap: { 1: { placeId: 1 } },
      recommendList: [7001],
      otherHireMap: {},
    },
  };
}

function createPearlWs(requestLog) {
  return {
    async request(iface, args) {
      requestLog.push({ iface, args });
      if (iface === "gs.pearl.getHireStateByUids") {
        assert.deepEqual(args, { uids: [7001] });
        return raw({ pearlTot: { otherHireMap: {} } });
      }
      if (iface === "gs.pearlPlace.hire") {
        assert.deepEqual(args, { placeId: 1, dstUid: 7001 });
        return raw({
          pearlTot: {
            placeMap: {
              1: {
                placeId: 1,
                laborUid: 7001,
                laborEndTime: "2026-06-16T03:30:00.000Z",
                everyMakeNum: 2,
                recvCnt: 0,
                surplusRecvNum: 0,
              },
            },
          },
        });
      }
      throw new Error(`unexpected iface ${iface}`);
    },
  };
}

function configurePearlOnlyEnv(outDir, { reserve = 5, env = {} } = {}) {
  const settingsPath = cycleTestSettingsPath(outDir);
  fs.writeFileSync(settingsPath, JSON.stringify({
    ...VIDEO_REWARDS_OFF_FOR_CYCLE_TEST,
    experienceGuardThresholdPercent: 0,
    pearlHireItemReserveCount: reserve,
  }), "utf8");
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    AUTO_ONLY: "pearl",
    ACTION: "auto-loop",
    MAX_CYCLES: "1",
    AUTO_HANDLE_PEARL: "1",
    PEARL_MAX_HIRES_PER_CYCLE: "1",
    PEARL_HIRE_ITEM_ID: "9001",
    PEARL_HIRE_TIME_SECONDS: "3600",
    PEARL_GATHER_CD_SECONDS: "600",
    PEARL_REST_TIME_SECONDS: "1800",
    PEARL_CHECK_HIRE_STATE: "1",
    ...env,
  });
  return settingsPath;
}

async function withIsolatedPearlTest(fn) {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "auto-only-pearl-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  Date.now = () => FIXED_NOW_MS;
  try {
    await fn(outDir);
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
}

function readSummary(outDir) {
  const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
  return statusJson.summary;
}

test("AUTO_ONLY pearl gate only enables the auto-loop MAX_CYCLES=1 path", async () => {
  const { resolvePearlOnlyAutoLoop } = await import(
    `./inspect-garden-dryrun.mjs?auto-only-gate=${Date.now()}`
  );
  assert.deepEqual(resolvePearlOnlyAutoLoop({}), {
    requested: false,
    enabled: false,
    reason: null,
  });
  assert.deepEqual(resolvePearlOnlyAutoLoop({
    AUTO_ONLY: "something-else",
    ACTION: "auto-loop",
    MAX_CYCLES: "1",
  }), {
    requested: false,
    enabled: false,
    reason: null,
  });
  assert.deepEqual(resolvePearlOnlyAutoLoop({
    AUTO_ONLY: "pearl",
    ACTION: "auto-loop",
    MAX_CYCLES: "1",
  }), {
    requested: true,
    enabled: true,
    reason: "pearl-only-single-cycle",
  });
  for (const unsafeEnv of [
    { AUTO_ONLY: "pearl", MAX_CYCLES: "1" },
    { AUTO_ONLY: "pearl", ACTION: "auto-loop" },
    { AUTO_ONLY: "pearl", ACTION: "auto-loop", MAX_CYCLES: "0" },
    { AUTO_ONLY: "pearl", ACTION: "auto-loop", MAX_CYCLES: "2" },
    { AUTO_ONLY: "pearl", ACTION: "loop", MAX_CYCLES: "1" },
    { AUTO_ONLY: "pearl", ACTION: "watch", MAX_CYCLES: "1" },
  ]) {
    assert.throws(
      () => resolvePearlOnlyAutoLoop(unsafeEnv),
      (error) => error.code === "AUTO_ONLY_PEARL_UNSAFE" && error.reasons.length > 0,
    );
  }
});

test("AUTO_ONLY=pearl once runs only the existing pearl line and writes summary state", async () => {
  await withIsolatedPearlTest(async (outDir) => {
    configurePearlOnlyEnv(outDir);
    const { runPearlOnlyAutoLoop } = await import(
      `./inspect-garden-dryrun.mjs?auto-only-runhn=${Date.now()}`
    );
    const requestLog = [];
    const ws = createPearlWs(requestLog);
    const next = await runPearlOnlyAutoLoop(ws, "test-token", buildPearlSync(), {});
    assert.deepEqual(
      requestLog.map((entry) => entry.iface),
      ["gs.pearl.getHireStateByUids", "gs.pearlPlace.hire"],
    );
    assert.ok(requestLog.every((entry) => entry.iface.startsWith("gs.pearl")));
    assert.equal(next.pearlTot.placeMap[1].laborUid, 7001);
    assert.equal(next.$usrTot.data.bag[9001], 5);
    const summary = readSummary(outDir);
    assert.equal(summary.autoOnly, "pearl");
    assert.equal(summary.pearlHireCount, 1);
    assert.equal(summary.pearlActionCount, 1);
  });
});

test("AUTO_ONLY=pearl keeps the profile hire-item reserve and pearl disable switch", async () => {
  await withIsolatedPearlTest(async (outDir) => {
    configurePearlOnlyEnv(outDir, { reserve: 100 });
    const { runPearlOnlyAutoLoop } = await import(
      `./inspect-garden-dryrun.mjs?auto-only-reserve=${Date.now()}`
    );
    const reserveLog = [];
    const reserveNext = await runPearlOnlyAutoLoop(
      createPearlWs(reserveLog),
      "test-token",
      buildPearlSync(),
      {},
    );
    assert.deepEqual(reserveLog, []);
    assert.equal(reserveNext.pearlTot.placeMap[1].laborUid, undefined);
    assert.equal(reserveNext.$usrTot.data.bag[9001], 6);
    const reserveSummary = readSummary(outDir);
    assert.equal(reserveSummary.autoOnly, "pearl");
    assert.equal(reserveSummary.pearlHireCount, 0);
    assert.equal(reserveSummary.pearlActionCount, 0);

    process.env.AUTO_HANDLE_PEARL = "0";
    const disabledLog = [];
    const disabledNext = await runPearlOnlyAutoLoop(
      createPearlWs(disabledLog),
      "test-token",
      buildPearlSync(),
      {},
    );
    assert.deepEqual(disabledLog, []);
    assert.equal(disabledNext.$usrTot.data.bag[9001], 6);
    assert.equal(readSummary(outDir).pearlHireCount, 0);
  });
});

test("pearl-only runner refuses to execute when the gate is not enabled", async () => {
  await withIsolatedPearlTest(async (outDir) => {
    configurePearlOnlyEnv(outDir);
    delete process.env.AUTO_ONLY;
    const { runPearlOnlyAutoLoop } = await import(
      `./inspect-garden-dryrun.mjs?auto-only-required=${Date.now()}`
    );
    const requestLog = [];
    await assert.rejects(
      () => runPearlOnlyAutoLoop(createPearlWs(requestLog), "test-token", buildPearlSync(), {}),
      (error) => error.code === "AUTO_ONLY_PEARL_GATE_REQUIRED",
    );
    assert.deepEqual(requestLog, []);
  });
});

test("without AUTO_ONLY the regular cycle keeps its existing behavior", async () => {
  await withIsolatedPearlTest(async (outDir) => {
    configurePearlOnlyEnv(outDir, {
      env: {
        AUTO_HANDLE_PEARL: "0",
        AUTO_SUBMIT_SPECIAL_ORDERS: "0",
        AUTO_HANDLE_TEAM_ORDERS: "0",
        AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
        AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
      },
    });
    // 只有「未设置 AUTO_ONLY」才保留原来的整轮行为；非空未知值由下方新契约拒绝。
    delete process.env.AUTO_ONLY;
    const { runGardenCycle } = await import(
      `./inspect-garden-dryrun.mjs?auto-only-unset-regression=${Date.now()}`
    );
    const requestLog = [];
    const ws = {
      async request(iface) {
        requestLog.push(iface);
        if (iface === "gs.usrLand.refresh") return raw(buildPearlSync());
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") {
          return raw({
            $usrTot: { data: { lvl: 40, lvlExp: 1000000, nextExp: 10000000, bag: { 7: 99 } } },
          });
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };
    const result = await runGardenCycle(
      withDefaultExperienceLazySync(ws, { allowUnknownExperience: true, allowUnknownWater: true }),
      "test-token",
      buildPearlSync(),
      1,
    );
    assert.ok(requestLog.includes("gs.usrLand.refresh"));
    assert.ok(requestLog.includes("gs.usr.heartTick"));
    assert.equal(requestLog.some((iface) => iface.startsWith("gs.pearl")), false);
    assert.equal(result.pearlTot.placeMap[1].laborUid, undefined);
  });
});

test("non-empty unknown AUTO_ONLY fails closed at startup before config or login", async () => {
  await withIsolatedPearlTest(async (outDir) => {
    configurePearlOnlyEnv(outDir, {
      env: { AUTO_ONLY: "unsupported-value-must-be-ignored" },
    });
    // 指向不存在的配置路径：若先读配置会得到其它错误；正确顺序应在读配置/登录前就拒绝。
    process.env.PROFILE_SETTINGS_PATH = path.join(outDir, "missing-settings.json");
    const { runAutomationSession } = await import(
      `./inspect-garden-dryrun.mjs?auto-only-unknown-guard=${Date.now()}`
    );
    await assert.rejects(
      () => runAutomationSession({}),
      (error) => error.code === "AUTO_ONLY_UNKNOWN" && /AUTO_ONLY/.test(error.message),
    );
    assert.equal(fs.existsSync(process.env.PROFILE_SETTINGS_PATH), false);
  });
});

test("runGardenCycle fails closed whenever AUTO_ONLY=pearl is set", async () => {
  await withIsolatedPearlTest(async (outDir) => {
    configurePearlOnlyEnv(outDir);
    const { runGardenCycle } = await import(
      `./inspect-garden-dryrun.mjs?auto-only-cycle-guard=${Date.now()}`
    );
    for (const envPatch of [{}, { MAX_CYCLES: "2" }, { ACTION: "loop", MAX_CYCLES: "1" }]) {
      Object.assign(process.env, envPatch);
      const requestLog = [];
      await assert.rejects(
        () => runGardenCycle(createPearlWs(requestLog), "test-token", buildPearlSync(), 1),
        (error) => error.code === "AUTO_ONLY_PEARL_REGULAR_CYCLE_FORBIDDEN",
      );
      assert.deepEqual(requestLog, []);
    }
  });
});

test("AUTO_ONLY=pearl on non-once settings fails closed without starting the whole cycle", async () => {
  await withIsolatedPearlTest(async (outDir) => {
    configurePearlOnlyEnv(outDir, { env: { MAX_CYCLES: "2" } });
    delete process.env.TEAM_ORDER_STOP_PATH;
    const { runAutomationSession } = await import(
      `./inspect-garden-dryrun.mjs?auto-only-main-guard=${Date.now()}`
    );
    for (const patch of [
      { ACTION: "auto-loop", MAX_CYCLES: "2" },
      { ACTION: "auto-loop", MAX_CYCLES: "0" },
      { ACTION: "loop", MAX_CYCLES: "1" },
      { ACTION: "watch", MAX_CYCLES: "1" },
    ]) {
      Object.assign(process.env, patch);
      await assert.rejects(
        () => runAutomationSession({}),
        (error) => error.code === "AUTO_ONLY_PEARL_UNSAFE" && error.reasons.length > 0,
      );
    }
  });
});
