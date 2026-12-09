import test from "node:test";
import assert from "node:assert/strict";
import * as fsPromises from "node:fs/promises";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  DEFAULT_PROFILE_SETTINGS,
  PROFILE_SETTING_INPUT_KEYS,
  VIDEO_REWARD_DEFAULT_ON_KEYS,
  VIDEO_REWARD_SETTING_KEYS,
  RESIDENT_ORDER_DAILY_TARGET_MAX,
  createProfileStore,
  mergeProfileSettings,
  migrateVideoRewardDefaults,
  normalizeProfileSettings,
  normalizeResidentOrderDailyTarget,
} from "./system/profile-store.mjs";

test("cyclic-note parent defaults off while retaining the legacy highest-reward child", () => {
  const normalized = normalizeProfileSettings({
    autoCompleteCyclicNoteHighestRewardTask: true,
  });
  assert.equal(normalized.autoHandleCyclicNote, false);
  assert.equal(normalized.autoCompleteCyclicNoteHighestRewardTask, true);
  assert.equal(
    mergeProfileSettings(normalized, { autoHandleCyclicNote: true }).autoHandleCyclicNote,
    true,
  );
  assert.throws(
    () => mergeProfileSettings({}, { autoHandleCyclicNote: "true" }),
    (error) => error?.code === "INVALID_PROFILE_SETTINGS",
  );
});

test("customer order reward release mask defaults to all three values and accepts only a 0..7 safe integer", () => {
  // 默认 7 = 放行收益 1/2/3：c_flowerArt 748 行 1002 基数恒为 1，收益 = 1 × order.num，
  // 拒掉收益 1/2 的单不提高单位收益率，只浪费顾客订单生成额度（$createCd=180~300s）。
  assert.equal(DEFAULT_PROFILE_SETTINGS.customerOrderFlowerCurrencyRewardReleaseMask, 7);
  assert.equal(
    normalizeProfileSettings({}).customerOrderFlowerCurrencyRewardReleaseMask,
    7,
  );
  // 老账号已显式保存的旧默认值 4 必须原样保留：只改「新账号/缺省」，不回写用户已有设置。
  assert.equal(
    normalizeProfileSettings({ customerOrderFlowerCurrencyRewardReleaseMask: 4 })
      .customerOrderFlowerCurrencyRewardReleaseMask,
    4,
  );
  for (const value of [0, 1, 4, 5, 7]) {
    assert.equal(
      mergeProfileSettings({}, {
        customerOrderFlowerCurrencyRewardReleaseMask: value,
      }).customerOrderFlowerCurrencyRewardReleaseMask,
      value,
    );
  }
  for (const value of [-1, 8, 1.5, "4", true, null]) {
    assert.throws(
      () => mergeProfileSettings({}, {
        customerOrderFlowerCurrencyRewardReleaseMask: value,
      }),
      (error) => error?.code === "INVALID_PROFILE_SETTINGS",
    );
  }
});

test("profile settings normalize waterwheel bucket switches with compatible defaults", () => {
  assert.deepEqual(
    {
      autoReceiveWaterwheelBuckets:
        normalizeProfileSettings({}).autoReceiveWaterwheelBuckets,
      skipWaterwheelVideoBuckets:
        normalizeProfileSettings({}).skipWaterwheelVideoBuckets,
    },
    {
      autoReceiveWaterwheelBuckets: true,
      skipWaterwheelVideoBuckets: false,
    },
  );
  assert.equal(
    normalizeProfileSettings({ autoReceiveWaterwheelBuckets: false })
      .autoReceiveWaterwheelBuckets,
    false,
  );
  assert.equal(
    normalizeProfileSettings({ skipWaterwheelVideoBuckets: true })
      .skipWaterwheelVideoBuckets,
    true,
  );
  assert.equal(
    normalizeProfileSettings({ autoReceiveWaterwheelBuckets: "false" })
      .autoReceiveWaterwheelBuckets,
    true,
  );
  assert.equal(
    normalizeProfileSettings({ skipWaterwheelVideoBuckets: "true" })
      .skipWaterwheelVideoBuckets,
    false,
  );
});

test("profile settings accept only boolean waterwheel bucket switches", () => {
  for (const key of [
    "autoReceiveWaterwheelBuckets",
    "skipWaterwheelVideoBuckets",
  ]) {
    assert.equal(PROFILE_SETTING_INPUT_KEYS.includes(key), true);
    for (const value of [true, false]) {
      assert.equal(mergeProfileSettings({}, { [key]: value })[key], value);
    }
    for (const value of ["true", "false", 1, 0, null]) {
      assert.throws(
        () => mergeProfileSettings({}, { [key]: value }),
        (error) => (
          error?.code === "INVALID_PROFILE_SETTINGS"
          && error?.statusCode === 400
        ),
      );
    }
  }
});

test("profile store persists waterwheel bucket switches per account", async () => {
  const fixture = await createProfileStoreFixture();
  try {
    await fixture.store.importProfile(makeCredentialProfile("main"));
    await fixture.store.importProfile(makeCredentialProfile("alt"));

    await fixture.store.updateProfileSettings("main", {
      autoReceiveWaterwheelBuckets: false,
      skipWaterwheelVideoBuckets: true,
    });

    assert.deepEqual(
      {
        autoReceiveWaterwheelBuckets:
          (await fixture.store.getProfileSettings("main"))
            .autoReceiveWaterwheelBuckets,
        skipWaterwheelVideoBuckets:
          (await fixture.store.getProfileSettings("main"))
            .skipWaterwheelVideoBuckets,
      },
      {
        autoReceiveWaterwheelBuckets: false,
        skipWaterwheelVideoBuckets: true,
      },
    );
    assert.deepEqual(
      {
        autoReceiveWaterwheelBuckets:
          (await fixture.store.getProfileSettings("alt"))
            .autoReceiveWaterwheelBuckets,
        skipWaterwheelVideoBuckets:
          (await fixture.store.getProfileSettings("alt"))
            .skipWaterwheelVideoBuckets,
      },
      {
        autoReceiveWaterwheelBuckets: true,
        skipWaterwheelVideoBuckets: false,
      },
    );
  } finally {
    await fixture.close();
  }
});

