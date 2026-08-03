export function beginProfileSettingsUpdate(profile, nextSettings = {}) {
  const previousSettings = { ...(profile?.settings || {}) };
  const requestSettings = {
    ...previousSettings,
    ...nextSettings,
  };
  if (profile) profile.settings = requestSettings;
  return {
    profileId: profile?.id ?? null,
    previousSettings,
    requestSettings,
  };
}

export function rollbackProfileSettingsUpdate(profile, transaction) {
  if (!profile || profile.id !== transaction?.profileId) return false;
  profile.settings = { ...(transaction.previousSettings || {}) };
  return true;
}

export function getTeamOrderProtectionView(settings = {}, residentBoard = {}) {
  const enabled = settings?.teamOrderTriggerProtectionEnabled !== false;
  const doubleGoldForcedProtection =
    !enabled
    && residentBoard?.teamOrderDoubleGoldReady === false;
  const doubleGoldRemainingText =
    residentBoard?.teamOrderDoubleGoldRemainingText || "-";
  return {
    enabled,
    description: enabled
      ? "开启：在第 49/99 单停止，避免自动触发组团。"
      : doubleGoldForcedProtection
        ? `关闭（当前仍强制保护）：双倍金币剩余 ${doubleGoldRemainingText}，必须超过3分钟才允许跨过 49/99。`
        : "关闭：仅在双倍金币剩余超过3分钟时，才允许跨过 49/99 触发免费组团；是否付费续开由元宝续次数保护独立控制。",
  };
}
