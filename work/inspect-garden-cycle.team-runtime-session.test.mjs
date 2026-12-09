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
} from "./fixtures/cycle-test-helpers.mjs";

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：组队运行时生命周期与自动化会话。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("real team runtime stops per-order fatal checkpoints before resync or later actions", async () => {
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  const nowMs = Date.parse("2026-07-24T02:00:00.000Z");
  Date.now = () => nowMs;

  try {
    const { runGardenCycle } = await import(
      `./inspect-garden-dryrun.mjs?real-per-order-team-fatal-semantics=${Date.now()}`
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
          path.join(os.tmpdir(), `garden-cycle-real-${orderKind}-${fatalCase.name}-`),
        );
        const settingsPath = path.join(outDir, "profile-settings.json");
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
          ...makeSync({}, 99),
          $usrTot: {
            data: {
              lvl: 40,
              lvlExp: 1000000,
              nextExp: 10000000,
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
        const afterFatalRequests = [];
        const fatalError = fatalCase.createError();
        let fatalObserved = false;
        const ws = {
          async request(iface, args) {
            requestLog.push({ iface, args });
            if (fatalObserved) afterFatalRequests.push(iface);
            if (iface === "gs.usrLand.refresh") return raw(currentSync);
            if (iface === "gs.usr.heartTick") return raw({});
            if (iface === "gs.usr.lazySync") return raw({ taskTot: currentSync.taskTot });
            if (iface === "gs.orderFlower.enter") return raw(currentSync);
            if (
              iface === "gs.orderFlower.finishSatinOrder"
              || iface === "gs.orderFlower.finishDecorateOrder"
            ) {
              currentSync = {
                ...currentSync,
                orderTeamTot: {
                  orderTeam: {
                    status: 2,
                    startTime: nowMs,
                    orderNum: 1,
                    flowerId: 23001,
                  },
                },
              };
              return raw({ orderTeamTot: currentSync.orderTeamTot });
            }
            if (iface === "gs.orderFlower.finishOrder") {
              const orderMap = { ...currentSync.orderFlowerTot.orderFlower.orderMap };
              delete orderMap[args.boxId];
              currentSync = {
                ...currentSync,
                taskTot: {
                  main: {
                    ...currentSync.taskTot.main,
                    curValue: currentSync.taskTot.main.curValue + 1,
                  },
                },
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
                    ...currentSync.orderFlowerTot.orderFlower,
                    orderMap,
                  },
                },
              };
              return raw({
                taskTot: currentSync.taskTot,
                orderTeamTot: currentSync.orderTeamTot,
                orderFlowerTot: currentSync.orderFlowerTot,
              });
            }
            if (iface === "gs.orderTeam.submitOrder") {
              fatalObserved = true;
              throw fatalError;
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
          ),
          (error) => error === fatalError,
          `${orderKind} ${fatalCase.name} must reject with the original Error object`,
        );
        assert.equal(
          requestLog.filter(({ iface }) => iface === "gs.orderTeam.submitOrder").length,
          1,
          `${orderKind} ${fatalCase.name} must not retry the team submit`,
        );
        assert.equal(
          requestLog.filter(({ iface }) => [
            "gs.orderFlower.finishSatinOrder",
            "gs.orderFlower.finishDecorateOrder",
            "gs.orderFlower.finishOrder",
          ].includes(iface)).length,
          1,
          `${orderKind} ${fatalCase.name} must stop before a later resident action`,
        );
        assert.deepEqual(
          afterFatalRequests,
          [],
          `${orderKind} ${fatalCase.name} must not issue refreshTruth lazySync or any later request`,
        );
        fs.rmSync(outDir, { recursive: true, force: true });
      }
    }
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
  }
});

