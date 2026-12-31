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
import { getDryrunSourceFiles, readDryrunSourceBundle } from "./fixtures/dryrun-source-bundle.mjs";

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
        const settingsPath = cycleTestSettingsPath(outDir);
        fs.writeFileSync(
          settingsPath,
          // 普通单分支把丝绸/建材当日数拉到 121（为了让它们的 120 日上限已满，从而只走普通单），
          // 但「居民订单板总数 = 105 + (109-1) + (116-1)」会因此变成 240，撞上默认 200 单日目标，
          // 普通单反而永远发不出去。日目标 0 = 关闭该上限（账号设置里的可配置值，0 合法），
          // 本用例只验致命错误的传播与停手，不验日目标。
          `${JSON.stringify({ autoSubmitOrdinaryResidentOrdersForLevelUp: true, residentOrderDailyTarget: 0 })}\n`,
          "utf8",
        );
        assignCycleEnv({
          STATUS_DOC_DIR: outDir,
          PROFILE_SETTINGS_PATH: settingsPath,
          // 经验等级保护的状态文件默认按 PROFILE_SETTINGS_PATH 的「祖父目录」推导，
          // 而这里 settings 直接放在 mkdtemp 目录下 ⇒ 祖父目录是系统临时目录，
          // 所有用例共用 %TEMP%/system/experience-guards/<profileId>.json。
          // 一旦别的用例在里面写过带账号身份的合法状态，本用例的「无身份同步包」就会被判成
          // experience-guard-account-identity-mismatch，satin/decorate 全部被拦，永远等不到那条致命错误。
          // 因此把状态文件显式指到本用例自己的临时目录（仅测试隔离，不改业务逻辑）。
          EXPERIENCE_GUARD_STATE_PATH: path.join(outDir, "experience-guard-state.json"),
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
          // 经验保护要求同步包能给出账号身份（accountUid + serverIdx），否则状态直接判 invalid。
          // id / $loginServerIdx 是真实同步包里就有的字段，这里按真实形状补齐。
          id: "cycle-real-fatal-account",
          $loginServerIdx: 1,
          // r128：本用例验致命错误传播与普通单致命停手；旧夹具无 buff 会让普通单先被双倍门等待，永远等不到致命错误响应。
          videoDouble: { eTime: "2026-07-24T03:00:00.000Z" },
          $usrTot: {
            data: {
              id: "cycle-real-fatal-account",
              lvl: 40,
              lvlExp: 1000000,
              nextExp: 10000000,
              bag: {
                7: 99,
                23001: 99,
              },
            },
            cntMap: {
              // 居民订单板计数口径 = cntMap[105].tdyCnt + max(109-1,0) + max(116-1,0)。
              // 49/99 停点保护下「本批可提交数 = 下一个停点 - 当前数 - 1」，所以当前数最多只能到 97（离 99 两格），
              // 才恰好放行 1 个动作；98 会让可提交数变成 0，satin/decorate 永远不会被提交。
              105: {
                type: 105,
                tdyCnt: orderKind === "special" ? 97 : 0,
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
                // 普通居民单同样要求 cTime/finishCnt（validateResidentOrderAuthority 的必填项），
                // 缺 cTime 会被判订单状态不完整 → readyOrdinaryCount 有值但动作永远建不出来。
                301: {
                  boxId: 301,
                  flowers: [[23001, 1]],
                  isVideo: 0,
                  finishCnt: 0,
                  cTime: "2026-07-24T01:00:00.000Z",
                  cdTime: "2026-07-24T01:00:00.000Z",
                },
                302: {
                  boxId: 302,
                  flowers: [[23001, 1]],
                  isVideo: 0,
                  finishCnt: 0,
                  cTime: "2026-07-24T01:00:00.000Z",
                  cdTime: "2026-07-24T01:00:00.000Z",
                },
              },
              // cTime / cdTime 自 b4e2d75（2026-12-04）起被 validateResidentOrderAuthority 判为必填：
              // 缺了它们订单状态是「不完整」，satin/decorate 永远不会进入提交动作，用例也就永远等不到
              // 那条本该抛出的致命错误。这里按真实服务端字段补齐（cdTime 已过期 ⇒ 剩余冷却 0）。
              orderSatin: {
                flowers: [[23001, 1]], finishCnt: 9, isVideo: 0,
                cTime: "2026-07-24T01:00:00.000Z", cdTime: "2026-07-24T01:00:00.000Z",
              },
              orderDecorate: {
                flowers: [[23001, 1]], finishCnt: 7, isVideo: 0,
                cTime: "2026-07-24T01:00:00.000Z", cdTime: "2026-07-24T01:00:00.000Z",
              },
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
  // 常规自动循环已整段搬进 regular-auto-loop-line.mjs：断言必须同时锁住 dryrun 的导入闭包、
  // mainInternal 的 driver 调用/依赖注入，以及 driver 函数体里的原位置，不能只在任意外围文本找名字。
  const mainSource = fs.readFileSync(new URL("./inspect-garden-dryrun.mjs", import.meta.url), "utf8");
  const driverSource = fs.readFileSync(new URL("./regular-auto-loop-line.mjs", import.meta.url), "utf8");
  assert.ok(getDryrunSourceFiles().includes("regular-auto-loop-line.mjs"), "常规循环 driver 必须在 dryrun import 闭包内");
  const bundle = readDryrunSourceBundle();
  assert.ok(bundle.includes(driverSource), "dryrun 源码闭包应实际包含搬出的 driver 模块");
  assert.ok(mainSource.includes('import { runRegularAutoLoopDriver } from "./regular-auto-loop-line.mjs";'));
  const mainStart = mainSource.indexOf("async function mainInternal(");
  const driverCallIndex = mainSource.indexOf("if (await runRegularAutoLoopDriver({", mainStart);
  assert.ok(mainStart > 0 && driverCallIndex > mainStart, "mainInternal 必须实际调用搬出的常规循环 driver");
  assert.match(
    mainSource.slice(driverCallIndex),
    /^if \(await runRegularAutoLoopDriver\(\{[\s\S]*?\}, automationState\)\) return;/,
  );
  const driverCall = mainSource.slice(driverCallIndex, mainSource.indexOf("}, automationState)) return;", driverCallIndex));
  for (const injected of ["runGardenCycle", "waitWithOnlineHeartTick", "finalizeUserStopped"]) {
    assert.ok(driverCall.includes(injected), "mainInternal 应把 " + injected + " 注入 driver");
  }
  const driverStart = driverSource.indexOf("export async function runRegularAutoLoopDriver(");
  const driverEnd = driverSource.indexOf("\n  return false;\n}", driverStart);
  assert.ok(driverStart > 0 && driverEnd > driverStart);
  const driverBody = driverSource.slice(driverStart, driverEnd);
  const runtimeIndex = driverBody.indexOf("const teamOrderRuntime = createTeamOrderSessionRuntime(syncValue, options);");
  const cycleIndex = driverBody.search(/runGardenCycle\(ws,\s*gsToken,\s*syncValue,\s*cycle,\s*\{\s*teamOrderRuntime,\s*accountScheduler,/);
  assert.ok(runtimeIndex > 0, "driver 内必须创建唯一 teamOrderRuntime");
  assert.ok(cycleIndex > runtimeIndex, "driver 必须在创建 runtime 后调用 runGardenCycle");
  assert.match(
    driverBody,
    // 断言意图不变：runGardenCycle 的选项对象里必须同时带 teamOrderRuntime 与 accountScheduler（两者必须相邻且按此顺序）。
    // 原写法额外要求「选项对象在 accountScheduler 后立刻闭合」，那只是当时调用点恰好只有两个选项；
    // 调用点在 2026-12-04（b4e2d75）增加了 customerOrderScheduler / specialOrderRefreshState，该尾条件永久失效。
    /runGardenCycle\(ws,\s*gsToken,\s*syncValue,\s*cycle,\s*\{\s*teamOrderRuntime,\s*accountScheduler,/,
  );
});

test("runAutomationSession always closes the active websocket when the loop exits", () => {
  // 自动循环分支已搬到 regular-auto-loop-line.mjs：先确认 mainInternal 仍委托该 driver，
  // 再在其函数体内精确定位 auto-loop 分支，断言语义与搬家前一致。
  const mainSource = fs.readFileSync(new URL("./inspect-garden-dryrun.mjs", import.meta.url), "utf8");
  const driverSource = fs.readFileSync(new URL("./regular-auto-loop-line.mjs", import.meta.url), "utf8");
  assert.ok(getDryrunSourceFiles().includes("regular-auto-loop-line.mjs"));
  const bundle = readDryrunSourceBundle();
  assert.ok(bundle.includes(driverSource));
  assert.match(mainSource, /if \(await runRegularAutoLoopDriver\(\{[\s\S]*?\}, automationState\)\) return;/);
  const driverStart = driverSource.indexOf("export async function runRegularAutoLoopDriver(");
  const driverEnd = driverSource.indexOf("\n  return false;\n}", driverStart);
  assert.ok(driverStart > 0 && driverEnd > driverStart);
  const driverBody = driverSource.slice(driverStart, driverEnd);
  const loopBranch = driverBody.match(
    /if \(\["auto-loop", "loop", "watch"\]\.includes\(process\.env\.ACTION\)\) \{([\s\S]*)$/,
  )?.[1] || "";

  assert.match(loopBranch, /finally \{\s*ws\.close\(\);\s*\}/);
  assert.equal(loopBranch.match(/ws\.close\(\)/g)?.length, 1);
});
