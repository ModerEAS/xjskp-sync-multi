import assert from "node:assert/strict";
import test from "node:test";

import {
  beginProfileSettingsUpdate,
  getTeamOrderProtectionView,
  rollbackProfileSettingsUpdate,
} from "./system/public/profile-settings-state.js";

test("profile setting rollback restores only the account whose save failed", () => {
  const first = {
    id: "p1",
    settings: { teamOrderTriggerProtectionEnabled: true },
  };
  const second = {
    id: "p2",
    settings: { teamOrderTriggerProtectionEnabled: false },
  };

  const transaction = beginProfileSettingsUpdate(first, {
    teamOrderTriggerProtectionEnabled: false,
  });
  assert.equal(first.settings.teamOrderTriggerProtectionEnabled, false);
  assert.equal(second.settings.teamOrderTriggerProtectionEnabled, false);

  assert.equal(rollbackProfileSettingsUpdate(second, transaction), false);
  assert.equal(second.settings.teamOrderTriggerProtectionEnabled, false);
  assert.equal(rollbackProfileSettingsUpdate(first, transaction), true);
  assert.equal(first.settings.teamOrderTriggerProtectionEnabled, true);
});

test("team-order protection view defaults to safe and explains both states", () => {
  assert.deepEqual(getTeamOrderProtectionView({}), {
    enabled: true,
    description: "开启：在第 49/99 单停止，避免自动触发组团。",
  });
  assert.deepEqual(getTeamOrderProtectionView({
    teamOrderTriggerProtectionEnabled: false,
  }), {
    enabled: false,
    description: "关闭：下一笔符合条件的免费居民订单可能立即触发 50 秒组团挑战；付费行为仍永久禁用。",
  });
});
