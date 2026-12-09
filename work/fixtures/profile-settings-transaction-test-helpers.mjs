// 设置事务状态机测试共享夹具：epoch/快照常量、事务 ID 生成器与状态机构造工具。

import assert from "node:assert/strict";
import { DEFAULT_PROFILE_SETTINGS } from "../system/profile-store.mjs";
import { PROFILE_SETTINGS_CANONICAL_KEYS, createProfileSettingsTransactionState } from "../system/public/profile-settings-transaction-state.js";
const EPOCH_A = "11111111-1111-4111-8111-111111111111";
const EPOCH_B = "22222222-2222-4222-8222-222222222222";
const PARENT = "teamOrderTriggerProtectionEnabled";
const CHILD = "teamOrderPaidRenewProtectionEnabled";
const RESERVE = "pearlHireItemReserveCount";
function settings(patch = {}) {
  return { ...DEFAULT_PROFILE_SETTINGS, ...patch };
}
function snapshot({
  epoch = EPOCH_A,
  revision = 0,
  values = {},
  keyRevisions = {},
  protocolVersion = 2,
} = {}) {
  return {
    settingsProtocolVersion: protocolVersion,
    settings: settings(values),
    settingsEpoch: epoch,
    settingsRevision: revision,
    settingsKeyRevisions: Object.fromEntries(
      PROFILE_SETTINGS_CANONICAL_KEYS.map((key) => [key, keyRevisions[key] ?? 0]),
    ),
  };
}
function makeIds(...ids) {
  let index = 0;
  return () => ids[index++] ?? `tx-generated-${String(index).padStart(8, "0")}`;
}
function createState(ids = []) {
  return createProfileSettingsTransactionState({
    createTransactionId: makeIds(...ids),
    now: () => 1_000,
    settingsProtocolVersion: 2,
  });
}
function seed(state, profileId, input = {}) {
  const result = state.seedConfirmed(profileId, snapshot(input));
  assert.equal(result.applied, true);
}

export { EPOCH_A, EPOCH_B, PARENT, CHILD, RESERVE, settings, snapshot, makeIds, createState, seed };