test("video reward settings default to all-on and reject non-boolean input", () => {
  const normalized = normalizeProfileSettings({});
  for (const key of VIDEO_REWARD_SETTING_KEYS) {
    // 2026-12-08 用户决定：这 7 项默认开启，控制台逐项关闭。
    assert.equal(normalized[key], true, key);
    assert.equal(DEFAULT_PROFILE_SETTINGS[key], true, key);
    assert.equal(PROFILE_SETTING_INPUT_KEYS.includes(key), true, key);
    // 合法值：true/false 原样保留
    assert.equal(normalizeProfileSettings({ [key]: true })[key], true, key);
    assert.equal(normalizeProfileSettings({ [key]: false })[key], false, key);
    assert.equal(mergeProfileSettings({}, { [key]: true })[key], true, key);
    assert.equal(mergeProfileSettings({}, { [key]: false })[key], false, key);
    // 非法值：normalize 回退默认值（开启）；merge 抛 400（fail-closed）
    for (const value of ["true", 1, 0, null, undefined, {}, [], NaN]) {
      assert.equal(normalizeProfileSettings({ [key]: value })[key], true, key);
      if (value === undefined) continue;
      assert.throws(
        () => mergeProfileSettings({}, { [key]: value }),
        (error) => (
          error?.code === "INVALID_PROFILE_SETTINGS"
          && error?.statusCode === 400
        ),
        key,
      );
    }
  }
});

