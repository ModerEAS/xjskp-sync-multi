import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";

import { buildProfileStatusSummary } from "./system/status-summary.mjs";

test("buildProfileStatusSummary extracts dashboard-ready garden and order facts", () => {
  const statusDir = "runtime/status/main";
  const logDir = "runtime/logs/main";
  const result = buildProfileStatusSummary({
    profileId: "main",
    statusDir,
    logDir,
    gardenStatus: {
      ok: true,
      path: path.join(statusDir, "garden-status.json"),
      data: {
        updatedAt: "2026-06-29 17:36:41",
        cycle: 116,
        step: "loopStatusRefresh",
        summary: {
          totalLand: 60,
          emptyCount: 0,
          growingCount: 60,
          matureCount: 0,
          waterDropText: "37/65",
          waterDropNextRestoreText: "1分13秒",
          goldCount: 4908430,
          goldText: "4908430",
          pearlText: "868",
          flowerShopCoinText: "1669",
          satinSilkText: "597",
          buildingMaterialText: "277",
          yuanbaoText: "169",
          doubleGoldRemainingText: "9分50秒",
          cycleErrorCount: 0,
          loopError: null,
          accountLevel: {
            level: 40,
            currentExp: 2760828,
            requiredExp: 9919000,
            progressText: "2760828/9919000",
            serverIdx: 726,
            serverText: "区服 726",
          },
        },
        automationQueue: {
          nextMatureText: "3分48秒",
          rows: [
            { area: "土地补种", pending: 0, status: "暂无同熟窗口阻断" },
            { area: "珍珠采集", pending: 1, status: "可收取/可雇佣，雇佣卡 24", gateReason: "level-up-main-task" },
          ],
        },
        landRows: [
          { landId: 1001, flowerName: "忽地笑", statusText: "成长中", remainingText: "3分48秒" },
        ],
        flowerArtInventory: { total: 2 },
        inventorySorted: [{ flowerId: 23001 }],
        cultivatedInventorySorted: [{ flowerId: 23001 }],
        uncultivatedInventorySorted: [{ flowerId: 23002 }],
      },
    },
    orderStatus: {
      ok: true,
      path: path.join(statusDir, "order-status.json"),
      data: {
        residentBoard: { completedCount: 425 },
        ordinary: { readyCount: 6 },
        pendingCustomerOrderActions: [{ action: "make" }],
      },
    },
    logs: [
      { name: "auto-plant-20260629-173641.log", size: 2048 },
    ],
  });

  assert.equal(result.profileId, "main");
  assert.equal(result.ok, true);
  assert.deepEqual(result.land, {
    total: 60,
    empty: 0,
    growing: 60,
    mature: 0,
    nextMatureText: "3分48秒",
  });
  assert.equal(result.resources.waterDropText, "37/65");
  assert.equal(result.resources.goldText, "490,8430");
  assert.equal(result.accountLevel.serverIdx, 726);
  assert.equal(result.accountLevel.serverText, "区服 726");
  assert.equal(result.accountLevel.progressText, "276,0828/991,9000（27.8%）");
  assert.equal(result.resources.doubleGoldRemainingText, "9分50秒");
  assert.equal(result.queue.length, 2);
  assert.equal(result.queue[1].state, "pending");
  assert.equal(result.queue[1].gateReason, "level-up-main-task");
  assert.equal(result.orders.residentBoardCompletedCount, 425);
  assert.equal(result.orders.customerPendingCount, 1);
  assert.deepEqual(result.inventory, {
    total: 1,
    cultivated: 1,
    uncultivated: 1,
    flowerArt: 2,
  });
  assert.equal(result.artifacts.gardenHtmlPath, path.join(statusDir, "garden-status.html"));
  assert.equal(result.logs[0].name, "auto-plant-20260629-173641.log");
});

test("buildProfileStatusSummary reports missing status without throwing", () => {
  const result = buildProfileStatusSummary({
    profileId: "main",
    statusDir: "runtime/status/main",
    logDir: "runtime/logs/main",
    gardenStatus: { ok: false, errorType: "not-found", path: "runtime/status/main/garden-status.json" },
    orderStatus: { ok: false, errorType: "not-found", path: "runtime/status/main/order-status.json" },
    logs: [],
  });

  assert.equal(result.ok, false);
  assert.equal(result.reason, "garden-status-not-found");
  assert.equal(result.land.total, null);
  assert.equal(result.queue.length, 0);
});

test("buildProfileStatusSummary exposes login-state stop risk", () => {
  const result = buildProfileStatusSummary({
    profileId: "main",
    statusDir: "runtime/status/main",
    logDir: "runtime/logs/main",
    gardenStatus: {
      ok: true,
      path: "runtime/status/main/garden-status.json",
      data: {
        updatedAt: "2026-06-30 16:00:00",
        cycle: 7,
        step: "sessionExpiredStop",
        summary: {
          totalLand: 60,
          cycleErrorCount: 0,
          loopError: "检测到账号在其他设备登录或会话已失效，自动化循环已自动停止。",
          automationStopped: {
            stopped: true,
            reason: "session-expired",
            category: "login-state",
            message: "检测到账号在其他设备登录或会话已失效，自动化循环已自动停止。",
            stoppedAt: "2026-06-30 16:00:00",
            exitCode: 42,
          },
        },
        automationQueue: { rows: [] },
      },
    },
    orderStatus: { ok: false, errorType: "not-found" },
    logs: [],
  });

  assert.equal(result.risk.loopError, "检测到账号在其他设备登录或会话已失效，自动化循环已自动停止。");
  assert.equal(result.risk.loginState, "expired");
  assert.equal(result.risk.loginStateText, "已失效");
  assert.equal(result.risk.automationStopped.reason, "session-expired");
  assert.equal(result.risk.automationStopped.exitCode, 42);
});
