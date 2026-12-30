import test from "node:test";
import assert from "node:assert/strict";
import * as fsPromises from "node:fs/promises";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  DEFAULT_PROFILE_SETTINGS,
  PROFILE_SETTING_INPUT_KEYS,
  RESIDENT_ORDER_DAILY_TARGET_MAX,
  createProfileStore,
  mergeProfileSettings,
  normalizeProfileSettings,
  normalizeResidentOrderDailyTarget,
} from "./system/profile-store.mjs";
import { createProfileStoreFixture, makeCredentialProfile } from "./fixtures/profile-store-fixtures.mjs";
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
          businessRejectionBreakerEnabled: false,
          materialShopMidnightRefreshEnabled: false,
          materialShopRefreshWindowStart: "23:50",
          materialShopRefreshMaxCostYuanbao: 4,
          pearlHireItemReserveCount: 5,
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
          claimMailRewards: true,
          claimYzCallDailyRewards: true,
          mailClaimRespectExperienceGuard: true,
          claimLevelUpShareReward: true,
          claimFlowerArtFirstShareReward: true,
          claimCultivationShareReward: true,
          claimCollectionTierReward: true,
          claimDailySignReward: true,
          claimSignGradeReward: true,
          claimTaskWeekReward: true,
          claimRoadGrowBoxReward: true,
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
      businessRejectionBreakerEnabled: false,
      materialShopMidnightRefreshEnabled: false,
      materialShopRefreshWindowStart: "23:50",
      materialShopRefreshMaxCostYuanbao: 4,
      pearlHireItemReserveCount: 5,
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
      claimMailRewards: true,
      claimYzCallDailyRewards: true,
      mailClaimRespectExperienceGuard: true,
      claimLevelUpShareReward: true,
      claimFlowerArtFirstShareReward: true,
      claimCultivationShareReward: true,
      claimCollectionTierReward: true,
      claimDailySignReward: true,
      claimSignGradeReward: true,
      claimTaskWeekReward: true,
      claimRoadGrowBoxReward: true,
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
      businessRejectionBreakerEnabled: false,
      materialShopMidnightRefreshEnabled: false,
      materialShopRefreshWindowStart: "23:50",
      materialShopRefreshMaxCostYuanbao: 4,
      pearlHireItemReserveCount: 5,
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
      claimMailRewards: true,
      claimYzCallDailyRewards: true,
      mailClaimRespectExperienceGuard: true,
      claimLevelUpShareReward: true,
      claimFlowerArtFirstShareReward: true,
      claimCultivationShareReward: true,
      claimCollectionTierReward: true,
      claimDailySignReward: true,
      claimSignGradeReward: true,
      claimTaskWeekReward: true,
      claimRoadGrowBoxReward: true,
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
      businessRejectionBreakerEnabled: false,
      materialShopMidnightRefreshEnabled: false,
      materialShopRefreshWindowStart: "23:50",
      materialShopRefreshMaxCostYuanbao: 4,
      pearlHireItemReserveCount: 5,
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
      claimMailRewards: true,
      claimYzCallDailyRewards: true,
      mailClaimRespectExperienceGuard: true,
      claimLevelUpShareReward: true,
      claimFlowerArtFirstShareReward: true,
      claimCultivationShareReward: true,
      claimCollectionTierReward: true,
      claimDailySignReward: true,
      claimSignGradeReward: true,
      claimTaskWeekReward: true,
      claimRoadGrowBoxReward: true,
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
      businessRejectionBreakerEnabled: false,
      materialShopMidnightRefreshEnabled: false,
      materialShopRefreshWindowStart: "23:50",
      materialShopRefreshMaxCostYuanbao: 4,
      pearlHireItemReserveCount: 5,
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
      claimMailRewards: true,
      claimYzCallDailyRewards: true,
      mailClaimRespectExperienceGuard: true,
      claimLevelUpShareReward: true,
      claimFlowerArtFirstShareReward: true,
      claimCultivationShareReward: true,
      claimCollectionTierReward: true,
      claimDailySignReward: true,
      claimSignGradeReward: true,
      claimTaskWeekReward: true,
      claimRoadGrowBoxReward: true,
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

