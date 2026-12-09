import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  raw,
} from "./fixtures/cycle-test-helpers.mjs";

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：经验保护汇总展示与动态阈值文案。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("summarizeAccountLevel reads current exp from usrTot lvlExp", async () => {
  const { summarizeAccountLevel } = await import(`./inspect-garden-dryrun.mjs?account-level-test=${Date.now()}`);
  const summary = summarizeAccountLevel({
    $usrTot: {
      data: {
        lvl: 39,
        lvlExp: 123456,
      },
    },
  });
  assert.equal(summary.level, 39);
  assert.equal(summary.currentExp, 123456);
  assert.ok(Number.isFinite(summary.requiredExp), "expected next level exp from c_lvl");
  assert.equal(summary.progressText.startsWith("12,3456/"), true);
  assert.equal(summary.progressText.includes("%"), true);
});

test("summarizeExperienceGuard uses a dynamic 0.5 percent threshold", async () => {
  const { summarizeExperienceGuard } = await import(`./inspect-garden-dryrun.mjs?experience-guard-percent-test=${Date.now()}`);

  const guard = summarizeExperienceGuard({
    $usrTot: {
      data: {
        lvl: 40,
        lvlExp: 9900000,
        nextExp: 10000000,
      },
    },
  });

  assert.equal(guard.known, true);
  assert.equal(guard.blocked, false);
  assert.equal(guard.remainingExp, 100000);
  assert.equal(guard.progressPercent, 99);
  assert.equal(guard.thresholdPercent, 0.5);
  assert.equal(guard.thresholdRemainingExp, 50_000);
  assert.equal(guard.protectionLimitExp, 9_950_000);
  assert.equal(guard.remainingToProtectionExp, 50_000);
  assert.equal(guard.thresholdReached, false);
  assert.equal(guard.reason, "action-level-check");
});

test("summarizeExperienceGuard blocks at the actual 0.5 percent protection line", async () => {
  const { summarizeExperienceGuard } = await import(`./inspect-garden-dryrun.mjs?experience-guard-remaining-test=${Date.now()}`);

  const blocked = summarizeExperienceGuard({
    $usrTot: {
      data: {
        lvl: 40,
        lvlExp: 99_500,
        nextExp: 100000,
      },
    },
  });
  assert.equal(blocked.thresholdRemainingExp, 500);
  assert.equal(blocked.thresholdPercent, 0.5);
  assert.equal(blocked.progressPercent, 99.5);
  assert.equal(blocked.remainingExp, 500);
  assert.equal(blocked.remainingToProtectionExp, 0);
  assert.equal(blocked.blocked, true);
  assert.equal(blocked.thresholdReached, true);
  assert.equal(blocked.reason, "experience-protection-boundary");

  const allowed = summarizeExperienceGuard({
    $usrTot: {
      data: {
        lvl: 40,
        lvlExp: 99_499,
        nextExp: 100000,
      },
    },
  });
  assert.equal(allowed.remainingExp, 501);
  assert.equal(allowed.remainingToProtectionExp, 1);
  assert.equal(allowed.blocked, false);
  assert.equal(allowed.thresholdReached, false);
});

