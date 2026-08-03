import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  evaluateTeamOrderTrigger,
  loadTeamOrderExperienceHistory,
  recordCompletedTeamOrderExperience,
  saveTeamOrderExperienceHistory,
} from "./team-order-experience-history.mjs";

test("team trigger keeps 49/99 protection when no history and protection is enabled", () => {
  const result = evaluateTeamOrderTrigger({
    remainingLevelExp: 100_000,
    triggeringResidentOrderMaxExp: 500,
    triggerProtectionEnabled: true,
    history: null,
  });

  assert.equal(result.blocked, true);
  assert.equal(result.coldStartBypass, false);
  assert.equal(result.reason, "trigger-protection-enabled");
});

test("team trigger allows an explicitly authorized no-history cold start", () => {
  const result = evaluateTeamOrderTrigger({
    remainingLevelExp: null,
    triggeringResidentOrderMaxExp: null,
    triggerProtectionEnabled: false,
    history: null,
  });

  assert.equal(result.blocked, false);
  assert.equal(result.coldStartBypass, true);
  assert.equal(result.reason, "cold-start-user-authorized");
});

test("team trigger enforces historical maximum times two even when protection is disabled", () => {
  const history = { accountHistoricalMaxFinalExp: 5_000 };

  const enough = evaluateTeamOrderTrigger({
    remainingLevelExp: 11_001,
    minimumRemainingExp: 500,
    triggeringResidentOrderMaxExp: 500,
    triggerProtectionEnabled: false,
    history,
  });
  const equal = evaluateTeamOrderTrigger({
    remainingLevelExp: 11_000,
    minimumRemainingExp: 500,
    triggeringResidentOrderMaxExp: 500,
    triggerProtectionEnabled: false,
    history,
  });

  assert.equal(enough.blocked, false);
  assert.equal(enough.minimumRemainingExp, 500);
  assert.equal(enough.teamOrderGuardExp, 10_000);
  assert.equal(enough.requiredExperienceSpace, 11_000);
  assert.equal(equal.blocked, true);
  assert.equal(equal.forceTriggerProtectionEnabled, true);
  assert.equal(equal.reason, "insufficient-experience-space");
});

test("team trigger fails closed for damaged history or unknown trigger experience", () => {
  assert.equal(evaluateTeamOrderTrigger({
    remainingLevelExp: 100_000,
    triggeringResidentOrderMaxExp: 500,
    triggerProtectionEnabled: false,
    history: { accountHistoricalMaxFinalExp: -1 },
  }).blocked, true);

  assert.equal(evaluateTeamOrderTrigger({
    remainingLevelExp: 100_000,
    minimumRemainingExp: 500,
    triggeringResidentOrderMaxExp: null,
    triggerProtectionEnabled: false,
    history: { accountHistoricalMaxFinalExp: 5_000 },
  }).blocked, true);

  assert.equal(evaluateTeamOrderTrigger({
    remainingLevelExp: 100_000,
    minimumRemainingExp: null,
    triggeringResidentOrderMaxExp: 500,
    triggerProtectionEnabled: false,
    history: { accountHistoricalMaxFinalExp: 5_000 },
  }).blocked, true);
});

test("completed team settlement updates only the current account historical maximum", () => {
  let history = {};
  history = recordCompletedTeamOrderExperience({
    history,
    accountId: "account-a",
    actualExpDelta: 4_000,
    completed: true,
    settlementStatus: "completed",
  });
  history = recordCompletedTeamOrderExperience({
    history,
    accountId: "account-a",
    actualExpDelta: 3_000,
    completed: true,
    settlementStatus: "completed",
  });
  history = recordCompletedTeamOrderExperience({
    history,
    accountId: "account-b",
    actualExpDelta: 9_000,
    completed: true,
    settlementStatus: "completed",
  });

  assert.equal(history.accounts["account-a"].accountHistoricalMaxFinalExp, 4_000);
  assert.equal(history.accounts["account-b"].accountHistoricalMaxFinalExp, 9_000);
});

test("failed or pending team settlement does not create a historical sample", () => {
  for (const settlementStatus of ["failed", "settlement-pending"]) {
    const history = recordCompletedTeamOrderExperience({
      history: {},
      accountId: "account-a",
      actualExpDelta: 4_000,
      completed: false,
      settlementStatus,
    });
    assert.equal(history.accounts?.["account-a"], undefined);
  }
});

test("team experience history persists per account", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "team-order-exp-history-"));
  const filePath = path.join(dir, "history.json");

  try {
    const history = recordCompletedTeamOrderExperience({
      history: {},
      accountId: "account-a",
      actualExpDelta: 4_000,
      completed: true,
      settlementStatus: "completed",
    });
    saveTeamOrderExperienceHistory(filePath, history);

    assert.deepEqual(loadTeamOrderExperienceHistory(filePath), history);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