test("profile store retries transient Windows rename failures with the same temp file", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-profile-rename-retry-"));
  const failures = [];
  const renameCalls = [];
  const fsImpl = {
    ...fsPromises,
    async rename(from, to) {
      renameCalls.push({ from, to });
      const code = failures.shift();
      if (code) throw Object.assign(new Error("rename busy"), { code });
      return await fsPromises.rename(from, to);
    },
  };
  try {
    const store = createProfileStore({
      accountsDir: dir,
      protect: (value) => `p:${value}`,
      unprotect: (value) => value.slice(2),
      fs: fsImpl,
    });
    await store.importProfile({
      ...makeCredentialProfile("main"),
      settings: { flowerRackTargetArtId: 305101 },
    });
    renameCalls.length = 0;
    failures.push("EPERM", "EBUSY", "EACCES");

    await store.updateProfileSettings("main", { flowerRackTargetArtId: 302003 });

    assert.equal(renameCalls.length, 4);
    assert.equal(new Set(renameCalls.map((call) => call.from)).size, 1);
    assert.match(renameCalls[0].from, /\.tmp$/);
    assert.equal(new Set(renameCalls.map((call) => call.to)).size, 1);
    const stored = JSON.parse(await fsPromises.readFile(path.join(dir, "main.json"), "utf8"));
    assert.equal(stored.settings.flowerRackTargetArtId, 302003);
    const entries = await fsPromises.readdir(dir);
    assert.deepEqual(entries.filter((entry) => entry.includes(".tmp")), []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("profile store rethrows the transient rename error after bounded retries without touching old data", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-profile-rename-exhausted-"));
  const renameErrors = [];
  let renameCalls = 0;
  let armRenameFailures = false;
  const fsImpl = {
    ...fsPromises,
    async rename(from, to) {
      renameCalls += 1;
      if (!armRenameFailures) return await fsPromises.rename(from, to);
      const error = Object.assign(new Error("rename busy"), { code: "EPERM" });
      renameErrors.push(error);
      throw error;
    },
  };
  try {
    const store = createProfileStore({
      accountsDir: dir,
      protect: (value) => `p:${value}`,
      unprotect: (value) => value.slice(2),
      fs: fsImpl,
    });
    await store.importProfile({
      ...makeCredentialProfile("main"),
      settings: { flowerRackTargetArtId: 305101 },
    });
    const profilePath = path.join(dir, "main.json");
    const before = await fsPromises.readFile(profilePath, "utf8");
    renameCalls = 0;
    armRenameFailures = true;

    await assert.rejects(
      () => store.updateProfileSettings("main", { flowerRackTargetArtId: 302003 }),
      (error) => error === renameErrors.at(-1),
    );

    assert.equal(renameCalls, 5);
    assert.equal(await fsPromises.readFile(profilePath, "utf8"), before);
    const entries = await fsPromises.readdir(dir);
    assert.deepEqual(entries.filter((entry) => entry.includes(".tmp")), []);
  } finally {
    await rm(dir, { recursive: true, force: true });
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

// 三批「到达型奖励」新开关（花艺三线 / 每日签到 + 累计档 / 周活跃 + 成长宝箱）：
// 2026-12-16 用户要求「新功能默认开」→ 默认开启、显式 false 才关闭；写入仍必须过布尔校验。
test("new arrival-reward settings default-on and reject non-boolean input", () => {
  const newKeys = [
    "claimCollectionTierReward",
    "claimDailySignReward",
    "claimSignGradeReward",
    "claimTaskWeekReward",
    "claimRoadGrowBoxReward",
  ];
  for (const key of newKeys) {
    assert.equal(DEFAULT_PROFILE_SETTINGS[key], true, key);
    assert.equal(normalizeProfileSettings({})[key], true, key);
    assert.equal(normalizeProfileSettings({ [key]: false })[key], false, key);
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
    true,
  );
  assert.equal(
    mergeProfileSettings({ claimDailySignReward: true }, { claimSignGradeReward: true })
      .claimSignGradeReward,
    true,
  );
  // 显式 false 才关闭（与看视频奖励开关同口径：`!== false`）。
  assert.equal(
    normalizeProfileSettings({ claimTaskWeekReward: false }).claimTaskWeekReward,
    false,
  );
});
