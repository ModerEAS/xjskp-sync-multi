import fs from "node:fs";
import { decodeConfigRows, findConfigTable } from "./flower-level-config.mjs";
import { getDefaultStaticConfigPath } from "./static-config-path.mjs";

// 签到三张配置表的解析（只做解码，不做任何动作判定）。
// 完整取证见 runtime/tmp/module-patch/impl-signin.md §1；这里只记字段口径：
//   c_sign 每日档：id=1..60 是"签到第几天"，rewards=[[itemId,count]] 当日签到奖励；
//     id=1..7 额外有 rewards_seven（七日签到，活动 $sevenDayOpen=270001，本工程不做）。
//   c_sign#-1 元数据行：$circleDays=30 / $newEndDay=30 / $circleEndDay=60，
//     $grade=[7,14,21,28] 是累计档天数阈值，$gradeReward 是同下标的奖励。
//   c_signType[type].firstrewardId -> c_signReward[id].reward 是渠道首签，
//     对应 c_open 的 sign_2..sign_8，而它们在 c_open 里 **全部 closed:1** => 拿不到。
//   c_formula.sign_calPatchConsume(n)=min(5n,20) 是**付费补签**的元宝(1)价格。
export const SIGN_TABLE = "c_sign";
export const SIGN_REWARD_TABLE = "c_signReward";
export const SIGN_TYPE_TABLE = "c_signType";
export const SIGN_PATCH_COST_ITEM_ID = 1;

const DEFAULT_STATIC_CONFIG_PATH = getDefaultStaticConfigPath();
const configCache = new Map();

function toNumber(value, fallback = null) {
  if (value == null || value === "") return fallback;
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

// 奖励字段两种形态都要吃得下：c_sign.rewards 是 [[itemId,count], ...] 列表，
// 而 $gradeReward[gradeIdx] 本身就是单个 [itemId,count] 对。写死一种会让累计档奖励变 null。
export function normalizeRewards(rewards) {
  if (!Array.isArray(rewards) || !rewards.length) return [];
  const items = [];
  for (const row of Array.isArray(rewards[0]) ? rewards : [rewards]) {
    if (!Array.isArray(row) || row.length < 2) continue;
    const itemId = toNumber(row[0], null);
    const count = toNumber(row[1], null);
    if (itemId != null && count != null) items.push({ itemId, count });
  }
  return items;
}

// 渠道首签：c_signType[id].firstrewardId -> c_signReward[firstrewardId].reward。
// type 2/4/7/8 是元宝(1,50)，其余是头像框券(1223)；全部需渠道身份 => 只登记不领取。
function buildChannelTiers(raw) {
  const typeTable = findConfigTable(raw, SIGN_TYPE_TABLE);
  const rewardTable = findConfigTable(raw, SIGN_REWARD_TABLE);
  if (!typeTable || !rewardTable) return [];
  const rewards = new Map();
  for (const row of decodeConfigRows(rewardTable, SIGN_REWARD_TABLE)) {
    const id = toNumber(row.id, null);
    if (id != null) rewards.set(id, normalizeRewards(row.reward));
  }
  const tiers = [];
  for (const row of decodeConfigRows(typeTable, SIGN_TYPE_TABLE)) {
    const type = toNumber(row.id, null);
    if (type == null || type < 0) continue;
    const firstRewardId = toNumber(row.firstrewardId, null);
    tiers.push({
      type,
      firstRewardId,
      isCycle: toNumber(row.isCycle, 0) === 1,
      items: firstRewardId == null ? [] : (rewards.get(firstRewardId) || []),
      claimable: false,
      reason: "channel-gated",
    });
  }
  return tiers;
}

function buildGradeTiersConfig(grades, gradeRewards) {
  const tiers = [];
  grades.forEach((dayValue, gradeIdx) => {
    const day = toNumber(dayValue, null);
    if (day == null) return;
    const items = normalizeRewards(gradeRewards[gradeIdx]);
    const first = items[0] || null;
    tiers.push({
      gradeIdx, day, items,
      itemId: first ? first.itemId : null,
      count: first ? first.count : null,
    });
  });
  return tiers;
}

export function emptySignConfig() {
  return {
    available: false, sourcePath: null, dailyTiers: [], gradeTiers: [], channelTiers: [],
    sevenDayTiers: [], sevenDayNotice: [], circleDays: null, newEndDay: null,
    circleEndDay: null, patchCostItemId: SIGN_PATCH_COST_ITEM_ID, patchEnables: false,
  };
}

function buildConfig(raw, sourcePath) {
  const table = findConfigTable(raw, SIGN_TABLE);
  const rows = table ? decodeConfigRows(table, SIGN_TABLE) : [];
  if (!rows.length) return emptySignConfig();
  const dailyTiers = [];
  const sevenDayTiers = [];
  let meta = null;
  for (const row of rows) {
    const id = toNumber(row.id, null);
    if (id == null) continue;
    if (id < 0) { meta = row; continue; }
    const items = normalizeRewards(row.rewards);
    if (items.length) {
      dailyTiers.push({ day: id, itemId: items[0].itemId, count: items[0].count, items });
    }
    const sevenItems = normalizeRewards(row.rewards_seven);
    if (sevenItems.length) sevenDayTiers.push({ day: id, items: sevenItems });
  }
  dailyTiers.sort((a, b) => a.day - b.day);
  return {
    available: true,
    sourcePath: `${sourcePath}: ${SIGN_TABLE}`,
    dailyTiers,
    gradeTiers: buildGradeTiersConfig(
      Array.isArray(meta?.$grade) ? meta.$grade : [],
      Array.isArray(meta?.$gradeReward) ? meta.$gradeReward : [],
    ),
    channelTiers: buildChannelTiers(raw),
    sevenDayTiers,
    sevenDayNotice: sevenDayTiers.map((tier) => ({
      kind: "sevenDaySign", day: tier.day, items: tier.items,
      reason: "activity-or-channel-gated",
    })),
    circleDays: toNumber(meta?.$circleDays, null),
    newEndDay: toNumber(meta?.$newEndDay, null),
    circleEndDay: toNumber(meta?.$circleEndDay, null),
    patchCostItemId: SIGN_PATCH_COST_ITEM_ID,
    patchEnables: false,
  };
}

export function loadSignConfig(configPath = DEFAULT_STATIC_CONFIG_PATH) {
  const key = configPath || DEFAULT_STATIC_CONFIG_PATH;
  if (configCache.has(key)) return configCache.get(key);
  let config;
  try {
    if (!key || !fs.existsSync(key)) throw new Error("config-missing");
    config = buildConfig(JSON.parse(fs.readFileSync(key, "utf8")), key);
  } catch {
    config = emptySignConfig();
  }
  configCache.set(key, config);
  return config;
}

export function getDefaultSignConfigPath() {
  return DEFAULT_STATIC_CONFIG_PATH;
}