test("summarizeExperienceGuard uses the configured account percentage for its line and distance", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "experience-guard-summary-settings-"));
  const settingsPath = path.join(outDir, "profile-settings.json");
  const oldEnv = { ...process.env };
  process.env.PROFILE_SETTINGS_PATH = settingsPath;
  fs.writeFileSync(settingsPath, JSON.stringify({
    experienceGuardThresholdPercent: 1.25,
  }), "utf8");

  try {
    const { summarizeExperienceGuard } = await import(
      `./inspect-garden-dryrun.mjs?experience-guard-custom-percent-summary=${Date.now()}`
    );
    const guard = summarizeExperienceGuard({
      $usrTot: {
        data: {
          lvl: 40,
          lvlExp: 98_000,
          nextExp: 100_000,
        },
      },
    });

    assert.equal(guard.thresholdPercent, 1.25);
    assert.equal(guard.thresholdRemainingExp, 1_250);
    assert.equal(guard.protectionLimitExp, 98_750);
    assert.equal(guard.remainingExp, 2_000);
    assert.equal(guard.remainingToProtectionExp, 750);
    assert.equal(guard.blocked, false);
    assert.match(guard.reasonText, /1\.25%门槛/);
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("summarizeExperienceGuard disables the line and shows the no-threshold copy at 0 percent", async () => {
  const { summarizeExperienceGuard } = await import(`./inspect-garden-dryrun.mjs?experience-guard-zero-summary=${Date.now()}`);

  const guard = summarizeExperienceGuard({
    $usrTot: {
      data: {
        lvl: 40,
        lvlExp: 999_500,
        nextExp: 1_000_000,
      },
    },
  }, { thresholdPercent: 0 });

  assert.equal(guard.thresholdPercent, 0);
  assert.equal(guard.thresholdRemainingExp, 0);
  assert.equal(guard.protectionLimitExp, 1_000_000);
  assert.equal(guard.remainingExp, 500);
  assert.equal(guard.remainingToProtectionExp, 500);
  assert.equal(guard.thresholdReached, false);
  assert.equal(guard.blocked, false);
  assert.equal(guard.reason, "action-level-check");
  assert.match(guard.reasonText, /不设门槛/);
  assert.doesNotMatch(guard.reasonText, /0\.00%/);
});

test("experience action guard hot-loads the configured account percentage without restart", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "experience-action-guard-settings-"));
  const settingsPath = path.join(outDir, "profile-settings.json");
  const oldEnv = { ...process.env };
  process.env.PROFILE_SETTINGS_PATH = settingsPath;
  fs.writeFileSync(settingsPath, JSON.stringify({
    experienceGuardThresholdPercent: 0.01,
  }), "utf8");

  const experienceConfig = {
    compatible: true,
    reasons: [],
    monthCardExpAdd: 0,
    flowers: new Map(),
    flowerLevelExact: new Map([
      ["2310801", { id: "2310801", harvestExp: 87 }],
    ]),
    flowerLevelCfg: new Map(),
    flowerArts: new Map(),
    mainTasks: new Map(),
    cyclicNotes: new Map(),
    flowerAdvanceSkillById: new Map(),
    teamOrder: {
      rewardBaseExperience: 8_000,
      orders: new Map(),
    },
  };
  const syncRef = {
    current: {
      $usrTot: {
        data: {
          lvl: 40,
          lvlExp: 900,
          nextExp: 1_000,
        },
      },
      usrLandTot: {
        usrLand: {
          landMap: {
            1001: { flowerId: 23108, state: 3 },
            1002: { flowerId: 23108, state: 3 },
          },
        },
      },
      cultivateTot: {
        cultivateMap: {
          23108: { flowerId: 23108, lvl: 1 },
        },
      },
    },
  };
  let harvestRequests = 0;
  const ws = {
    async request(iface) {
      if (iface === "gs.usr.lazySync") return raw({});
      if (iface === "gs.usrLand.harvest") {
        harvestRequests += 1;
        return raw({});
      }
      throw new Error(`unexpected iface ${iface}`);
    },
  };

  try {
    const { createExperienceGuardedWs } = await import(
      `./inspect-garden-dryrun.mjs?experience-action-guard-hot-load=${Date.now()}`
    );
    const guarded = createExperienceGuardedWs(ws, "token", syncRef, {
      experienceConfig,
      cycle: 1,
    });

    await guarded.request("gs.usrLand.harvest", { landId: 1001 });
    fs.writeFileSync(settingsPath, JSON.stringify({
      experienceGuardThresholdPercent: 1.25,
    }), "utf8");
    await assert.rejects(
      guarded.request("gs.usrLand.harvest", { landId: 1002 }),
      (error) => (
        error?.reason === "experience-action-blocked"
        && error?.experienceGuard?.thresholdPercent === 1.25
        && error?.experienceGuard?.thresholdRemainingExp === 13
        && error?.experienceGuard?.remainingToProtectionExp === 87
        && /1\.25%门槛/.test(error?.experienceGuard?.reasonText || "")
      ),
    );
    assert.equal(harvestRequests, 1);
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