test("video reward default-on migration flips legacy stored false once and then respects the user", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-migration-"));
  try {
    const store = createProfileStore({
      accountsDir: dir,
      protect: (value) => `p:${value}`,
      unprotect: (value) => String(value).replace(/^p:/, ""),
    });
    await store.importProfile({
      id: "legacy",
      credentials: {
        CTOKEN: "c",
        PC_USER_ID: "2088",
        PC_TOKEN: "pc",
        BABI_TOKEN: "babi",
        OPEN_ID: "open",
      },
    });
    // 模拟"旧版本落盘的显式 false"（直接改文件，绕过 updateProfileSettings 的迁移）。
    const profilePath = path.join(dir, "legacy.json");
    const legacyRecord = JSON.parse(await readFile(profilePath, "utf8"));
    // 老账号：8 个"看广告/分享类"开关都被存成了显式 false。
    for (const key of [...VIDEO_REWARD_SETTING_KEYS, "claimLevelUpShareReward", "claimFlowerArtFirstShareReward"]) {
      legacyRecord.settings[key] = false;
    }
    await writeFile(profilePath, `${JSON.stringify(legacyRecord, null, 2)}\n`, "utf8");

    // 1) 无迁移标记 => 读取时就按 true 投影，但**纯读不落盘**（既有"只读设置不写文件"约束）。
    const beforeRead = await readFile(profilePath, "utf8");
    const migrated = await store.getProfileSettings("legacy");
    for (const key of VIDEO_REWARD_DEFAULT_ON_KEYS) assert.equal(migrated[key], true, key);
    assert.equal(VIDEO_REWARD_DEFAULT_ON_KEYS.includes("claimLevelUpShareReward"), true);
    assert.equal(await readFile(profilePath, "utf8"), beforeRead);

    // 2) 第一次真实写入顺带把 true 值与迁移标记一起落盘。
    await store.updateProfileSettings("legacy", { claimPearlVideoReward: false });
    const afterMigration = JSON.parse(await readFile(profilePath, "utf8"));
    assert.equal(afterMigration.settingsMigrations.videoRewardsDefaultOn, true);
    for (const key of VIDEO_REWARD_DEFAULT_ON_KEYS) {
      if (key === "claimPearlVideoReward") continue;
      assert.equal(afterMigration.settings[key], true, key);
    }
    assert.equal(afterMigration.settings.claimPearlVideoReward, false);

    // 3) 有标记后用户显式关闭 => 保持 false，重复读取不会再次翻回 true。
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const settings = await store.getProfileSettings("legacy");
      assert.equal(settings.claimPearlVideoReward, false);
      assert.equal(settings.claimGuildVideoReward, true);
    }
    // 4) 迁移幂等：再跑一次纯函数不产生变更。
    const record = JSON.parse(await readFile(profilePath, "utf8"));
    assert.deepEqual(migrateVideoRewardDefaults(record), {
      changed: false,
      settings: record.settings,
      settingsMigrations: record.settingsMigrations,
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("profile settings normalize waterwheel and video reward switches independently", () => {
  const settings = normalizeProfileSettings({
    autoReceiveWaterwheelBuckets: false,
    claimWaterwheelVideoReward: true,
    claimPearlVideoReward: true,
  });
  assert.equal(settings.autoReceiveWaterwheelBuckets, false);
  assert.equal(settings.claimWaterwheelVideoReward, true);
  assert.equal(settings.claimPearlVideoReward, true);
  // 未显式关闭的其余入口保持默认开启
  assert.equal(settings.claimGuildVideoReward, true);
  assert.equal(settings.claimDoubleGoldVideo, true);
});

test("profile settings default pearl hire item reserve to one hundred", () => {
  assert.equal(normalizeProfileSettings({}).pearlHireItemReserveCount, 100);
});

test("profile settings validate a configurable experience guard threshold percentage", () => {
  assert.equal(normalizeProfileSettings({}).experienceGuardThresholdPercent, 0.5);
  assert.equal(
    PROFILE_SETTING_INPUT_KEYS.includes("experienceGuardThresholdPercent"),
    true,
  );
  for (const value of [0, 0.01, 0.37, 0.5, 1.25, 100.01]) {
    assert.equal(
      mergeProfileSettings({}, { experienceGuardThresholdPercent: value })
        .experienceGuardThresholdPercent,
      value,
    );
  }
  for (const value of [0.001, 0.009, 0.011, -1, NaN, Infinity, "0.5", null]) {
    assert.throws(
      () => mergeProfileSettings({}, { experienceGuardThresholdPercent: value }),
      (error) => (
        error?.code === "INVALID_PROFILE_SETTINGS"
        && error?.statusCode === 400
      ),
    );
    assert.equal(
      normalizeProfileSettings({ experienceGuardThresholdPercent: value })
        .experienceGuardThresholdPercent,
      0.5,
    );
  }
});

test("profile settings default the experience guard mode to protect and accept only protect/follow", () => {
  // 用户硬指令：新功能默认不改变现状 => 默认必须是 protect（0.5% 阈值 + 熔断 + 人工重新布防）。
  assert.equal(DEFAULT_PROFILE_SETTINGS.experienceGuardMode, "protect");
  assert.equal(normalizeProfileSettings({}).experienceGuardMode, "protect");
  assert.equal(
    PROFILE_SETTING_INPUT_KEYS.includes("experienceGuardMode"),
    true,
  );
  for (const value of ["protect", "follow"]) {
    assert.equal(
      mergeProfileSettings({}, { experienceGuardMode: value }).experienceGuardMode,
      value,
    );
  }
  // 非法枚举显式报 400（不静默回落，避免用户以为切到了 follow 实际还是 protect）。
  for (const value of ["FOLLOW", "Follow", "auto", "", true, 0, null, {}, []]) {
    assert.throws(
      () => mergeProfileSettings({}, { experienceGuardMode: value }),
      (error) => (
        error?.code === "INVALID_PROFILE_SETTINGS"
        && error?.statusCode === 400
      ),
    );
    // 读取旧文件里的非法值一律回落到 protect（fail-safe）。
    assert.equal(
      normalizeProfileSettings({ experienceGuardMode: value }).experienceGuardMode,
      "protect",
    );
  }
});

test("profile settings validate a configurable team-order guard multiplier", () => {
  assert.equal(normalizeProfileSettings({}).teamOrderGuardMultiplier, 2);
  assert.equal(
    PROFILE_SETTING_INPUT_KEYS.includes("teamOrderGuardMultiplier"),
    true,
  );
  for (const value of [0, 0.5, 1.5, 2, 2.25, 10]) {
    assert.equal(
      mergeProfileSettings({}, { teamOrderGuardMultiplier: value })
        .teamOrderGuardMultiplier,
      value,
    );
  }
  for (const value of [-1, 10.01, 1.234, "2", null, NaN, Infinity]) {
    assert.throws(
      () => mergeProfileSettings({}, { teamOrderGuardMultiplier: value }),
      (error) => (
        error?.code === "INVALID_PROFILE_SETTINGS"
        && error?.statusCode === 400
      ),
    );
    assert.equal(
      normalizeProfileSettings({ teamOrderGuardMultiplier: value })
        .teamOrderGuardMultiplier,
      2,
    );
  }
});

test("profile store persists experience guard threshold percentage per account", async () => {
  const fixture = await createProfileStoreFixture();
  try {
    await fixture.store.importProfile(makeCredentialProfile("main"));
    await fixture.store.importProfile(makeCredentialProfile("alt"));

    await fixture.store.updateProfileSettings("main", {
      experienceGuardThresholdPercent: 0.37,
    });

    assert.equal(
      (await fixture.store.getProfileSettings("main"))
        .experienceGuardThresholdPercent,
      0.37,
    );
    assert.equal(
      (await fixture.store.getProfileSettings("alt"))
        .experienceGuardThresholdPercent,
      0.5,
    );
  } finally {
    await fixture.close();
  }
});

test("profile store persists team-order guard multiplier per account", async () => {
  const fixture = await createProfileStoreFixture();
  try {
    await fixture.store.importProfile(makeCredentialProfile("main"));
    await fixture.store.importProfile(makeCredentialProfile("alt"));

    await fixture.store.updateProfileSettings("main", {
      teamOrderGuardMultiplier: 3,
    });

    assert.equal(
      (await fixture.store.getProfileSettings("main")).teamOrderGuardMultiplier,
      3,
    );
    assert.equal(
      (await fixture.store.getProfileSettings("alt")).teamOrderGuardMultiplier,
      2,
    );
  } finally {
    await fixture.close();
  }
});

test("profile settings keep material shop midnight refresh disabled with a validated start time", () => {
  const defaults = normalizeProfileSettings({});
  assert.equal(defaults.materialShopMidnightRefreshEnabled, false);
  assert.equal(defaults.materialShopRefreshWindowStart, "23:50");
  assert.equal(defaults.materialShopRefreshMaxCostYuanbao, 4);
  assert.equal(PROFILE_SETTING_INPUT_KEYS.includes("materialShopMidnightRefreshEnabled"), true);
  assert.equal(PROFILE_SETTING_INPUT_KEYS.includes("materialShopRefreshWindowStart"), true);
  assert.equal(PROFILE_SETTING_INPUT_KEYS.includes("materialShopRefreshMaxCostYuanbao"), true);

  const enabled = mergeProfileSettings({}, {
    materialShopMidnightRefreshEnabled: true,
    materialShopRefreshWindowStart: "23:40",
    materialShopRefreshMaxCostYuanbao: 16,
  });
  assert.equal(enabled.materialShopMidnightRefreshEnabled, true);
  assert.equal(enabled.materialShopRefreshWindowStart, "23:40");
  assert.equal(enabled.materialShopRefreshMaxCostYuanbao, 16);

  for (const value of [0, 1, 2, 4, 8, 12, 16]) {
    assert.equal(
      mergeProfileSettings({}, { materialShopRefreshMaxCostYuanbao: value })
        .materialShopRefreshMaxCostYuanbao,
      value,
    );
  }
  for (const value of [-1, 3, 15, 17, "8", null]) {
    assert.throws(
      () => mergeProfileSettings({}, { materialShopRefreshMaxCostYuanbao: value }),
      (err) => err.code === "INVALID_PROFILE_SETTINGS" && err.statusCode === 400,
    );
  }

  for (const value of ["24:00", "23:60", "7:30", "invalid", 2350]) {
    assert.throws(
      () => mergeProfileSettings({}, { materialShopRefreshWindowStart: value }),
      (err) => err.code === "INVALID_PROFILE_SETTINGS" && err.statusCode === 400,
    );
  }
  assert.throws(
    () => mergeProfileSettings({}, { materialShopMidnightRefreshEnabled: "true" }),
    (err) => err.code === "INVALID_PROFILE_SETTINGS" && err.statusCode === 400,
  );
});

test("profile settings default team-order trigger protection to enabled", () => {
  assert.equal(
    normalizeProfileSettings({}).teamOrderTriggerProtectionEnabled,
    true,
  );
});

test("profile settings persist only boolean team-order trigger protection values", () => {
  assert.equal(
    mergeProfileSettings({}, {
      teamOrderTriggerProtectionEnabled: false,
    }).teamOrderTriggerProtectionEnabled,
    false,
  );
  assert.throws(
    () => mergeProfileSettings({}, {
      teamOrderTriggerProtectionEnabled: "false",
    }),
    (err) => (
      err.code === "INVALID_PROFILE_SETTINGS"
      && err.statusCode === 400
    ),
  );
});

test("profile settings default team-order paid-renew protection to enabled", () => {
  assert.equal(
    normalizeProfileSettings({}).teamOrderPaidRenewProtectionEnabled,
    true,
  );
  assert.equal(
    PROFILE_SETTING_INPUT_KEYS.includes("teamOrderPaidRenewProtectionEnabled"),
    true,
  );
});

test("profile settings persist only boolean team-order paid-renew protection values", () => {
  assert.equal(
    mergeProfileSettings({}, {
      teamOrderPaidRenewProtectionEnabled: false,
    }).teamOrderPaidRenewProtectionEnabled,
    false,
  );
  assert.throws(
    () => mergeProfileSettings({}, {
      teamOrderPaidRenewProtectionEnabled: "false",
    }),
    (err) => (
      err.code === "INVALID_PROFILE_SETTINGS"
      && err.statusCode === 400
    ),
  );
});

test("profile store persists team-order paid-renew protection per account", async () => {
  const fixture = await createProfileStoreFixture();
  try {
    await fixture.store.importProfile(makeCredentialProfile("main"));
    await fixture.store.importProfile(makeCredentialProfile("alt"));

    await fixture.store.updateProfileSettings("main", {
      teamOrderPaidRenewProtectionEnabled: false,
    });

    assert.equal(
      (await fixture.store.getProfileSettings("main"))
        .teamOrderPaidRenewProtectionEnabled,
      false,
    );
    assert.equal(
      (await fixture.store.getProfileSettings("alt"))
        .teamOrderPaidRenewProtectionEnabled,
      true,
    );
  } finally {
    await fixture.close();
  }
});

test("profile settings persist only boolean ordinary resident switches", () => {
  for (const key of [
    "autoSubmitOrdinaryResidentOrdersForLevelUp",
    "autoSubmitOrdinaryResidentOrders",
  ]) {
    assert.equal(
      mergeProfileSettings({}, { [key]: true })
        .autoSubmitOrdinaryResidentOrdersForLevelUp,
      true,
    );
    assert.throws(
      () => mergeProfileSettings({}, { [key]: "true" }),
      (err) => (
        err.code === "INVALID_PROFILE_SETTINGS"
        && err.statusCode === 400
      ),
    );
  }
});

test("profile settings persist boolean cyclic story auto submit switch", () => {
  assert.equal(
    mergeProfileSettings({}, { autoSubmitCyclicStoryOrders: true })
      .autoSubmitCyclicStoryOrders,
    true,
  );
  assert.equal(
    normalizeProfileSettings({}).autoSubmitCyclicStoryOrders,
    false,
  );
  assert.equal(
    PROFILE_SETTING_INPUT_KEYS.includes("autoSubmitCyclicStoryOrders"),
    true,
  );
  assert.throws(
    () => mergeProfileSettings({}, { autoSubmitCyclicStoryOrders: "true" }),
    (err) => (
      err.code === "INVALID_PROFILE_SETTINGS"
      && err.statusCode === 400
    ),
  );
});

test("ordinary resident switch keeps canonical precedence while exposing one total-switch value", () => {
  assert.equal(
    normalizeProfileSettings({ autoSubmitOrdinaryResidentOrders: true })
      .autoSubmitOrdinaryResidentOrdersForLevelUp,
    true,
  );
  assert.equal(
    normalizeProfileSettings({
      autoSubmitOrdinaryResidentOrdersForLevelUp: false,
      autoSubmitOrdinaryResidentOrders: true,
    }).autoSubmitOrdinaryResidentOrdersForLevelUp,
    false,
  );
  assert.equal(
    mergeProfileSettings({}, { autoSubmitOrdinaryResidentOrders: true })
      .autoSubmitOrdinaryResidentOrders,
    true,
  );
});

test("profile settings persist boolean cyclic story highest experience switch", () => {
  const key = "cyclicStoryOnlyHighestExperienceOrder";
  assert.equal(
    mergeProfileSettings({}, { [key]: true })[key],
    true,
  );
  assert.equal(normalizeProfileSettings({})[key], false);
  assert.equal(PROFILE_SETTING_INPUT_KEYS.includes(key), true);
  assert.throws(
    () => mergeProfileSettings({}, { [key]: "true" }),
    (err) => (
      err.code === "INVALID_PROFILE_SETTINGS"
      && err.statusCode === 400
    ),
  );
});

test("profile settings accept non-negative safe pearl hire item reserves", () => {
  for (const value of [0, 6, 20, 100, Number.MAX_SAFE_INTEGER]) {
    assert.equal(mergeProfileSettings({}, { pearlHireItemReserveCount: value }).pearlHireItemReserveCount, value);
  }
});

test("profile settings normalize only numeric non-negative safe pearl hire item reserves", () => {
  for (const value of [undefined, "20", 1.5, -1, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(normalizeProfileSettings({ pearlHireItemReserveCount: value }).pearlHireItemReserveCount, 100);
  }
});

test("profile settings reject invalid pearl hire item reserves", () => {
  for (const value of [-1, 1.5, Number.MAX_SAFE_INTEGER + 1, "invalid"]) {
    assert.throws(
      () => mergeProfileSettings({}, { pearlHireItemReserveCount: value }),
      (err) => err.code === "INVALID_PROFILE_SETTINGS" && err.statusCode === 400,
    );
  }
});

test("legacy profile files normalize missing and invalid pearl reserves to one hundred", async () => {
  const fixture = await createProfileStoreFixture();
  try {
    await fixture.store.importProfile(makeCredentialProfile("legacy"));
    const filePath = path.join(fixture.dir, "legacy.json");
    for (const value of [undefined, "20", 1.5, -1, Number.MAX_SAFE_INTEGER + 1]) {
      const record = JSON.parse(await fsPromises.readFile(filePath, "utf8"));
      if (value === undefined) delete record.settings.pearlHireItemReserveCount;
      else record.settings.pearlHireItemReserveCount = value;
      await fsPromises.writeFile(filePath, `${JSON.stringify(record, null, 2)}\n`, "utf8");
      assert.equal((await fixture.store.getProfileSettings("legacy")).pearlHireItemReserveCount, 100);
    }
  } finally {
    await fixture.close();
  }
});

test("resident order daily target defaults to two hundred and accepts only a 0..1000 safe integer", () => {
  assert.equal(DEFAULT_PROFILE_SETTINGS.residentOrderDailyTarget, 200);
  assert.equal(normalizeProfileSettings({}).residentOrderDailyTarget, 200);
  assert.equal(PROFILE_SETTING_INPUT_KEYS.includes("residentOrderDailyTarget"), true);
  assert.equal(RESIDENT_ORDER_DAILY_TARGET_MAX, 1000);
  for (const value of [0, 1, 200, 999, 1000]) {
    assert.equal(
      mergeProfileSettings({}, { residentOrderDailyTarget: value })
        .residentOrderDailyTarget,
      value,
    );
  }
  for (const value of [-1, 1.5, 1001, Number.MAX_SAFE_INTEGER, "200", null, true, [200]]) {
    assert.throws(
      () => mergeProfileSettings({}, { residentOrderDailyTarget: value }),
      (error) => (
        error?.code === "INVALID_PROFILE_SETTINGS"
        && error?.statusCode === 400
      ),
    );
  }
});

test("profile settings normalize invalid resident order daily targets back to the default", () => {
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
      normalizeProfileSettings({ residentOrderDailyTarget: value })
        .residentOrderDailyTarget,
      200,
    );
  }
  assert.equal(normalizeResidentOrderDailyTarget(0), 0);
  assert.equal(normalizeResidentOrderDailyTarget(-1, null), null);
  assert.equal(
    mergeProfileSettings({}, { residentOrderDailyTarget: 0 }).residentOrderDailyTarget,
    0,
  );
});

test("profile store persists resident order daily target per account", async () => {
  const fixture = await createProfileStoreFixture();
  try {
    await fixture.store.importProfile(makeCredentialProfile("main"));
    await fixture.store.importProfile(makeCredentialProfile("alt"));
    assert.equal((await fixture.store.getProfileSettings("main")).residentOrderDailyTarget, 200);
    await fixture.store.updateProfileSettings("main", { residentOrderDailyTarget: 50 });
    assert.equal((await fixture.store.getProfileSettings("main")).residentOrderDailyTarget, 50);
    assert.equal((await fixture.store.getProfileSettings("alt")).residentOrderDailyTarget, 200);
  } finally {
    await fixture.close();
  }
});

test("legacy profile files normalize missing and invalid resident order daily targets to two hundred", async () => {
  const fixture = await createProfileStoreFixture();
  try {
    await fixture.store.importProfile(makeCredentialProfile("legacy"));
    const filePath = path.join(fixture.dir, "legacy.json");
    for (const value of [undefined, "200", 1.5, -1, 1001]) {
      const record = JSON.parse(await fsPromises.readFile(filePath, "utf8"));
      if (value === undefined) delete record.settings.residentOrderDailyTarget;
      else record.settings.residentOrderDailyTarget = value;
      await fsPromises.writeFile(filePath, `${JSON.stringify(record, null, 2)}\n`, "utf8");
      assert.equal(
        (await fixture.store.getProfileSettings("legacy")).residentOrderDailyTarget,
        200,
      );
    }
  } finally {
    await fixture.close();
  }
});

test("profile store encrypts sensitive fields and lists profiles without secrets", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-profiles-"));
  const protectedValues = [];
  try {
    const store = createProfileStore({
      accountsDir: dir,
      protect: (value) => {
        protectedValues.push(value);
        return `protected:${value}`;
      },
      unprotect: (value) => value.replace(/^protected:/, ""),
      now: () => new Date("2026-06-29T08:00:00.000Z"),
    });

    const profile = await store.importProfile({
      id: "main account!",
      label: "主号",
      credentials: {
        CTOKEN: "ctoken-1",
        PC_USER_ID: "2088123456789012",
        PC_TOKEN: "pc-token-1",
        BABI_TOKEN: "babi-token-1",
        OPEN_ID: "open-id-1",
      },
    });

    assert.equal(profile.id, "main-account");
    assert.equal(profile.label, "主号");
    assert.deepEqual(protectedValues.sort(), [
      "babi-token-1",
      "ctoken-1",
      "open-id-1",
      "pc-token-1",
    ].sort());

    const profiles = await store.listProfiles();
    assert.deepEqual(profiles, [
      {
        id: "main-account",
        label: "主号",
        pcUserId: "2088123456789012",
        settings: {
          autoReceiveWaterwheelBuckets: true,
          skipWaterwheelVideoBuckets: false,
          autoSubmitOrdinaryResidentOrdersForLevelUp: false,
          autoSubmitOrdinaryResidentOrders: false,
          autoSubmitCyclicStoryOrders: false,
          autoHandleCyclicNote: false,
          autoCompleteCyclicNoteHighestRewardTask: false,
          customerOrderFlowerCurrencyRewardReleaseMask: 7,
          cyclicStoryOnlyHighestExperienceOrder: false,
          experienceGuardMode: "protect",
          experienceGuardMode: "protect",
      experienceGuardThresholdPercent: 0.5,
          flowerRackTargetArtId: null,
          flowerRackAutoSelectTargetArt: false,
          materialShopMidnightRefreshEnabled: false,
          materialShopRefreshWindowStart: "23:50",
          materialShopRefreshMaxCostYuanbao: 4,
          pearlHireItemReserveCount: 100,
          teamOrderTriggerProtectionEnabled: true,
          teamOrderPaidRenewProtectionEnabled: true,
          teamOrderGuardMultiplier: 2,
          residentOrderDailyTarget: 200,
          claimShopGiftbagYuanbaoVideo: true,
          claimShopGiftbagWaterVideo: true,
          claimWaterwheelVideoReward: true,
          claimPearlVideoReward: true,
          claimDoubleGoldVideo: true,
          claimWaterSupplementVideo: true,
          claimGuildVideoReward: true,
          claimLevelSysReward: false,
          claimRoadGrowReward: false,
          claimMailRewards: false,
          mailClaimRespectExperienceGuard: true,
          claimLevelUpShareReward: true,
          claimFlowerArtFirstShareReward: true,
          claimCollectionTierReward: false,
          claimDailySignReward: false,
          claimSignGradeReward: false,
          claimTaskWeekReward: false,
          claimRoadGrowBoxReward: false,
        },
        createdAt: "2026-06-29T08:00:00.000Z",
        updatedAt: "2026-06-29T08:00:00.000Z",
        lastValidatedAt: null,
        serverIdx: null,
        serverText: null,
        hasCredentials: true,
        missingFields: [],
      },
    ]);
    assert.equal(JSON.stringify(profiles).includes("pc-token-1"), false);

    assert.deepEqual(await store.loadProfileEnv("main-account"), {
      CTOKEN: "ctoken-1",
      PC_USER_ID: "2088123456789012",
      PC_TOKEN: "pc-token-1",
      BABI_TOKEN: "babi-token-1",
      OPEN_ID: "open-id-1",
    });
  }
  finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("profile store decrypts only explicitly requested version-query credential fields", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-profile-version-fields-"));
  const unprotected = [];
  try {
    const store = createProfileStore({
      accountsDir: dir,
      protect: (value) => `p:${value}`,
      unprotect: (value) => {
        unprotected.push(value);
        return value.slice(2);
      },
    });
    await store.importProfile({
      id: "main",
      credentials: {
        CTOKEN: "ct",
        PC_USER_ID: "2088",
        PC_TOKEN: "pc",
        BABI_TOKEN: "babi",
        OPEN_ID: "open",
      },
    });
    unprotected.length = 0;

    assert.deepEqual(
      await store.loadProfileCredentialFields("main", ["CTOKEN", "PC_USER_ID", "PC_TOKEN"]),
      { CTOKEN: "ct", PC_USER_ID: "2088", PC_TOKEN: "pc" },
    );
    assert.deepEqual(unprotected.sort(), ["p:ct", "p:pc"]);
    await assert.rejects(
      store.loadProfileCredentialFields("main", ["COOKIE"]),
      (error) => error.code === "UNSUPPORTED_CREDENTIAL_FIELD",
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("profile store persists level-up ordinary resident order auto-submit setting", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-profiles-"));
  try {
    const store = createProfileStore({
      accountsDir: dir,
      protect: (value) => `p:${value}`,
      unprotect: (value) => value.slice(2),
      now: () => new Date("2026-07-01T04:00:00.000Z"),
    });

    await store.importProfile({
      id: "main",
      label: "主号",
      credentials: {
        CTOKEN: "ct",
        PC_USER_ID: "2088",
        PC_TOKEN: "pc",
        BABI_TOKEN: "babi",
        OPEN_ID: "open",
      },
    });

    assert.deepEqual(await store.getProfileSettings("main"), {
      autoReceiveWaterwheelBuckets: true,
      skipWaterwheelVideoBuckets: false,
      autoSubmitOrdinaryResidentOrdersForLevelUp: false,
      autoSubmitOrdinaryResidentOrders: false,
      autoSubmitCyclicStoryOrders: false,
      autoHandleCyclicNote: false,
      autoCompleteCyclicNoteHighestRewardTask: false,
      customerOrderFlowerCurrencyRewardReleaseMask: 7,
      cyclicStoryOnlyHighestExperienceOrder: false,
      experienceGuardMode: "protect",
      experienceGuardThresholdPercent: 0.5,
      flowerRackTargetArtId: null,
      flowerRackAutoSelectTargetArt: false,
      materialShopMidnightRefreshEnabled: false,
      materialShopRefreshWindowStart: "23:50",
      materialShopRefreshMaxCostYuanbao: 4,
      pearlHireItemReserveCount: 100,
      teamOrderTriggerProtectionEnabled: true,
      teamOrderPaidRenewProtectionEnabled: true,
      teamOrderGuardMultiplier: 2,
      residentOrderDailyTarget: 200,
      claimShopGiftbagYuanbaoVideo: true,
      claimShopGiftbagWaterVideo: true,
      claimWaterwheelVideoReward: true,
      claimPearlVideoReward: true,
      claimDoubleGoldVideo: true,
      claimWaterSupplementVideo: true,
      claimGuildVideoReward: true,
      claimLevelSysReward: false,
      claimRoadGrowReward: false,
      claimMailRewards: false,
      mailClaimRespectExperienceGuard: true,
      claimLevelUpShareReward: true,
      claimFlowerArtFirstShareReward: true,
      claimCollectionTierReward: false,
      claimDailySignReward: false,
      claimSignGradeReward: false,
      claimTaskWeekReward: false,
      claimRoadGrowBoxReward: false,
    });

    const updated = await store.updateProfileSettings("main", {
      autoSubmitOrdinaryResidentOrdersForLevelUp: true,
    });

    assert.deepEqual(updated.settings, {
      autoReceiveWaterwheelBuckets: true,
      skipWaterwheelVideoBuckets: false,
      autoSubmitOrdinaryResidentOrdersForLevelUp: true,
      autoSubmitOrdinaryResidentOrders: true,
      autoSubmitCyclicStoryOrders: false,
      autoHandleCyclicNote: false,
      autoCompleteCyclicNoteHighestRewardTask: false,
      customerOrderFlowerCurrencyRewardReleaseMask: 7,
      cyclicStoryOnlyHighestExperienceOrder: false,
      experienceGuardMode: "protect",
      experienceGuardThresholdPercent: 0.5,
      flowerRackTargetArtId: null,
      flowerRackAutoSelectTargetArt: false,
      materialShopMidnightRefreshEnabled: false,
      materialShopRefreshWindowStart: "23:50",
      materialShopRefreshMaxCostYuanbao: 4,
      pearlHireItemReserveCount: 100,
      teamOrderTriggerProtectionEnabled: true,
      teamOrderPaidRenewProtectionEnabled: true,
      teamOrderGuardMultiplier: 2,
      residentOrderDailyTarget: 200,
      claimShopGiftbagYuanbaoVideo: true,
      claimShopGiftbagWaterVideo: true,
      claimWaterwheelVideoReward: true,
      claimPearlVideoReward: true,
      claimDoubleGoldVideo: true,
      claimWaterSupplementVideo: true,
      claimGuildVideoReward: true,
      claimLevelSysReward: false,
      claimRoadGrowReward: false,
      claimMailRewards: false,
      mailClaimRespectExperienceGuard: true,
      claimLevelUpShareReward: true,
      claimFlowerArtFirstShareReward: true,
      claimCollectionTierReward: false,
      claimDailySignReward: false,
      claimSignGradeReward: false,
      claimTaskWeekReward: false,
      claimRoadGrowBoxReward: false,
    });
    assert.deepEqual(await store.getProfileSettings("main"), {
      autoReceiveWaterwheelBuckets: true,
      skipWaterwheelVideoBuckets: false,
      autoSubmitOrdinaryResidentOrdersForLevelUp: true,
      autoSubmitOrdinaryResidentOrders: true,
      autoSubmitCyclicStoryOrders: false,
      autoHandleCyclicNote: false,
      autoCompleteCyclicNoteHighestRewardTask: false,
      customerOrderFlowerCurrencyRewardReleaseMask: 7,
      cyclicStoryOnlyHighestExperienceOrder: false,
      experienceGuardMode: "protect",
      experienceGuardThresholdPercent: 0.5,
      flowerRackTargetArtId: null,
      flowerRackAutoSelectTargetArt: false,
      materialShopMidnightRefreshEnabled: false,
      materialShopRefreshWindowStart: "23:50",
      materialShopRefreshMaxCostYuanbao: 4,
      pearlHireItemReserveCount: 100,
      teamOrderTriggerProtectionEnabled: true,
      teamOrderPaidRenewProtectionEnabled: true,
      teamOrderGuardMultiplier: 2,
      residentOrderDailyTarget: 200,
      claimShopGiftbagYuanbaoVideo: true,
      claimShopGiftbagWaterVideo: true,
      claimWaterwheelVideoReward: true,
      claimPearlVideoReward: true,
      claimDoubleGoldVideo: true,
      claimWaterSupplementVideo: true,
      claimGuildVideoReward: true,
      claimLevelSysReward: false,
      claimRoadGrowReward: false,
      claimMailRewards: false,
      mailClaimRespectExperienceGuard: true,
      claimLevelUpShareReward: true,
      claimFlowerArtFirstShareReward: true,
      claimCollectionTierReward: false,
      claimDailySignReward: false,
      claimSignGradeReward: false,
      claimTaskWeekReward: false,
      claimRoadGrowBoxReward: false,
    });
    assert.equal((await store.listProfiles())[0].settings.autoSubmitOrdinaryResidentOrdersForLevelUp, true);

    const legacyUpdated = await store.updateProfileSettings("main", {
      autoSubmitOrdinaryResidentOrders: false,
    });
    assert.deepEqual(legacyUpdated.settings, {
      autoReceiveWaterwheelBuckets: true,
      skipWaterwheelVideoBuckets: false,
      autoSubmitOrdinaryResidentOrdersForLevelUp: false,
      autoSubmitOrdinaryResidentOrders: false,
      autoSubmitCyclicStoryOrders: false,
      autoHandleCyclicNote: false,
      autoCompleteCyclicNoteHighestRewardTask: false,
      customerOrderFlowerCurrencyRewardReleaseMask: 7,
      cyclicStoryOnlyHighestExperienceOrder: false,
      experienceGuardMode: "protect",
      experienceGuardThresholdPercent: 0.5,
      flowerRackTargetArtId: null,
      flowerRackAutoSelectTargetArt: false,
      materialShopMidnightRefreshEnabled: false,
      materialShopRefreshWindowStart: "23:50",
      materialShopRefreshMaxCostYuanbao: 4,
      pearlHireItemReserveCount: 100,
      teamOrderTriggerProtectionEnabled: true,
      teamOrderPaidRenewProtectionEnabled: true,
      teamOrderGuardMultiplier: 2,
      residentOrderDailyTarget: 200,
      claimShopGiftbagYuanbaoVideo: true,
      claimShopGiftbagWaterVideo: true,
      claimWaterwheelVideoReward: true,
      claimPearlVideoReward: true,
      claimDoubleGoldVideo: true,
      claimWaterSupplementVideo: true,
      claimGuildVideoReward: true,
      claimLevelSysReward: false,
      claimRoadGrowReward: false,
      claimMailRewards: false,
      mailClaimRespectExperienceGuard: true,
      claimLevelUpShareReward: true,
      claimFlowerArtFirstShareReward: true,
      claimCollectionTierReward: false,
      claimDailySignReward: false,
      claimSignGradeReward: false,
      claimTaskWeekReward: false,
      claimRoadGrowBoxReward: false,
    });
  }
  finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("profile store persists flower rack target per account and reset keeps settings", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-profiles-"));
  try {
    const store = createProfileStore({
      accountsDir: dir,
      protect: (value) => `p:${value}`,
      unprotect: (value) => value.slice(2),
      now: () => new Date("2026-07-03T02:00:00.000Z"),
    });

    for (const id of ["a", "b"]) {
      await store.importProfile({
        id,
        credentials: {
          CTOKEN: "ct",
          PC_USER_ID: id,
          PC_TOKEN: "pc",
          BABI_TOKEN: "babi",
          OPEN_ID: "open",
        },
      });
    }

    assert.equal((await store.getProfileSettings("a")).flowerRackTargetArtId, null);
    assert.equal((await store.getProfileSettings("b")).flowerRackTargetArtId, null);

    await store.updateProfileSettings("a", { flowerRackTargetArtId: 305101 });
    await store.updateProfileSettings("b", { flowerRackTargetArtId: 302003 });

    assert.equal((await store.getProfileSettings("a")).flowerRackTargetArtId, 305101);
    assert.equal((await store.getProfileSettings("b")).flowerRackTargetArtId, 302003);

    await store.updateProfileSettings("a", { flowerRackTargetArtId: 300101 });
    assert.equal((await store.getProfileSettings("a")).flowerRackTargetArtId, 300101);
    await store.updateProfileSettings("a", { flowerRackTargetArtId: 305101 });

    const reset = await store.resetCredentials("a");
    assert.equal(reset.settings.flowerRackTargetArtId, 305101);
    await assert.rejects(
      () => store.updateProfileSettings("a", { flowerRackTargetArtId: 123456 }),
      /Invalid flowerRackTargetArtId/,
    );
  }
  finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("profile store saves account server after validation and clears it when credentials reset", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-profiles-"));
  try {
    const store = createProfileStore({
      accountsDir: dir,
      protect: (value) => `p:${value}`,
      unprotect: (value) => value.slice(2),
      now: () => new Date("2026-07-03T06:00:00.000Z"),
    });

    await store.importProfile({
      id: "main",
      credentials: {
        CTOKEN: "ct",
        PC_USER_ID: "2088",
        PC_TOKEN: "pc",
        BABI_TOKEN: "babi",
        OPEN_ID: "open",
      },
    });

    const validated = await store.markValidated("main", undefined, { serverIdx: 726 });
    assert.equal(validated.serverIdx, 726);
    assert.equal(validated.serverText, "区服 726");

    const listed = await store.listProfiles();
    assert.equal(listed[0].serverIdx, 726);
    assert.equal(listed[0].serverText, "区服 726");

    const reset = await store.resetCredentials("main");
    assert.equal(reset.serverIdx, null);
    assert.equal(reset.serverText, null);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("profile store merges parsed credential text with manually provided fields", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-profiles-"));
  try {
    const store = createProfileStore({
      accountsDir: dir,
      protect: (value) => `p:${value}`,
      unprotect: (value) => value.slice(2),
      now: () => new Date("2026-06-29T09:00:00.000Z"),
    });

    await store.importProfile({
      label: "副号",
      credentialText: "Cookie: bigfish_ctoken_a=ct; _openid=open\nx-game-token-pcweb: pc",
      credentials: {
        PC_USER_ID: "2088999999999999",
        BABI_TOKEN: "babi",
      },
    });

    const [profile] = await store.listProfiles();
    assert.equal(profile.id, "2088999999999999");
    assert.equal(profile.label, "副号");
    assert.deepEqual(profile.missingFields, []);
    assert.equal((await store.loadProfileEnv(profile.id)).OPEN_ID, "open");
  }
  finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("profile store preserves settings and validation from concurrent updates", async () => {
  const fixture = await createProfileStoreFixture();
  try {
    await fixture.store.importProfile(makeCredentialProfile("main"));
    const results = await Promise.all([
      fixture.store.updateProfileSettings("main", { flowerRackTargetArtId: 305101 }),
      fixture.store.markValidated("main", new Date("2026-07-20T00:00:00.000Z"), { serverIdx: 726 }),
    ]);
    assert.equal(results.length, 2);
    const profile = await fixture.store.getProfile("main");
    assert.equal(profile.settings.flowerRackTargetArtId, 305101);
    assert.equal(profile.lastValidatedAt, "2026-07-20T00:00:00.000Z");
    assert.equal(profile.serverIdx, 726);
  } finally {
    await fixture.close();
  }
});

test("profile store write queue recovers after one atomic rename failure", async () => {
  const fixture = await createProfileStoreFixture();
  try {
    await fixture.store.importProfile({
      ...makeCredentialProfile("main"),
      settings: { flowerRackTargetArtId: 305101 },
    });
    const profilePath = path.join(fixture.dir, "main.json");
    const before = JSON.parse(await fsPromises.readFile(profilePath, "utf8"));
    fixture.armRenameFailure();

    await assert.rejects(
      () => fixture.store.updateProfileSettings("main", { flowerRackTargetArtId: 302003 }),
      /rename failed/,
    );

    const afterFailure = JSON.parse(await fsPromises.readFile(profilePath, "utf8"));
    assert.deepEqual(afterFailure, before);
    const entries = await fsPromises.readdir(fixture.dir);
    assert.deepEqual(entries.filter((entry) => entry.includes(".tmp")), []);

    const recovered = await fixture.store.markValidated("main", new Date("2026-07-20T00:00:00.000Z"), { serverIdx: 726 });
    assert.equal(recovered.settings.flowerRackTargetArtId, 305101);
    assert.equal(recovered.lastValidatedAt, "2026-07-20T00:00:00.000Z");
    assert.equal(recovered.serverIdx, 726);
  } finally {
    await fixture.close();
  }
});

test("profile store does not serialize writes for different profiles", async () => {
  const fixture = await createProfileStoreFixture({ blockMainWrite: true });
  try {
    await fixture.store.importProfile(makeCredentialProfile("main"));
    await fixture.store.importProfile(makeCredentialProfile("alt"));
    fixture.enableMainWriteBlock();
    const mainWrite = fixture.store.updateProfileSettings("main", { flowerRackTargetArtId: 305101 });
    await fixture.mainWriteStarted;
    const altWrite = fixture.store.updateProfileSettings("alt", { flowerRackTargetArtId: 302003 });
    const first = await Promise.race([
      altWrite.then(() => "alt"),
      new Promise((resolve) => setTimeout(() => resolve("timeout"), 100)),
    ]);
    assert.equal(first, "alt");
    fixture.releaseMainWrite();
    await mainWrite;
  } finally {
    fixture.releaseMainWrite();
    await fixture.close();
  }
});

function makeCredentialProfile(id) {
  return {
    id,
    label: id,
    credentials: {
      CTOKEN: `ct-${id}`,
      PC_USER_ID: id,
      PC_TOKEN: `pc-${id}`,
      BABI_TOKEN: `babi-${id}`,
      OPEN_ID: `open-${id}`,
    },
  };
}

async function createProfileStoreFixture(options = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-profile-queue-"));
  let pendingRenameFailures = options.failRenameOnce === true ? 1 : 0;
  let mainWriteBlockEnabled = false;
  let notifyMainWriteStarted;
  let releaseMainWrite;
  const mainWriteStarted = new Promise((resolve) => {
    notifyMainWriteStarted = resolve;
  });
  const mainWriteGate = new Promise((resolve) => {
    releaseMainWrite = resolve;
  });
  const fsImpl = {
    ...fsPromises,
    async writeFile(filePath, data, writeOptions) {
      if (mainWriteBlockEnabled && String(filePath).includes("main.json")) {
        notifyMainWriteStarted();
        await mainWriteGate;
      }
      return fsPromises.writeFile(filePath, data, writeOptions);
    },
    async rename(from, to) {
      if (pendingRenameFailures > 0) {
        pendingRenameFailures -= 1;
        throw Object.assign(new Error("rename failed"), { code: "EIO" });
      }
      return fsPromises.rename(from, to);
    },
  };
  const store = createProfileStore({
    accountsDir: dir,
    protect: (value) => `p:${value}`,
    unprotect: (value) => value.slice(2),
    fs: fsImpl,
  });
  return {
    store,
    dir,
    mainWriteStarted,
    enableMainWriteBlock() {
      mainWriteBlockEnabled = options.blockMainWrite === true;
    },
    armRenameFailure() {
      pendingRenameFailures += 1;
    },
    releaseMainWrite,
    async close() {
      await rm(dir, { recursive: true, force: true });
    },
  };
}

// 三批「到达型奖励」新开关（花艺三线 / 每日签到 + 累计档 / 周活跃 + 成长宝箱）：
// 默认全部关闭 + fail-closed（只有显式 true 才开），写入必须过布尔校验。
// 用户 2026-12-09 指令「没测试完的不要进入生产环境」+ AGENTS.md §18.2。
test("new arrival-reward settings stay default-off and fail closed", () => {
  const newKeys = [
    "claimCollectionTierReward",
    "claimDailySignReward",
    "claimSignGradeReward",
    "claimTaskWeekReward",
    "claimRoadGrowBoxReward",
  ];
  for (const key of newKeys) {
    assert.equal(DEFAULT_PROFILE_SETTINGS[key], false, key);
    assert.equal(normalizeProfileSettings({})[key], false, key);
    assert.equal(PROFILE_SETTING_INPUT_KEYS.includes(key), true, key);
    // 非布尔 / 字符串 "true" / 1 / null 一律 400（fail-closed，不接受弱类型）。
    for (const invalid of ["true", 1, null, undefined, {}]) {
      assert.throws(
        () => mergeProfileSettings({}, { [key]: invalid }),
        (error) => error?.code === "INVALID_PROFILE_SETTINGS" && error?.statusCode === 400,
        `${key}:${String(invalid)}`,
      );
    }
  }
  // 累计签到档「跟随主开关」：主开关关时强制关；主开关开且未显式 false 时跟随开。
  assert.equal(
    normalizeProfileSettings({ claimDailySignReward: false, claimSignGradeReward: true })
      .claimSignGradeReward,
    false,
  );
  assert.equal(
    normalizeProfileSettings({ claimDailySignReward: true }).claimSignGradeReward,
    true,
  );
  assert.equal(
    normalizeProfileSettings({ claimDailySignReward: true, claimSignGradeReward: false })
      .claimSignGradeReward,
    false,
  );
  assert.equal(
    mergeProfileSettings({}, { claimSignGradeReward: true }).claimSignGradeReward,
    false,
  );
  assert.equal(
    mergeProfileSettings({ claimDailySignReward: true }, { claimSignGradeReward: true })
      .claimSignGradeReward,
    true,
  );
  // 字符串 "true" 不算开启（normalize 层同样 fail-closed）。
  assert.equal(
    normalizeProfileSettings({ claimTaskWeekReward: "true" }).claimTaskWeekReward,
    false,
  );
});