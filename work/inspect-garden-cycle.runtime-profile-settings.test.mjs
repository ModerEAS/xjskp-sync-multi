import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { cycleTestSettingsPath } from "./fixtures/cycle-test-helpers.mjs";

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：运行时档案设置：珍珠预留、居民订单日目标、周期故事开关、视频奖励、水车开关。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("runtime pearl reserve settings normalize only numeric non-negative safe integers", async () => {
  const { normalizeProfileAutomationSettings } = await import(`./inspect-garden-dryrun.mjs?profile-settings-normalization=${Date.now()}`);
  for (const value of [undefined, "20", 1.5, -1, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(normalizeProfileAutomationSettings({ pearlHireItemReserveCount: value }).pearlHireItemReserveCount, 5);
  }
  assert.equal(
    normalizeProfileAutomationSettings({ pearlHireItemReserveCount: Number.MAX_SAFE_INTEGER }).pearlHireItemReserveCount,
    Number.MAX_SAFE_INTEGER,
  );
});

test("runtime profile settings normalize and clamp the account resident order daily target", async () => {
  const { normalizeProfileAutomationSettings } = await import(
    `./inspect-garden-dryrun.mjs?resident-order-daily-target-normalization=${Date.now()}`
  );
  assert.equal(normalizeProfileAutomationSettings({}).residentOrderDailyTarget, 200);
  for (const value of [0, 1, 200, 999, 1000]) {
    assert.equal(
      normalizeProfileAutomationSettings({ residentOrderDailyTarget: value })
        .residentOrderDailyTarget,
      value,
    );
  }
  for (const value of [
    undefined,
    "200",
    1.5,
    -1,
    1001,
    Number.MAX_SAFE_INTEGER + 1,
    null,
    true,
  ]) {
    assert.equal(
      normalizeProfileAutomationSettings({ residentOrderDailyTarget: value })
        .residentOrderDailyTarget,
      200,
    );
  }
});

test("runtime profile settings normalize the cyclic story auto submit switch", async () => {
  const { normalizeProfileAutomationSettings } = await import(
    `./inspect-garden-dryrun.mjs?cyclic-story-settings-normalize=${Date.now()}`
  );
  assert.equal(
    normalizeProfileAutomationSettings({}).autoSubmitCyclicStoryOrders,
    false,
  );
  assert.equal(
    normalizeProfileAutomationSettings({ autoSubmitCyclicStoryOrders: true })
      .autoSubmitCyclicStoryOrders,
    true,
  );
  assert.equal(
    normalizeProfileAutomationSettings({ autoSubmitCyclicStoryOrders: "true" })
      .autoSubmitCyclicStoryOrders,
    false,
  );
});

test("runtime profile settings normalize the cyclic story highest experience switch", async () => {
  const { normalizeProfileAutomationSettings } = await import(
    `./inspect-garden-dryrun.mjs?cyclic-story-highest-experience-settings-normalize=${Date.now()}`
  );
  assert.equal(
    normalizeProfileAutomationSettings({}).cyclicStoryOnlyHighestExperienceOrder,
    false,
  );
  assert.equal(
    normalizeProfileAutomationSettings({ cyclicStoryOnlyHighestExperienceOrder: true })
      .cyclicStoryOnlyHighestExperienceOrder,
    true,
  );
  assert.equal(
    normalizeProfileAutomationSettings({ cyclicStoryOnlyHighestExperienceOrder: "true" })
      .cyclicStoryOnlyHighestExperienceOrder,
    false,
  );
});

test("runtime cyclic story auto submit setting reads the persisted profile switch", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "cyclic-story-auto-submit-setting-"));
  const settingsPath = cycleTestSettingsPath(outDir);
  const oldEnv = { ...process.env };
  process.env.PROFILE_SETTINGS_PATH = settingsPath;
  try {
    const { getCyclicStoryAutoSubmitSetting } = await import(
      `./inspect-garden-dryrun.mjs?cyclic-story-setting-helper=${Date.now()}`
    );
    fs.writeFileSync(settingsPath, JSON.stringify({ autoSubmitCyclicStoryOrders: false }), "utf8");
    assert.deepEqual(getCyclicStoryAutoSubmitSetting(), {
      enabled: false,
      reason: "auto-submit-disabled-by-profile-setting",
      source: "profile-setting",
    });
    fs.writeFileSync(settingsPath, JSON.stringify({ autoSubmitCyclicStoryOrders: true }), "utf8");
    assert.deepEqual(getCyclicStoryAutoSubmitSetting(), {
      enabled: true,
      reason: null,
      source: "profile-setting",
    });
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runtime cyclic story highest experience setting reads the persisted profile switch", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "cyclic-story-highest-experience-setting-"));
  const settingsPath = cycleTestSettingsPath(outDir);
  const oldEnv = { ...process.env };
  process.env.PROFILE_SETTINGS_PATH = settingsPath;
  try {
    const { getCyclicStoryOnlyHighestExperienceSetting } = await import(
      `./inspect-garden-dryrun.mjs?cyclic-story-highest-experience-setting-helper=${Date.now()}`
    );
    fs.writeFileSync(settingsPath, JSON.stringify({ cyclicStoryOnlyHighestExperienceOrder: false }), "utf8");
    assert.deepEqual(getCyclicStoryOnlyHighestExperienceSetting(), {
      enabled: false,
      reason: "highest-experience-only-disabled-by-profile-setting",
      source: "profile-setting",
    });
    fs.writeFileSync(settingsPath, JSON.stringify({ cyclicStoryOnlyHighestExperienceOrder: true }), "utf8");
    assert.deepEqual(getCyclicStoryOnlyHighestExperienceSetting(), {
      enabled: true,
      reason: null,
      source: "profile-setting",
    });
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runtime team-order protections reload the current profile settings without restart", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "team-order-runtime-settings-"));
  const settingsPath = cycleTestSettingsPath(outDir);
  const oldEnv = { ...process.env };
  process.env.PROFILE_SETTINGS_PATH = settingsPath;
  process.env.PROFILE_ID = "p1";
  process.env.AUTO_HANDLE_TEAM_ORDERS = "1";
  try {
    fs.writeFileSync(settingsPath, JSON.stringify({
      teamOrderTriggerProtectionEnabled: true,
      teamOrderPaidRenewProtectionEnabled: true,
    }), "utf8");
    const {
      createTeamOrderSessionRuntime,
      normalizeProfileAutomationSettings,
    } = await import(`./inspect-garden-dryrun.mjs?team-order-runtime-settings=${Date.now()}`);
    assert.equal(
      normalizeProfileAutomationSettings({})
        .teamOrderTriggerProtectionEnabled,
      true,
    );
    assert.equal(
      normalizeProfileAutomationSettings({
        teamOrderTriggerProtectionEnabled: false,
      }).teamOrderTriggerProtectionEnabled,
      false,
    );
    assert.equal(
      normalizeProfileAutomationSettings({})
        .teamOrderPaidRenewProtectionEnabled,
      true,
    );
    assert.equal(
      normalizeProfileAutomationSettings({
        teamOrderPaidRenewProtectionEnabled: false,
      }).teamOrderPaidRenewProtectionEnabled,
      false,
    );
    const config = {
      durationSeconds: 50,
      maxOrderNum: 160,
      refreshPerSecond: 4,
      orders: new Map(Array.from({ length: 160 }, (_, index) => [
        index + 1,
        { orderNum: index + 1, flowerNum: 15 },
      ])),
    };
    const sync = {
      orderTeamTot: { orderTeam: { status: 0 } },
      $usrTot: { data: { id: "u1", bag: {} } },
    };
    const runtime = createTeamOrderSessionRuntime(sync, {
      profileId: "p1",
      teamOrderConfig: config,
    });

    assert.equal(
      runtime.capability(sync).teamOrderTriggerProtectionEnabled,
      true,
    );
    assert.equal(
      runtime.capability(sync).teamOrderPaidRenewProtectionEnabled,
      true,
    );
    assert.equal(runtime.getPaidRenewProtectionEnabled(), true);
    fs.writeFileSync(settingsPath, JSON.stringify({
      teamOrderTriggerProtectionEnabled: false,
      teamOrderPaidRenewProtectionEnabled: false,
    }), "utf8");
    assert.equal(
      runtime.capability(sync).teamOrderTriggerProtectionEnabled,
      false,
    );
    assert.equal(
      runtime.capability(sync).teamOrderPaidRenewProtectionEnabled,
      false,
    );
    assert.equal(runtime.getPaidRenewProtectionEnabled(), false);
    await runtime.flush();
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("ordinary resident preflight cannot bypass the current effective 49/99 gate", async () => {
  const { getOrdinaryResidentPreflightActions } = await import(
    `./inspect-garden-dryrun.mjs?ordinary-team-protection=${Date.now()}`
  );
  const orderStatus = {
    residentBoard: {
      completedCount: 49,
      teamOrderReady: false,
    },
    satin: { dailyLimitReached: true },
    decorate: { dailyLimitReached: true },
    ordinary: {
      orders: [{
        exists: true,
        boxId: 301,
        canFinish: true,
        isVideo: false,
        stateKnown: true,
        finishCnt: 0,
        cTime: "2026-06-16T00:00:00.000Z",
        cdTime: "2026-06-16T00:00:00.000Z",
        requirements: [[23001, 1]],
      }],
    },
  };
  const mainTaskStatus = {
    taskId: 12,
    canProgressResidentOrderMainTask: true,
    ordinaryResidentOrderGateReason: "resident-order-main-task",
    curValue: 1,
    targetValue: 2,
    remainingValue: 1,
  };

  assert.deepEqual(getOrdinaryResidentPreflightActions(
    orderStatus,
    mainTaskStatus,
    {
      ready: true,
      teamOrderTriggerProtectionEnabled: true,
    },
     { ordinaryAutoSubmitEnabled: true },
  ), []);
  assert.equal(getOrdinaryResidentPreflightActions(
    orderStatus,
    mainTaskStatus,
    {
      ready: true,
      teamOrderTriggerProtectionEnabled: false,
    },
     { ordinaryAutoSubmitEnabled: true },
  ).length, 0);
  assert.equal(getOrdinaryResidentPreflightActions(
    {
      ...orderStatus,
      residentBoard: {
        ...orderStatus.residentBoard,
        teamOrderReady: true,
      },
    },
    mainTaskStatus,
    {
      ready: true,
      teamOrderTriggerProtectionEnabled: false,
    },
     { ordinaryAutoSubmitEnabled: true },
  ).length, 1);
});

test("runtime profile settings normalize waterwheel parent and video bucket switches", async () => {
  const { normalizeProfileAutomationSettings } = await import(
    `./inspect-garden-dryrun.mjs?waterwheel-profile-settings-normalization=${Date.now()}`
  );

  assert.deepEqual(
    {
      autoReceiveWaterwheelBuckets: normalizeProfileAutomationSettings({}).autoReceiveWaterwheelBuckets,
      skipWaterwheelVideoBuckets: normalizeProfileAutomationSettings({}).skipWaterwheelVideoBuckets,
    },
    {
      autoReceiveWaterwheelBuckets: true,
      skipWaterwheelVideoBuckets: false,
    },
  );
  assert.equal(
    normalizeProfileAutomationSettings({ autoReceiveWaterwheelBuckets: false }).autoReceiveWaterwheelBuckets,
    false,
  );
  assert.equal(
    normalizeProfileAutomationSettings({ skipWaterwheelVideoBuckets: true }).skipWaterwheelVideoBuckets,
    true,
  );
  assert.equal(
    normalizeProfileAutomationSettings({ autoReceiveWaterwheelBuckets: "false" }).autoReceiveWaterwheelBuckets,
    true,
  );
  assert.equal(
    normalizeProfileAutomationSettings({ skipWaterwheelVideoBuckets: 1 }).skipWaterwheelVideoBuckets,
    false,
  );
});

test("runtime profile settings normalize the seven video reward switches to on by default", async () => {
  const { normalizeProfileAutomationSettings } = await import(
    `./inspect-garden-dryrun.mjs?video-reward-settings-normalize=${Date.now()}`
  );
  const keys = [
    "claimShopGiftbagYuanbaoVideo",
    "claimShopGiftbagWaterVideo",
    "claimWaterwheelVideoReward",
    "claimPearlVideoReward",
    "claimDoubleGoldVideo",
    "claimWaterSupplementVideo",
    "claimGuildVideoReward",
  ];
  const defaults = normalizeProfileAutomationSettings({});
  for (const key of keys) {
    // 2026-12-08 用户决定：7 项看视频奖励默认开启，控制台逐项关闭。
    assert.equal(defaults[key], true, key);
    assert.equal(normalizeProfileAutomationSettings({ [key]: true })[key], true, key);
    assert.equal(normalizeProfileAutomationSettings({ [key]: false })[key], false, key);
    // 非布尔值按「不是显式 false」处理 => 保持开启，不能把 "false"/0 当成关闭。
    for (const value of ["true", 1, 0, null, {}]) {
      assert.equal(normalizeProfileAutomationSettings({ [key]: value })[key], true, key);
    }
  }
});
