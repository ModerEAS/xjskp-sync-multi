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
import { createProfileStoreFixture, makeCredentialProfile } from "./fixtures/profile-store-fixtures.mjs";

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

