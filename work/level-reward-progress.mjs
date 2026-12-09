import { LEVEL_REWARD_IFACES, DEFAULT_LEVEL_SYS_CLASSIFY, DEFAULT_ROAD_GROW_LEVEL_TYPE, toNumber, isPlainObject, mapValue, firstObject, describeLevelRewardItems } from "./level-reward-config.mjs";

/**
 * 两个开关**默认关闭（待实机验证）**：只有账号设置里显式 true 才开启。
 * 语义上这是「已经获得、只是没领」的到达型奖励（补领不产生新收益、无支付风险），
 * 但 gs.taskSys.<混淆方法> / gs.roadGrow.recv 两个接口**从未实机验证**
 * （返回体结构、幂等语义、$maxLvl 截断行为都只有客户端/配置证据）。
 * 按用户 2026-12-09 指令「没有测试完的不要进入生产环境」，默认必须关；
 * 9905 实机验证通过后再改回 `!== false` 并配合一次性迁移翻 true。
 */
export function resolveLevelRewardSettings(settings = {}) {
  return {
    claimLevelSysReward: settings?.claimLevelSysReward === true,
    claimRoadGrowReward: settings?.claimRoadGrowReward === true,
  };
}

export function readAccountLevel(sync) {
  const usrTot = firstObject(sync, ["$usrTot", "usrTot"]);
  const data = firstObject(usrTot, ["data", "usr"]) || usrTot || {};
  return toNumber(data?.lvl ?? data?.level ?? data?.lv, null);
}

export function claimedNumberSet(list) {
  const out = new Set();
  for (const value of Array.isArray(list) ? list : []) {
    const number = toNumber(value, null);
    if (number != null) out.add(number);
  }
  return out;
}

export function claimedKeySet(map) {
  const out = new Set();
  if (!isPlainObject(map)) return out;
  for (const [key, value] of Object.entries(map)) {
    if (!value) continue;
    const number = toNumber(key, null);
    if (number != null) out.add(number);
  }
  return out;
}

/**
 * 从登录同步包里读进度（不需要额外请求）：
 *   taskTot.sysMap[classify].lvlRwds -> 已领等级档位；.lvl -> 任务系统当前等级
 *   roadGrow.recvMap -> 已领节点；roadGrow.progress[2] -> 当前账号等级
 * lvlRwds / recvMap 缺失 => known=false，调用方必须保守跳过（不领）。
 */
export function getLevelRewardProgress(sync, options = {}) {
  const classify = toNumber(options.classify, DEFAULT_LEVEL_SYS_CLASSIFY);
  const taskTot = firstObject(sync, ["taskTot", "$taskTot"]);
  const sysMap = firstObject(taskTot, ["sysMap", "$sysMap"]);
  const sysEntry = mapValue(sysMap, classify);
  const lvlRwds = Array.isArray(sysEntry?.lvlRwds) ? sysEntry.lvlRwds : null;
  const roadGrow = firstObject(sync, ["roadGrow", "$roadGrow"]);
  const recvMap = isPlainObject(roadGrow?.recvMap) ? roadGrow.recvMap : null;
  const progressMap = firstObject(roadGrow, ["progress"]);
  const roadLevel = toNumber(
    mapValue(progressMap, DEFAULT_ROAD_GROW_LEVEL_TYPE),
    null,
  );
  const accountLevel = toNumber(options.accountLevel, null) ?? readAccountLevel(sync);
  const currentLevel = roadLevel ?? accountLevel;
  return {
    sys: {
      known: Boolean(lvlRwds),
      claimedTiers: claimedNumberSet(lvlRwds),
      level: toNumber(sysEntry?.lvl, null),
      sourcePath: lvlRwds ? `taskTot.sysMap[${classify}].lvlRwds` : null,
    },
    roadGrow: {
      known: Boolean(recvMap),
      claimedNodeIds: claimedKeySet(recvMap),
      currentLevel,
      levelSource: roadLevel != null
        ? `roadGrow.progress[${DEFAULT_ROAD_GROW_LEVEL_TYPE}]`
        : accountLevel != null ? "account-level" : null,
      sourcePath: recvMap ? "roadGrow.recvMap" : null,
    },
    currentLevel,
    accountLevel,
  };
}

export function buildSysEntries(config, progress, settings) {
  // 任务系统当前等级未知时，只试「最小未领档」——与客户端 getLvlRewardInfo 的
  // { tar: 最小未领 lvl } 语义一致，避免一次发出多个注定被服务端拒绝的请求。
  const firstUnclaimedIndex = config.tiers.findIndex((tierDef) => (
    tierDef.tier <= config.maxLvl && !progress.sys.claimedTiers.has(tierDef.tier)
  ));
  return config.tiers.map((tierDef, index) => {
    const claimed = progress.sys.known && progress.sys.claimedTiers.has(tierDef.tier);
    const withinMaxLvl = tierDef.tier <= config.maxLvl;
    const levelKnown = progress.sys.level != null;
    const reached = levelKnown ? tierDef.tier <= progress.sys.level : null;
    const levelUnknownBlocked = !levelKnown && index !== firstUnclaimedIndex;
    const claimable = progress.sys.known
      && settings.claimLevelSysReward
      && withinMaxLvl
      && !claimed
      && reached !== false
      && !levelUnknownBlocked;
    return {
      tier: tierDef.tier,
      items: tierDef.items,
      itemsText: describeLevelRewardItems(tierDef.items),
      claimed,
      withinMaxLvl,
      reached,
      claimable,
      reason: !progress.sys.known
        ? "progress-unknown"
        : !withinMaxLvl
          ? "beyond-client-max-lvl"
          : claimed
            ? "already-claimed"
            : reached === false
              ? "level-not-reached"
              : levelUnknownBlocked
                ? "level-unknown-single-tier-only"
                : settings.claimLevelSysReward ? "ready" : "setting-disabled",
    };
  });
}

export function buildRoadEntries(config, progress, settings) {
  return config.nodes.map((node) => {
    const claimed = progress.roadGrow.known && progress.roadGrow.claimedNodeIds.has(node.id);
    const reached = progress.roadGrow.currentLevel == null
      ? null
      : node.level <= progress.roadGrow.currentLevel;
    const claimable = progress.roadGrow.known
      && settings.claimRoadGrowReward
      && !claimed
      && reached === true;
    return {
      id: node.id,
      level: node.level,
      desc: node.desc,
      items: node.items,
      itemsText: describeLevelRewardItems(node.items),
      claimed,
      reached,
      claimable,
      reason: !progress.roadGrow.known
        ? "progress-unknown"
        : claimed
          ? "already-claimed"
          : reached == null
            ? "level-unknown"
            : !reached
              ? "level-not-reached"
              : settings.claimRoadGrowReward ? "ready" : "setting-disabled",
    };
  });
}

export function toSysAction(config, entry) {
  return {
    kind: "levelTaskSys",
    iface: LEVEL_REWARD_IFACES.taskSysLevel,
    args: { classify: config.classify, lvl: entry.tier },
    key: `levelTaskSys:${entry.tier}`,
    tier: entry.tier,
    items: entry.items,
    itemsText: entry.itemsText,
    reason: "level-task-tier-unclaimed",
  };
}

export function toRoadAction(entry) {
  return {
    kind: "roadGrow",
    iface: LEVEL_REWARD_IFACES.roadGrowRecv,
    args: { id: entry.id },
    key: `roadGrow:${entry.id}`,
    tier: entry.level,
    nodeId: entry.id,
    desc: entry.desc,
    items: entry.items,
    itemsText: entry.itemsText,
    reason: "road-grow-node-unclaimed",
  };
}
