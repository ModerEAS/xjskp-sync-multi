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

export function getTeamOrderProtectionView(settings = {}) {
  const enabled = settings?.teamOrderTriggerProtectionEnabled !== false;
  return {
    enabled,
    description: enabled
      ? "开启：在第 49/99 单停止，避免自动触发组团。"
      : "关闭：下一笔符合条件的免费居民订单可能立即触发 50 秒组团挑战；付费行为仍永久禁用。",
  };
}
