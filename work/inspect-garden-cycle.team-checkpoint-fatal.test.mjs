import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  assignCycleEnv,
  getResidentOrderMainTaskForTest,
  makeSync,
  raw,
  withDefaultExperienceLazySync,
  cycleTestSettingsPath,
} from "./fixtures/cycle-test-helpers.mjs";

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：致命错误检查点与同步恢复。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("runGardenCycle refreshes truth after a team business rejection and continues without an old runner lock", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-team-error-isolation-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  const nowMs = Date.parse("2026-07-24T02:00:00.000Z");
  Date.now = () => nowMs;
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_HANDLE_TEAM_ORDERS: "1",
    AUTO_SUBMIT_SPECIAL_ORDERS: "1",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
    AUTO_SUBMIT_MAIN_TASKS: "0",
  });

  try {
    const { runGardenCycle } = await import(
      `./inspect-garden-dryrun.mjs?team-error-isolation=${Date.now()}`
    );
    let currentSync = {
      ...makeSync({}, 99),
      orderTeamTot: {
        orderTeam: {
          status: 2,
          startTime: nowMs,
          orderNum: 1,
          flowerId: 23001,
        },
      },
      orderFlowerTot: {
        orderFlower: {
          orderSatin: {},
          orderDecorate: {},
        },
      },
    };
    let teamRequestCount = 0;
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(currentSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({});
        if (iface === "gs.orderFlower.enter") return raw(currentSync);
        if (iface === "gs.orderTeam.submitOrder") {
          teamRequestCount += 1;
          if (teamRequestCount === 1) return { m: "team business rejected" };
          currentSync = {
            ...currentSync,
            orderTeamTot: { orderTeam: { status: 0 } },
          };
          return raw({ orderTeamTot: currentSync.orderTeamTot });
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    const first = await runGardenCycle(
      withDefaultExperienceLazySync(ws),
      "test-token",
      currentSync,
      1,
    );
    const firstTeamIndex = requestLog.findIndex((entry) => entry.iface === "gs.orderTeam.submitOrder");
    const laterGardenIndex = requestLog.findIndex((entry) => entry.iface === "gs.orderFlower.enter");
    assert.equal(teamRequestCount, 2);
    assert.ok(laterGardenIndex > firstTeamIndex);
    assert.equal(first.orderTeamTot.orderTeam.status, 0);
    const firstStatus = JSON.parse(
      fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"),
    );
    assert.equal(
      firstStatus.summary.cycleErrors.some((entry) => entry.step === "teamOrderCheckpointError"),
      false,
    );

    const second = await runGardenCycle(
      withDefaultExperienceLazySync(ws),
      "test-token",
      first,
      2,
    );
    assert.equal(teamRequestCount, 2);
    assert.equal(second.orderTeamTot.orderTeam.status, 0);
    assert.equal(requestLog.some((entry) => entry.args?.isCost === true), false);
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("team checkpoints preserve session-expired and websocket-timeout global semantics", async () => {
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  const nowMs = Date.parse("2026-07-24T02:00:00.000Z");
  Date.now = () => nowMs;
  assignCycleEnv({
    AUTO_HANDLE_TEAM_ORDERS: "1",
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { runGardenCycle } = await import(
      `./inspect-garden-dryrun.mjs?team-fatal-semantics=${Date.now()}`
    );
    const activeSync = {
      ...makeSync({}, 99),
      orderTeamTot: {
        orderTeam: {
          status: 2,
          startTime: nowMs,
          orderNum: 1,
          flowerId: 23001,
        },
      },
    };

    for (const message of [
      "账号已在其他设备登录",
      "WS request timeout gs.orderTeam.submitOrder",
    ]) {
      const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-team-fatal-"));
      process.env.STATUS_DOC_DIR = outDir;
      const ws = {
        async request(iface) {
          if (iface === "gs.usrLand.refresh") return raw(activeSync);
          if (iface === "gs.usr.heartTick") return raw({});
          if (iface === "gs.usr.lazySync") return raw({});
          if (iface === "gs.orderTeam.submitOrder") throw new Error(message);
          throw new Error(`unexpected iface ${iface}`);
        },
      };
      await assert.rejects(
        () => runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", activeSync, 1),
        new RegExp(message.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
      );
      fs.rmSync(outDir, { recursive: true, force: true });
    }
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
  }
});

test("per-order team checkpoints rethrow fatal errors before later resident-order actions", async () => {
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  const nowMs = Date.parse("2026-07-24T02:00:00.000Z");
  Date.now = () => nowMs;

  try {
    const { runGardenCycle } = await import(
      `./inspect-garden-dryrun.mjs?per-order-team-fatal-semantics=${Date.now()}`
    );
    const fatalCases = [
      {
        name: "session-expired",
        createError() {
          return new Error("账号已在其他设备登录");
        },
      },
      {
        name: "ws-request-timeout",
        createError() {
          return new Error("WS request timeout gs.orderTeam.submitOrder");
        },
      },
      {
        name: "experience-guard",
        createError() {
          const error = new Error("经验保护已停止收益类自动任务");
          error.reason = "experience-guard";
          error.category = "experience-guard";
          return error;
        },
      },
    ];

    for (const orderKind of ["special", "ordinary"]) {
      for (const fatalCase of fatalCases) {
        const outDir = fs.mkdtempSync(
          path.join(os.tmpdir(), `garden-cycle-${orderKind}-${fatalCase.name}-`),
        );
        const settingsPath = cycleTestSettingsPath(outDir);
        fs.writeFileSync(
          settingsPath,
          `${JSON.stringify({ autoSubmitOrdinaryResidentOrdersForLevelUp: true })}\n`,
          "utf8",
        );
        assignCycleEnv({
          STATUS_DOC_DIR: outDir,
          PROFILE_SETTINGS_PATH: settingsPath,
          AUTO_HANDLE_TEAM_ORDERS: "1",
          AUTO_SUBMIT_SPECIAL_ORDERS: "1",
          AUTO_SUBMIT_ORDINARY_RESIDENT_ORDERS: orderKind === "ordinary" ? "1" : "0",
          AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
          AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
          AUTO_HANDLE_FLOWER_RACK: "0",
          AUTO_HANDLE_PEARL: "0",
          AUTO_SUBMIT_MAIN_TASKS: "0",
        });

        const task = getResidentOrderMainTaskForTest();
        const taskId = Number(task.id);
        const targetValue = Number(task.value);
        let currentSync = {
          ...makeSync({}, orderKind === "special" ? 99 : 0),
          $usrTot: {
            data: {
              bag: {
                7: 99,
                23001: 99,
              },
            },
            cntMap: {
              105: {
                type: 105,
                tdyCnt: orderKind === "special" ? 98 : 0,
                rTime: "2026-07-24T01:00:00.000Z",
              },
              109: {
                type: 109,
                tdyCnt: orderKind === "special" ? 1 : 121,
                rTime: "2026-07-24T01:00:00.000Z",
              },
              116: {
                type: 116,
                tdyCnt: orderKind === "special" ? 1 : 121,
                rTime: "2026-07-24T01:00:00.000Z",
              },
            },
          },
          taskTot: {
            main: {
              curTaskId: taskId,
              curValue: targetValue - 2,
              recvMap: {},
            },
          },
          orderTeamTot: {
            orderTeam: { status: 0 },
          },
          orderFlowerTot: {
            orderFlower: {
              orderMap: {
                301: {
                  boxId: 301,
                  flowers: [[23001, 1]],
                  isVideo: 0,
                  cdTime: "2026-07-24T01:00:00.000Z",
                },
                302: {
                  boxId: 302,
                  flowers: [[23001, 1]],
                  isVideo: 0,
                  cdTime: "2026-07-24T01:00:00.000Z",
                },
              },
              orderSatin: { flowers: [[23001, 1]], finishCnt: 9, isVideo: 0 },
              orderDecorate: { flowers: [[23001, 1]], finishCnt: 7, isVideo: 0 },
            },
          },
        };
        const requestLog = [];
        const checkpointTriggers = [];
        const fatalError = fatalCase.createError();
        const teamOrderRuntime = {
          bind() {},
          capability() {
            return { ready: true, enabled: true };
          },
          config: {},
          runner: {
            async handle(syncValue, context) {
              checkpointTriggers.push(context.trigger);
              if (context.trigger === "startup") {
                return { syncValue, handled: false, finalReason: "idle" };
              }
              throw fatalError;
            },
          },
          takeFatalError() {
            return null;
          },
        };
        const ws = {
          async request(iface, args) {
            requestLog.push({ iface, args });
            if (iface === "gs.usrLand.refresh") return raw(currentSync);
            if (iface === "gs.usr.heartTick") return raw({});
            if (iface === "gs.usr.lazySync") return raw({ taskTot: currentSync.taskTot });
            if (iface === "gs.orderFlower.enter") return raw(currentSync);
            if (
              iface === "gs.orderFlower.finishSatinOrder"
              || iface === "gs.orderFlower.finishDecorateOrder"
            ) {
              return raw({});
            }
            if (iface === "gs.orderFlower.finishOrder") {
              delete currentSync.orderFlowerTot.orderFlower.orderMap[args.boxId];
              currentSync.taskTot.main.curValue += 1;
              return raw({
                taskTot: currentSync.taskTot,
                orderFlowerTot: currentSync.orderFlowerTot,
              });
            }
            throw new Error(`unexpected iface ${iface}`);
          },
        };

        await assert.rejects(
          () => runGardenCycle(
            withDefaultExperienceLazySync(ws),
            "test-token",
            currentSync,
            1,
            { teamOrderRuntime },
          ),
          (error) => error === fatalError,
          `${orderKind} ${fatalCase.name}`,
        );
        assert.deepEqual(
          checkpointTriggers,
          [
            "startup",
            orderKind === "special"
              ? "special-order-submitted"
              : "ordinary-resident-order-submitted",
          ],
          `${orderKind} ${fatalCase.name} must not retry the team checkpoint`,
        );
        const residentSubmitIfaces = requestLog
          .map(({ iface }) => iface)
          .filter((iface) => [
            "gs.orderFlower.finishSatinOrder",
            "gs.orderFlower.finishDecorateOrder",
            "gs.orderFlower.finishOrder",
          ].includes(iface));
        assert.equal(
          residentSubmitIfaces.length,
          1,
          `${orderKind} ${fatalCase.name} must stop before the next resident order`,
        );
        fs.rmSync(outDir, { recursive: true, force: true });
      }
    }
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
  }
});