test("team checkpoint archives use outputs by default and preserve an explicit account status directory", async () => {
  const oldEnv = { ...process.env };
  const oldCwd = process.cwd();
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-team-archive-root-"));
  const oldNow = Date.now;
  const nowMs = Date.parse("2026-07-24T02:00:00.000Z");
  Date.now = () => nowMs;

  try {
    const { runGardenCycle } = await import(
      `./inspect-garden-dryrun.mjs?team-archive-default-dir=${Date.now()}`
    );
    fs.mkdirSync(path.join(rootDir, "work"), { recursive: true });
    fs.copyFileSync(
      path.join(oldCwd, "work", "g-data.69b61.text"),
      path.join(rootDir, "work", "g-data.69b61.text"),
    );
    process.chdir(rootDir);
    assignCycleEnv({
      AUTO_HANDLE_TEAM_ORDERS: "1",
      AUTO_SUBMIT_SPECIAL_ORDERS: "0",
      AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
      AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
      AUTO_HANDLE_FLOWER_RACK: "0",
      AUTO_HANDLE_PEARL: "0",
      AUTO_SUBMIT_MAIN_TASKS: "0",
    });

    for (const statusDir of [null, path.join(rootDir, "account-status")]) {
      if (statusDir == null) delete process.env.STATUS_DOC_DIR;
      else process.env.STATUS_DOC_DIR = statusDir;
      const expectedStatusDir = statusDir || path.join(rootDir, "outputs");
      let currentSync = {
        ...makeSync({}, 99),
        $usrTot: {
          ...makeSync({}, 99).$usrTot,
          data: {
            ...makeSync({}, 99).$usrTot.data,
            id: statusDir == null ? "default-output-user" : "account-output-user",
          },
        },
        orderTeamTot: {
          orderTeam: {
            status: statusDir == null ? 2 : 1,
            ...(statusDir == null
              ? { startTime: nowMs }
              : { startTime: null }),
            orderNum: 1,
            flowerId: 23001,
          },
        },
      };
      const ws = {
        async request(iface) {
          if (iface === "gs.usrLand.refresh") return raw(currentSync);
          if (iface === "gs.usr.heartTick") return raw({});
          if (iface === "gs.usr.lazySync") return raw({});
          if (iface === "gs.orderFlower.enter") return raw(currentSync);
          if (iface === "gs.orderTeam.takeOrder") {
            currentSync = {
              ...currentSync,
              orderTeamTot: {
                orderTeam: {
                  ...currentSync.orderTeamTot.orderTeam,
                  status: 2,
                  activeTime: nowMs - 999,
                  cTime: nowMs - 1_000,
                },
              },
            };
            return raw({ orderTeamTot: currentSync.orderTeamTot });
          }
          if (iface === "gs.orderTeam.submitOrder" || iface === "gs.orderTeam.recvRwd") {
            currentSync = {
              ...currentSync,
              orderTeamTot: {
                orderTeam: {
                  ...currentSync.orderTeamTot.orderTeam,
                  status: iface === "gs.orderTeam.submitOrder" ? 3 : 0,
                },
              },
            };
            return raw({ orderTeamTot: currentSync.orderTeamTot });
          }
          throw new Error(`unexpected iface ${iface}`);
        },
      };

      await runGardenCycle(
        withDefaultExperienceLazySync(ws),
        "test-token",
        currentSync,
        1,
      );

      const archiveDir = path.join(expectedStatusDir, "team-orders");
      const archiveFiles = fs.readdirSync(archiveDir);
      assert.equal(archiveFiles.filter((name) => name.endsWith(".json")).length, 1);
      assert.equal(archiveFiles.filter((name) => name.endsWith(".html")).length, 1);
    }
  } finally {
    Date.now = oldNow;
    process.chdir(oldCwd);
    process.env = oldEnv;
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test("runAutomationSession creates one team runtime and reuses it across cycle calls", () => {
  const source = fs.readFileSync(
    path.join("work", "inspect-garden-dryrun.mjs"),
    "utf8",
  );
  assert.match(
    source,
    /const teamOrderRuntime = createTeamOrderSessionRuntime\(syncValue/,
  );
  assert.match(
    source,
    /runGardenCycle\(ws,\s*gsToken,\s*syncValue,\s*cycle,\s*\{\s*teamOrderRuntime,\s*accountScheduler\s*\}\)/,
  );
});

test("runAutomationSession always closes the active websocket when the loop exits", () => {
  const source = fs.readFileSync(
    path.join("work", "inspect-garden-dryrun.mjs"),
    "utf8",
  );
  const loopBranch = source.match(
    /if \(\["auto-loop", "loop", "watch"\]\.includes\(process\.env\.ACTION\)\) \{([\s\S]*?)\n  let land =/,
  )?.[1] || "";

  assert.match(loopBranch, /finally \{\s*ws\.close\(\);\s*\}/);
  assert.equal(loopBranch.match(/ws\.close\(\)/g)?.length, 1);
});
