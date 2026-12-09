import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { readDryrunSourceBundle } from "./fixtures/dryrun-source-bundle.mjs";
import { cycleTestSettingsPath } from "./fixtures/cycle-test-helpers.mjs";

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：设置读取与解析：视频奖励回退、水车开关原因、组队保护、经验保护百分比、顾客订单奖励、材料商店刷新。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("runtime video reward entries read account settings first and fall back to env", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "video-reward-settings-"));
  const settingsPath = cycleTestSettingsPath(outDir);
  const oldEnv = { ...process.env };
  try {
    process.env.PROFILE_SETTINGS_PATH = settingsPath;
    delete process.env.AUTO_CLAIM_VIDEO_SHARE;
    for (const envKey of [
      "AUTO_CLAIM_GIFTBAG_YUANBAO",
      "AUTO_CLAIM_GIFTBAG_WATER",
      "AUTO_CLAIM_SHARE_WATERWHEEL",
      "AUTO_CLAIM_SHARE_PEARL",
      "AUTO_CLAIM_SHARE_DOUBLE_GOLD",
      "AUTO_CLAIM_SHARE_WATER_SUPPLEMENT",
      "AUTO_CLAIM_SHARE_GUILD",
    ]) delete process.env[envKey];
    const { readVideoRewardAutomationSettings } = await import(
      `./inspect-garden-dryrun.mjs?video-reward-settings-resolver=${Date.now()}`
    );
    // 1) 默认（账号设置缺省 + 无 env）=> 全开（2026-12-08 用户决定），source 走 default。
    fs.writeFileSync(settingsPath, JSON.stringify({}), "utf8");
    let resolved = readVideoRewardAutomationSettings();
    assert.equal(Object.values(resolved.enabled).every((enabled) => enabled === true), true);
    assert.equal(Object.keys(resolved.enabled).length, 7);
    assert.equal(resolved.resolved.claimPearlVideoReward.source, "default");

    // 2) 账号设置关闭单个入口 => 只有它关，其余保持开启。
    fs.writeFileSync(settingsPath, JSON.stringify({ claimPearlVideoReward: false }), "utf8");
    resolved = readVideoRewardAutomationSettings();
    assert.equal(resolved.enabled.claimPearlVideoReward, false);
    assert.equal(resolved.enabled.claimWaterwheelVideoReward, true);
    assert.equal(resolved.resolved.claimPearlVideoReward.source, "profile-setting");

    // 3) 账号设置显式关闭优先于 env 兜底（env 不能把已显式关闭的入口打开）。
    process.env.AUTO_CLAIM_SHARE_WATERWHEEL = "1";
    fs.writeFileSync(settingsPath, JSON.stringify({ claimWaterwheelVideoReward: false }), "utf8");
    resolved = readVideoRewardAutomationSettings();
    assert.equal(resolved.enabled.claimWaterwheelVideoReward, false);
    assert.equal(resolved.resolved.claimWaterwheelVideoReward.source, "profile-setting");

    // 4) 账号设置缺省时才走 env 兜底；env 也没设则落到 default（同样开启，但 source 不同）。
    fs.writeFileSync(settingsPath, JSON.stringify({}), "utf8");
    resolved = readVideoRewardAutomationSettings();
    assert.equal(resolved.enabled.claimWaterwheelVideoReward, true);
    assert.equal(resolved.resolved.claimWaterwheelVideoReward.source, "env");

    delete process.env.AUTO_CLAIM_SHARE_WATERWHEEL;
    resolved = readVideoRewardAutomationSettings();
    assert.equal(resolved.enabled.claimWaterwheelVideoReward, true);
    assert.equal(resolved.resolved.claimWaterwheelVideoReward.source, "default");
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("video reward share entries build the client-accurate ext (13 tries 0 and 1, 14 pins id 1)", async () => {
  const {
    VIDEO_REWARD_SETTING_ENTRIES,
    buildShareExtVariants,
    resolveVideoRewardSettings,
  } = await import(`./video-reward.mjs?video-reward-ext-shape=${Date.now()}`);
  // 只有 13/14 需要 ext.id：13 两个 receiveIdx 档位都要试，14 写死 1。
  const shape = {};
  for (const [settingKey, entry] of Object.entries(VIDEO_REWARD_SETTING_ENTRIES)) {
    if (entry.kind !== "share") continue;
    shape[settingKey] = buildShareExtVariants(entry.shareId).map(({ ext }) => ext);
  }
  assert.deepEqual(shape, {
    claimWaterwheelVideoReward: [{ opType: 1 }],
    claimPearlVideoReward: [{ opType: 1 }],
    claimDoubleGoldVideo: [{ opType: 1 }],
    claimWaterSupplementVideo: [{ opType: 1, id: 0 }, { opType: 1, id: 1 }],
    claimGuildVideoReward: [{ opType: 1, id: 1 }],
  });
  // 默认全开（2026-12-08 用户决定）=> worker 每轮都会为每个入口产生目标，控制台可逐项关闭。
  const defaults = resolveVideoRewardSettings({ settings: {}, env: {} });
  for (const [settingKey, entry] of Object.entries(VIDEO_REWARD_SETTING_ENTRIES)) {
    assert.equal(defaults[settingKey].enabled, true, settingKey);
    assert.equal(defaults[settingKey].source, "default", settingKey);
    assert.equal(entry.shareId > 0, true, settingKey);
  }
});

test("waterwheel automation setting resolver distinguishes runtime and profile disable reasons", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "waterwheel-setting-resolver-"));
  const settingsPath = cycleTestSettingsPath(outDir, "settings.json");
  const oldEnv = { ...process.env };

  try {
    process.env.PROFILE_SETTINGS_PATH = settingsPath;
    process.env.AUTO_HANDLE_WATERWHEEL = "0";
    fs.writeFileSync(settingsPath, JSON.stringify({
      autoReceiveWaterwheelBuckets: true,
      skipWaterwheelVideoBuckets: true,
    }), "utf8");
    const { getWaterwheelAutomationSetting } = await import(
      `./inspect-garden-dryrun.mjs?waterwheel-setting-resolver=${Date.now()}`
    );

    assert.deepEqual(getWaterwheelAutomationSetting(), {
      configuredAutoReceiveEnabled: true,
      effectiveAutoReceiveEnabled: false,
      configuredSkipVideoBucketsEnabled: true,
      effectiveSkipVideoBucketsEnabled: false,
      source: "profile-setting",
      reason: "runtime-disabled",
      reasonText: "AUTO_HANDLE_WATERWHEEL 已关闭水车自动处理",
    });

    process.env.AUTO_HANDLE_WATERWHEEL = "1";
    fs.writeFileSync(settingsPath, JSON.stringify({
      autoReceiveWaterwheelBuckets: false,
      skipWaterwheelVideoBuckets: true,
    }), "utf8");
    assert.deepEqual(getWaterwheelAutomationSetting(), {
      configuredAutoReceiveEnabled: false,
      effectiveAutoReceiveEnabled: false,
      configuredSkipVideoBucketsEnabled: true,
      effectiveSkipVideoBucketsEnabled: false,
      source: "profile-setting",
      reason: "profile-setting-disabled",
      reasonText: "账号已关闭领取水车水桶",
    });
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("team-order checkpoint passes the live paid-renew protection reader into the runner", () => {
  // 组队订单检查点正在按功能域拆出模块，所以读「dryrun + import 闭包」的拼接源，
  // 断言原文一个字不放宽：这两个 reader 必须原样注入运行器。
  const source = readDryrunSourceBundle();
  assert.match(
    source,
    /getPaidRenewProtectionEnabled:\s*\(\)\s*=>\s*\(\s*runtime\.getPaidRenewProtectionEnabled\?\.\(\)\s*\?\?\s*true\s*\)/,
  );
  assert.match(
    source,
    /getPaidRenewExperienceGuard:\s*\(latestSync\)\s*=>\s*\(\s*summarizeExperienceGuard\(latestSync\)\s*\)/,
  );
});

test("runtime experience guard settings preserve the account percentage contract", async () => {
  const { normalizeProfileAutomationSettings } = await import(
    `./inspect-garden-dryrun.mjs?experience-profile-settings-normalization=${Date.now()}`
  );

  assert.equal(
    normalizeProfileAutomationSettings({}).experienceGuardThresholdPercent,
    0.5,
  );
  assert.equal(
    normalizeProfileAutomationSettings({ experienceGuardThresholdPercent: 0.01 })
      .experienceGuardThresholdPercent,
    0.01,
  );
  assert.equal(
    normalizeProfileAutomationSettings({ experienceGuardThresholdPercent: 0 })
      .experienceGuardThresholdPercent,
    0,
  );
  for (const value of ["0.50", 0.001, 1.234, Number.POSITIVE_INFINITY]) {
    assert.equal(
      normalizeProfileAutomationSettings({ experienceGuardThresholdPercent: value })
        .experienceGuardThresholdPercent,
      0.5,
      String(value),
    );
  }
});

test("runtime customer order reward release setting preserves legacy defaults and fails closed on invalid data", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "customer-order-release-setting-"));
  const settingsPath = cycleTestSettingsPath(outDir, "settings.json");
  const oldEnv = { ...process.env };
  process.env.PROFILE_SETTINGS_PATH = settingsPath;
  try {
    const { getCustomerOrderFlowerCurrencyRewardReleaseSetting } = await import(
      `./inspect-garden-dryrun.mjs?customer-order-release-setting=${Date.now()}`
    );
    delete process.env.PROFILE_SETTINGS_PATH;
    // 默认 7 = 放行收益 1/2/3（旧默认 4 只放行收益 3，会白丢 2/3 的顾客订单）。
    assert.deepEqual(getCustomerOrderFlowerCurrencyRewardReleaseSetting(), {
      mask: 7,
      rewards: [1, 2, 3],
      source: "profile-default",
      reason: null,
    });
    process.env.PROFILE_SETTINGS_PATH = settingsPath;
    fs.writeFileSync(settingsPath, JSON.stringify({}), "utf8");
    assert.deepEqual(getCustomerOrderFlowerCurrencyRewardReleaseSetting(), {
      mask: 7,
      rewards: [1, 2, 3],
      source: "profile-setting",
      reason: null,
    });
    fs.writeFileSync(settingsPath, JSON.stringify({
      customerOrderFlowerCurrencyRewardReleaseMask: 5,
    }), "utf8");
    assert.deepEqual(getCustomerOrderFlowerCurrencyRewardReleaseSetting(), {
      mask: 5,
      rewards: [1, 3],
      source: "profile-setting",
      reason: null,
    });
    fs.writeFileSync(settingsPath, JSON.stringify({
      customerOrderFlowerCurrencyRewardReleaseMask: 8,
    }), "utf8");
    assert.deepEqual(getCustomerOrderFlowerCurrencyRewardReleaseSetting(), {
      mask: 0,
      rewards: [],
      source: "profile-setting",
      reason: "invalid-profile-setting-fail-closed",
    });
    fs.writeFileSync(settingsPath, "{invalid json", "utf8");
    assert.deepEqual(getCustomerOrderFlowerCurrencyRewardReleaseSetting(), {
      mask: 0,
      rewards: [],
      source: "profile-setting",
      reason: "profile-setting-read-failed-fail-closed",
    });
    fs.rmSync(settingsPath);
    assert.deepEqual(getCustomerOrderFlowerCurrencyRewardReleaseSetting(), {
      mask: 0,
      rewards: [],
      source: "profile-setting",
      reason: "profile-setting-read-failed-fail-closed",
    });
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runtime material shop refresh settings load per profile and keep the hard cost ceiling", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "material-shop-runtime-settings-"));
  const settingsPath = cycleTestSettingsPath(outDir);
  const oldEnv = { ...process.env };
  process.env.PROFILE_SETTINGS_PATH = settingsPath;
  delete process.env.AUTO_REFRESH_MATERIAL_SHOP_BEFORE_MIDNIGHT;
  try {
    fs.writeFileSync(settingsPath, JSON.stringify({
      materialShopMidnightRefreshEnabled: true,
      materialShopRefreshWindowStart: "23:40",
      materialShopRefreshMaxCostYuanbao: 8,
    }));
    const { getMaterialShopMidnightRefreshOptions } = await import(
      `./inspect-garden-dryrun.mjs?material-shop-runtime-settings=${Date.now()}`
    );

    assert.deepEqual(getMaterialShopMidnightRefreshOptions({}), {
      enabled: true,
      windowStart: "23:40",
      windowEnd: "24:00",
      maxCostYuanbao: 8,
    });
    assert.equal(getMaterialShopMidnightRefreshOptions({
      MATERIAL_SHOP_REFRESH_MAX_COST_YUANBAO: "100",
    }).maxCostYuanbao, 16);
    assert.equal(getMaterialShopMidnightRefreshOptions({
      AUTO_REFRESH_MATERIAL_SHOP_BEFORE_MIDNIGHT: "0",
    }).enabled, false);
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
