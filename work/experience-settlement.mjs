import fs from "node:fs";
import { getDefaultStaticConfigPath } from "./static-config-path.mjs";
import {
  decodeConfigRows,
  findConfigTable,
  getFlowerAdvanceSkillExt,
} from "./flower-level-config.mjs";
// 邮件附件估算（runtime/tmp/module-patch/impl-mail.md §7）：mail-state.mjs 是纯函数模块，
// 只依赖 static-config-path / flower-level-config，不会反向依赖本文件，无循环依赖。
import {
  EXPERIENCE_ITEM_ID as MAIL_EXPERIENCE_ITEM_ID,
  extractMailList,
  loadMailConfig,
} from "./mail-state.mjs";
// 等级布防模式（protect / follow）的枚举与归一化放在 experience-guard-state.mjs
// （布防状态机所在模块，只依赖 node 内置模块，无环）。这里再导出给账号设置层与 UI 层用。
import {
  DEFAULT_EXPERIENCE_GUARD_MODE,
  EXPERIENCE_GUARD_MODES,
  isValidExperienceGuardMode,
  normalizeExperienceGuardMode,
} from "./experience-guard-state.mjs";

export {
  DEFAULT_EXPERIENCE_GUARD_MODE,
  EXPERIENCE_GUARD_MODES,
  isValidExperienceGuardMode,
  normalizeExperienceGuardMode,
};

const EXPERIENCE_ITEM_ID = 2;
const ORDER_EXPERIENCE_SKILL_TYPE = 2;
const configCache = new Map();

export const NOBLE_SESSION_STATE_FIELD = "$nobleState";
export const NOBLE_SESSION_STATES = Object.freeze({
  UNKNOWN: "unknown",
  KNOWN_NONE: "known-none",
  KNOWN_CARD_MAP: "known-card-map",
});
const NOBLE_SESSION_STATE_VALUES = new Set(Object.values(NOBLE_SESSION_STATES));

export const DEFAULT_EXPERIENCE_GUARD_THRESHOLD_PERCENT = 0.5;
export const MIN_EXPERIENCE_GUARD_THRESHOLD_PERCENT = 0;
export const EXPERIENCE_GUARD_REMAINING_RATE =
  DEFAULT_EXPERIENCE_GUARD_THRESHOLD_PERCENT / 100;

export const DEFAULT_TEAM_ORDER_GUARD_MULTIPLIER = 2;
export const MIN_TEAM_ORDER_GUARD_MULTIPLIER = 0;
export const MAX_TEAM_ORDER_GUARD_MULTIPLIER = 10;

export function isValidTeamOrderGuardMultiplier(value) {
  if (
    typeof value !== "number"
    || !Number.isFinite(value)
    || value < MIN_TEAM_ORDER_GUARD_MULTIPLIER
    || value > MAX_TEAM_ORDER_GUARD_MULTIPLIER
  ) {
    return false;
  }
  const scaled = value * 100;
  const tolerance = Number.EPSILON * Math.max(1, Math.abs(scaled)) * 4;
  return Number.isFinite(scaled)
    && Math.abs(scaled - Math.round(scaled)) <= tolerance;
}

export function isValidExperienceGuardThresholdPercent(value) {
  if (
    typeof value !== "number"
    || !Number.isFinite(value)
    || value < MIN_EXPERIENCE_GUARD_THRESHOLD_PERCENT
  ) {
    return false;
  }
  const scaled = value * 100;
  const tolerance = Number.EPSILON * Math.max(1, Math.abs(scaled)) * 4;
  return Number.isFinite(scaled)
    && Math.abs(scaled - Math.round(scaled)) <= tolerance;
}

function assertExperienceGuardThresholdPercent(value) {
  if (isValidExperienceGuardThresholdPercent(value)) return;
  const error = new RangeError("Invalid experience guard threshold percent");
  error.code = "INVALID_EXPERIENCE_GUARD_THRESHOLD_PERCENT";
  throw error;
}

export function calculateExperienceGuardThreshold(
  requiredExp,
  thresholdPercent = DEFAULT_EXPERIENCE_GUARD_THRESHOLD_PERCENT,
) {
  assertExperienceGuardThresholdPercent(thresholdPercent);
  const required = Number(requiredExp);
  if (!Number.isFinite(required) || required <= 0) {
    return {
      thresholdPercent,
      thresholdRemainingExp: null,
      protectionLimitExp: null,
    };
  }
  const thresholdRemainingExp = Math.ceil(
    required * (thresholdPercent / 100),
  );
  return {
    thresholdPercent,
    thresholdRemainingExp,
    protectionLimitExp: required - thresholdRemainingExp,
  };
}

// 账号设置 experienceGuardMode 与阈值的关系：
//   - protect：阈值取账号设置（默认 0.5，行为与旧版本一致）；
//   - follow ：阈值**强制按 0 处理**（不受 experienceGuardThresholdPercent 影响），
//     否则升级前仍会被 0.5% 保护线卡住，等于没放宽。
export function resolveExperienceGuardThresholdPercent(mode, configuredPercent) {
  if (normalizeExperienceGuardMode(mode) === EXPERIENCE_GUARD_MODES.FOLLOW) return 0;
  return isValidExperienceGuardThresholdPercent(configuredPercent)
    ? configuredPercent
    : DEFAULT_EXPERIENCE_GUARD_THRESHOLD_PERCENT;
}

// 等级布防层是否启用：
//   - protect 模式沿用现状：阈值 0 = 整层布防关闭（enabled:false）；
//   - follow 模式阈值恒为 0，但「等级上限熔断 / 自动跟进」这层安全阀必须继续生效，
//     所以不能用 thresholdPercent > 0 判断，必须走这个函数。
export function isExperienceGuardActive(mode, thresholdPercent) {
  if (normalizeExperienceGuardMode(mode) === EXPERIENCE_GUARD_MODES.FOLLOW) return true;
  return isValidExperienceGuardThresholdPercent(thresholdPercent)
    && thresholdPercent > 0;
}

export const DIRECT_EXPERIENCE_IFACES = new Set([
  "gs.usrLand.harvest",
  "gs.usrLand.harvestOneKey",
  "gs.orderFlower.finishOrder",
  "gs.orderFlower.finishSatinOrder",
  "gs.orderFlower.finishDecorateOrder",
  "gs.orderCustomer.finishOrder",
  "gs.orderPalace.finishOrder",
  "gs.orderTeam.recvRwd",
]);

export const CONDITIONAL_EXPERIENCE_IFACES = new Set([
  "gs.taskMain.recv",
  "gs.taskDly.recv",
  "gs.taskDly.recvBox",
  "gs.actCyclicNote.recvTaskRwd",
  "gs.actCyclicStory.recvOrderRwd",
  // 邮件附件领取（runtime/tmp/module-patch/impl-mail.md §7）：
  // - 经验就是道具 id 2（c_item#2 name="经验"），邮件附件 IMail.items=[[itemId,count]] 里可能带它；
  // - 本地 c_rwd 152 行邮件分组里含 [2,*] 的 = 0 行，但服务端运行期 IMailTmp.items / IMailAll.items
  //   允许任意 itemId，本地包证否不了线上当时的附件；
  // - 因此不能归 none（会绕过经验保护直接结算，单封元宝上限 7200），也不能归 unknown
  //   （经验保护 fail-closed 会永久跳过整个邮件功能）。归「有经验需估算」：逐封按 items 估上界，
  //   交给等级布防闸；估算实现见 work/mail-state.mjs estimateMailExperience。
  "gs.mail.pick",
  "gs.mail.pickOneKey",
]);

// Kept as a compatibility export for callers that inspect the old contract.
// Team-order admission/submission are state-machine requests, not experience
// settlement points; only recvRwd is a direct experience reward interface.
export const PENDING_EXPERIENCE_IFACES = new Set();

export const NO_DIRECT_EXPERIENCE_IFACES = new Set([
  "gs.index.login",
  "gs.usr.lazySync",
  "gs.usr.heartTick",
  "gs.usrLand.refresh",
  "gs.usrLand.plant",
  "gs.usrLand.plantBatch",
  "gs.usrLand.water",
  "gs.usrLand.waterBatch",
  "gs.usrLand.speedUpFree",
  "gs.orderFlower.enter",
  "gs.orderCustomer.genOrder",
  "gs.orderCustomer.rejectOrder",
  "gs.flowerArt.makeFlowerArt",
  "gs.orderPalace.enter",
  "gs.orderPalace.refreshOrder",
  "gs.orderTeam.takeOrder",
  "gs.orderTeam.takeStoredOrder",
  "gs.orderTeam.refreshOrder",
  "gs.orderTeam.storeOrder",
  "gs.orderTeam.submitOrder",
  "gs.flowerRack.sell",
  "gs.flowerRack.sellOneKey",
  "gs.flowerRack.recvSellMoney",
  "gs.flowerRack.recvOneKey",
  "gs.fml.enter",
  "gs.fmlLand.harvest",
  "gs.fmlLand.harvestAll",
  "gs.freeWater.recv",
  "gs.shopCultivate.enter",
  "gs.shopCultivate.refresh",
  "gs.shopCultivate.buy",
  "gs.shopCultivate.buyOneKey",
  "gs.cultivate.upgrade",
  "gs.pearl.recvDailyFree",
  "gs.pearl.getRecommendList",
  "gs.pearl.getHireStateByUids",
  "gs.pearl.refresh",
  "gs.pearlPlace.hire",
  "gs.pearlPlace.recv",
  "gs.pearlPlace.recvOneKey",
  "gs.waterwheel.enter",
  "gs.waterwheel.recv",
  "gs.taskDly.enter",
  "gs.benefitBox.draw",
  // 居民订单里程碑：c_orderRwd 每档发 1 种 × 2 个农场道具（杀虫剂/肥料等 c_item 14xx），不含经验道具(2)。
  "gs.orderFlower.recvOrderRwd",
  // 注意：gs.usr.share 是通用分享接口（c_share 有 53 个 shareId 共用），不能在这里整体
  // 登记为无经验接口；视频单（c_orderFlower.$videoOrderRwd/Rwd2/Rwd3 只发元宝/绸缎/建材）
  // 的无经验归类由 dryrun 的 classifyAutomationExperienceInterface 局部覆盖。
  "gs.actCyclicNote.enter",
  "gs.actCyclicStory.enter",
  // 到达型等级奖励补领（docs/specs/2026-12-08-level-paid-reward §10.2 方案 C1）：
  // - gs.taskSys.<方法名> 只发 c_task_sys_lvl 的 rwdO 列：旧版 fe15e 是元宝(1) 10/20/30/100，
  //   新版 522.0.14 改成金币(11) 同额，两版都**没有经验道具(2)**；
  // - gs.roadGrow.recv 只发 c_task_roadGrow.rewards：元宝(1)×10 或随机土壤(956)×2，同样无经验。
  // 这两条都是「到达即可领」的一次性奖励，不属于经验结算点；不显式归类会被判成
  // 「经验上界未知」而永久跳过（经验保护 fail-closed）。配置表若变更，由
  // experience-settlement.test.mjs 与 level-reward-state.test.mjs 的配置断言兜底。
  "gs.taskSys.recvLvlRwd",
  "gs.roadGrow.recv",
  // ── 花艺三线达档领取（work/collection-state.mjs，c_flowerCollect type=11/12/13）──
  // 三型各 53 行、其中 52 行有奖；实解奖励道具集合 =
  // {1 元宝, 7 水滴, 11 金币, 1001 加速卡, 7002..7009/7053..7055 花农称号,
  //  7021..7028/7056..7058 收藏称号, 7041..7048/7059/7060/7147 花艺称号}，不含经验道具(2)。
  // 服务端账本型到达奖励，奖励内容 100% 由本地配置表决定，不存在邮件那种动态 items 通道，
  // 故归 none（不是 conditional）：唯一不确定性是「何时到档」，不影响经验口径。
  // 漏归类会被经验保护判 unknown => 永久跳过，且把阈值调到 0 也救不回来。
  "gs.collectRwd.recv",
  // ── 周活跃任务 + 成长之路宝箱（work/task-extra-state.mjs）──
  // gs.taskWeek.recv：c_task_week 5 行 rewards = 元宝(1) + 水滴(7)/雇佣书(1003)/加速卡(1001)/花坊币(1002)；
  // gs.roadGrow.recvBox：c_task_roadGrow.$gradeReward = 金币(11)/VIP特权卡(1008)/粉红木槿花(21282)。
  // 两表合计 14 条奖励条目，item 2 命中 0 条（实解自当前激活配置表）。
  "gs.taskWeek.recv",
  "gs.roadGrow.recvBox",
  // ── 每日签到 + 累计签到档（work/sign-state.mjs / work/sign-claim.mjs）──
  // 归类 none 的双重证据：
  //   ① 实解 c_sign（61 行）/ c_signReward（19 行）/ c_signType（9 行）全部奖励字段，
  //      道具 id 只有 {1 元宝, 7 水滴, 11 金币, 957 随机土壤, 1001 加速卡, 1002 花坊币,
  //      1223 头像框券, 1401~1436 花材, 21281}，不含经验道具(2)；
  //      work/sign-config.test.mjs 用断言钉死了这个道具 id 集合（官方改表必红）。
  //   ② 客户端签到成功回调 _afterSignNetCb（game.js@3757480）只刷新 UI 与红点，
  //      没有经验弹窗/经验结算路径。
  // signType.enter / signType.recv / sign_seven 只登记、不发送（渠道/活动期门槛），
  // 一并归类，避免未来接线时漏判。
  "gs.sign.enterSign",
  "gs.sign.sign",
  "gs.sign.recvGradeRwd",
  "gs.sign.sign_seven",
  "gs.signType.enter",
  "gs.signType.recv",
]);

export function classifyExperienceInterface(iface) {
  const key = String(iface || "");
  if (DIRECT_EXPERIENCE_IFACES.has(key)) return { kind: "direct", iface: key };
  if (PENDING_EXPERIENCE_IFACES.has(key)) return { kind: "pending", iface: key };
  if (CONDITIONAL_EXPERIENCE_IFACES.has(key)) return { kind: "conditional", iface: key };
  if (NO_DIRECT_EXPERIENCE_IFACES.has(key)) return { kind: "none", iface: key };
  return { kind: "unknown", iface: key };
}

function toFiniteNumber(value, fallback = null) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function toPositiveInteger(value, fallback = null) {
  const number = toFiniteNumber(value, fallback);
  return number != null && number > 0 ? Math.floor(number) : fallback;
}

function itemAmount(source, itemId = EXPERIENCE_ITEM_ID) {
  if (Array.isArray(source)) {
    if (
      source.length >= 2
      && !Array.isArray(source[0])
      && (typeof source[0] !== "object" || source[0] == null)
    ) {
      return Number(source[0]) === Number(itemId)
        ? toFiniteNumber(source[1], 0)
        : 0;
    }
    return source.reduce((total, entry) => total + itemAmount(entry, itemId), 0);
  }
  if (!source || typeof source !== "object") return 0;
  return toFiniteNumber(source[itemId] ?? source[String(itemId)], 0);
}

function hasItemAmount(source, itemId = EXPERIENCE_ITEM_ID) {
  if (Array.isArray(source)) {
    if (
      source.length >= 2
      && !Array.isArray(source[0])
      && (typeof source[0] !== "object" || source[0] == null)
    ) {
      return Number(source[0]) === Number(itemId);
    }
    return source.some((entry) => hasItemAmount(entry, itemId));
  }
  if (!source || typeof source !== "object") return false;
  return Object.hasOwn(source, itemId) || Object.hasOwn(source, String(itemId));
}

function requiredTable(raw, name, reasons) {
  const table = findConfigTable(raw, name);
  if (!table) {
    reasons.push(`missing-table:${name}`);
    return [];
  }
  try {
    const rows = decodeConfigRows(table, name);
    if (!rows.length) reasons.push(`empty-table:${name}`);
    return rows;
  } catch (error) {
    reasons.push(`decode-failed:${name}:${error?.message || String(error)}`);
    return [];
  }
}

function mapByNumericId(rows, mapper) {
  return new Map(
    rows
      .map((row) => {
        const id = toFiniteNumber(row?.id, null);
        return id == null ? null : [id, mapper(row, id)];
      })
      .filter(Boolean),
  );
}

function buildConfig(filePath, raw) {
  const reasons = [];
  const flowerRows = requiredTable(raw, "c_flower", reasons);
  const flowerLevelRows = requiredTable(raw, "c_flowerLvl", reasons);
  const flowerLevelCfgRows = requiredTable(raw, "c_flowerLvlCfg", reasons);
  const flowerArtRows = requiredTable(raw, "c_flowerArt", reasons);
  const monthCardRows = requiredTable(raw, "c_monthCard", reasons);
  const teamOrderRows = requiredTable(raw, "c_orderTeam", reasons);
  const mainTaskRows = requiredTable(raw, "c_task_main", reasons);
  const cyclicNoteRows = requiredTable(raw, "c_actCyclicNote", reasons);
  const cyclicStoryRows = requiredTable(raw, "c_actCyclicStory", reasons);
  const advanceSkillRows = requiredTable(raw, "c_flowerAdvanceSkill", reasons);
  const fashionSuitRows = requiredTable(raw, "c_fashionSuit", reasons);

  const monthCardGlobals = monthCardRows.find((row) => Number(row.id) === -1) || null;
  const teamOrderGlobals = teamOrderRows.find((row) => Number(row.id) === -1) || null;
  if (!monthCardGlobals || toFiniteNumber(monthCardGlobals.$expAdd, null) == null) {
    reasons.push("missing-field:c_monthCard.$expAdd");
  }
  if (!teamOrderGlobals || itemAmount(teamOrderGlobals.$orderRwdBase) <= 0) {
    reasons.push("missing-field:c_orderTeam.$orderRwdBase[2]");
  }

  const flowers = mapByNumericId(flowerRows, (row, id) => ({
    id,
    experience: toFiniteNumber(row.exp, null),
  }));
  const flowerLevelExact = new Map(
    flowerLevelRows
      .map((row) => {
        const id = String(row?.id ?? "");
        return id
          ? [id, {
              id,
              harvestExp: toFiniteNumber(row.harvestExp, null),
            }]
          : null;
      })
      .filter(Boolean),
  );
  const flowerLevelCfg = mapByNumericId(flowerLevelCfgRows, (row, id) => ({
    id,
    harvestExp: toFiniteNumber(row.harvestExp, null),
  }));
  const flowerArts = mapByNumericId(flowerArtRows, (row, id) => ({
    id,
    experiencePrice: itemAmount(row.cPrice),
    experiencePriceKnown: hasItemAmount(row.cPrice),
    flowerIds: Array.isArray(row.flowers)
      ? row.flowers.map((value) => toPositiveInteger(value)).filter(Boolean)
      : [],
  }));
  const mainTasks = mapByNumericId(mainTaskRows, (row, id) => ({
    id,
    experienceReward: itemAmount(row.rewards),
  }));
  const cyclicNotes = mapByNumericId(cyclicNoteRows, (row, id) => ({
    id,
    experienceReward: itemAmount(row.reward),
  }));
  const cyclicStoryGlobals = cyclicStoryRows.find((row) => Number(row.id) === -1) || null;
  const cyclicStories = mapByNumericId(
    cyclicStoryRows.filter((row) => Number(row.id) > 0),
    (row, id) => ({
      id,
      cost: toFiniteNumber(row.cost, null),
    }),
  );
  const cyclicStoryExpOrderMax = toFiniteNumber(cyclicStoryGlobals?.$expValueMax, null);
  const cyclicStoryExpValueRaw = toFiniteNumber(cyclicStoryGlobals?.$expValue, null);
  if (cyclicStoryExpOrderMax == null || cyclicStoryExpValueRaw == null) {
    reasons.push("missing-field:c_actCyclicStory.$expValueMax/$expValue");
  }
  const teamOrders = mapByNumericId(
    teamOrderRows.filter((row) => Number(row.id) > 0),
    (row, id) => ({
      id,
      magnification: toFiniteNumber(row.magnification, null),
    }),
  );
  const flowerAdvanceSkillById = new Map(
    advanceSkillRows
      .map((row) => [String(row.id), row]),
  );
  const fashionSuits = mapByNumericId(fashionSuitRows, (row, id) => ({
    id,
    unitIds: Array.isArray(row.unitId)
      ? row.unitId.map((value) => toPositiveInteger(value)).filter(Boolean)
      : [],
    triggerAttributeId: toPositiveInteger(row.attrExt?.[0]?.[0]),
    triggerLimit: toPositiveInteger(row.attrExt?.[0]?.[1]),
    experienceAdd: toFiniteNumber(row.specialValue?.[0], null) == null
      ? null
      : toFiniteNumber(row.specialValue[0], 0) / 10_000,
  }));

  for (const [name, map, field] of [
    ["c_flower", flowers, "experience"],
    ["c_flowerLvlCfg", flowerLevelCfg, "harvestExp"],
    ["c_flowerArt", flowerArts, "experiencePrice"],
  ]) {
    if (![...map.values()].some((row) => toFiniteNumber(row[field], null) != null)) {
      reasons.push(`missing-experience-field:${name}.${field}`);
    }
  }

  // The local static config can lag the server: orders may reference flowers that
  // only exist in a newer c_flower. `c_item` ships those ids earlier (with a
  // placeholder name), so its colour grade gives a data-derived per-flower
  // experience ceiling instead of an unanswerable "unknown".
  const itemColorById = new Map();
  try {
    const itemTable = findConfigTable(raw, "c_item");
    if (itemTable) {
      for (const row of decodeConfigRows(itemTable, "c_item")) {
        const id = toFiniteNumber(row?.id, null);
        const color = toFiniteNumber(row?.color, null);
        if (id != null && color != null) itemColorById.set(id, color);
      }
    }
  } catch {
    // Optional table: the ceiling simply falls back to the global maximum.
  }
  const flowerExpCeilingByColor = new Map();
  let maxFlowerExperience = 0;
  for (const flower of flowers.values()) {
    const exp = toFiniteNumber(flower.experience, null);
    if (exp == null || exp <= 0) continue;
    if (exp > maxFlowerExperience) maxFlowerExperience = exp;
    const color = itemColorById.get(flower.id);
    if (color == null) continue;
    if (exp > (flowerExpCeilingByColor.get(color) || 0)) {
      flowerExpCeilingByColor.set(color, exp);
    }
  }

  return {
    compatible: reasons.length === 0,
    reasons,
    sourcePath: filePath,
    monthCardExpAdd: toFiniteNumber(monthCardGlobals?.$expAdd, 0) / 10_000,
    flowers,
    flowerExpCeilingByColor,
    maxFlowerExperience,
    itemColorById,
    flowerLevelExact,
    flowerLevelCfg,
    flowerArts,
    mainTasks,
    cyclicNotes,
    cyclicStories,
    cyclicStory: {
      expOrderMax: cyclicStoryExpOrderMax,
      expValue: cyclicStoryExpValueRaw == null ? null : cyclicStoryExpValueRaw / 10_000,
    },
    flowerAdvanceSkillById,
    fashionSuits,
    teamOrder: {
      rewardBaseExperience: itemAmount(teamOrderGlobals?.$orderRwdBase),
      orders: teamOrders,
    },
  };
}

export function loadExperienceSettlementConfig(filePath = getDefaultStaticConfigPath()) {
  const cacheKey = String(filePath);
  if (configCache.has(cacheKey)) return configCache.get(cacheKey);
  try {
    const raw = JSON.parse(fs.readFileSync(filePath, "utf8"));
    const config = buildConfig(filePath, raw);
    configCache.set(cacheKey, config);
    return config;
  } catch (error) {
    const config = {
      compatible: false,
      reasons: [`config-read-failed:${error?.message || String(error)}`],
      sourcePath: filePath,
      monthCardExpAdd: 0,
      flowers: new Map(),
      flowerLevelExact: new Map(),
      flowerLevelCfg: new Map(),
      flowerArts: new Map(),
      mainTasks: new Map(),
      cyclicNotes: new Map(),
      cyclicStories: new Map(),
      cyclicStory: {
        expOrderMax: null,
        expValue: null,
      },
      flowerAdvanceSkillById: new Map(),
      fashionSuits: new Map(),
      teamOrder: {
        rewardBaseExperience: null,
        orders: new Map(),
      },
    };
    configCache.set(cacheKey, config);
    return config;
  }
}

function unknown(source, details = {}, extra = {}) {
  return {
    known: false,
    minExp: null,
    maxExp: null,
    source,
    details,
    ...extra,
  };
}

function known(value, source, details = {}) {
  const amount = Math.max(0, Math.round(Number(value) || 0));
  return {
    known: true,
    minExp: amount,
    maxExp: amount,
    source,
    details,
  };
}

function isObjectRecord(value) {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function nobleStateFromCardMap(cardMap) {
  if (!isObjectRecord(cardMap)) return NOBLE_SESSION_STATES.UNKNOWN;
  return Object.keys(cardMap).length > 0
    ? NOBLE_SESSION_STATES.KNOWN_CARD_MAP
    : NOBLE_SESSION_STATES.KNOWN_NONE;
}

export function getNobleSessionState(syncValue) {
  const stored = syncValue?.[NOBLE_SESSION_STATE_FIELD];
  if (NOBLE_SESSION_STATE_VALUES.has(stored)) return stored;
  return nobleStateFromCardMap(syncValue?.rchgTot?.cardMap);
}

export function markNobleSessionState(syncValue, { authoritativeComplete = false } = {}) {
  if (!isObjectRecord(syncValue)) return syncValue;
  const cardMap = syncValue?.rchgTot?.cardMap;
  const state = isObjectRecord(cardMap)
    ? nobleStateFromCardMap(cardMap)
    : authoritativeComplete
      ? NOBLE_SESSION_STATES.KNOWN_NONE
      : NOBLE_SESSION_STATES.UNKNOWN;
  return {
    ...syncValue,
    [NOBLE_SESSION_STATE_FIELD]: state,
  };
}

export function mergeNobleSessionState(base, update, { authoritativeComplete = false } = {}) {
  const explicit = update?.[NOBLE_SESSION_STATE_FIELD];
  if (explicit && explicit !== NOBLE_SESSION_STATES.UNKNOWN && NOBLE_SESSION_STATE_VALUES.has(explicit)) {
    return explicit;
  }
  const updateCardMap = update?.rchgTot?.cardMap;
  if (isObjectRecord(updateCardMap)) return nobleStateFromCardMap(updateCardMap);
  if (authoritativeComplete) return NOBLE_SESSION_STATES.KNOWN_NONE;
  return getNobleSessionState(base);
}

export function mergeNobleSessionFields(base, update, target = { ...(base || {}) }) {
  const out = target;
  if (base?.rchgTot || update?.rchgTot) {
    const baseRecharge = base?.rchgTot && typeof base.rchgTot === "object"
      ? base.rchgTot
      : {};
    const updateRecharge = update?.rchgTot && typeof update.rchgTot === "object"
      ? update.rchgTot
      : {};
    const mergedRecharge = { ...baseRecharge, ...updateRecharge };
    if (!Object.hasOwn(updateRecharge, "cardMap") && Object.hasOwn(baseRecharge, "cardMap")) {
      if (
        update?.[NOBLE_SESSION_STATE_FIELD] === NOBLE_SESSION_STATES.KNOWN_NONE
        || getNobleSessionState(base) === NOBLE_SESSION_STATES.KNOWN_NONE
      ) {
        delete mergedRecharge.cardMap;
      } else {
        mergedRecharge.cardMap = baseRecharge.cardMap;
      }
    }
    out.rchgTot = mergedRecharge;
  }
  const nobleState = mergeNobleSessionState(base, update);
  if (
    nobleState !== NOBLE_SESSION_STATES.UNKNOWN
    || Object.hasOwn(base || {}, NOBLE_SESSION_STATE_FIELD)
    || Object.hasOwn(update || {}, NOBLE_SESSION_STATE_FIELD)
  ) {
    out[NOBLE_SESSION_STATE_FIELD] = nobleState;
  }
  return out;
}

function getNobleExperienceAdd(syncValue, config, nowMs = Date.now()) {
  const state = getNobleSessionState(syncValue);
  if (state === NOBLE_SESSION_STATES.KNOWN_NONE) return 0;
  const cardMap = syncValue?.rchgTot?.cardMap;
  const card = cardMap?.[1]
    ?? cardMap?.["1"]
    ?? null;
  if (!card) return 0;
  const invalidTime = card.invalidTime;
  let invalidTimeMs = null;
  if (typeof invalidTime === "number" && Number.isFinite(invalidTime)) {
    invalidTimeMs = Math.abs(invalidTime) >= 1_000_000_000 && Math.abs(invalidTime) < 100_000_000_000
      ? invalidTime * 1000
      : invalidTime;
  } else if (invalidTime != null) {
    const parsed = Date.parse(invalidTime);
    invalidTimeMs = Number.isFinite(parsed) ? parsed : null;
  }
  const active = card.isMain === true
    || card.isMain === 1
    || (invalidTimeMs != null && invalidTimeMs > nowMs);
  return active ? toFiniteNumber(config?.monthCardExpAdd, 0) : 0;
}

function hasKnownNobleState(syncValue) {
  const state = getNobleSessionState(syncValue);
  if (state === NOBLE_SESSION_STATES.KNOWN_NONE) return true;
  return state === NOBLE_SESSION_STATES.KNOWN_CARD_MAP
    && isObjectRecord(syncValue?.rchgTot?.cardMap);
}

function getCultivate(syncValue, flowerId) {
  return syncValue?.cultivateTot?.cultivateMap?.[flowerId]
    ?? syncValue?.cultivateTot?.cultivateMap?.[String(flowerId)]
    ?? null;
}

function getFlowerSkillValue(syncValue, flowerId, config) {
  const cultivate = getCultivate(syncValue, flowerId);
  if (!cultivate) return 0;
  const skill = getFlowerAdvanceSkillExt(cultivate, {
    flowerAdvanceSkillById: config.flowerAdvanceSkillById,
  });
  return Math.max(0, toFiniteNumber(skill.effects?.[ORDER_EXPERIENCE_SKILL_TYPE], 0));
}

function normalizeFlowerRequirements(flowers) {
  if (!Array.isArray(flowers)) return [];
  return flowers
    .map((entry) => {
      if (Array.isArray(entry)) {
        return {
          flowerId: toPositiveInteger(entry[0]),
          count: toPositiveInteger(entry[1]),
        };
      }
      if (entry && typeof entry === "object") {
        return {
          flowerId: toPositiveInteger(entry.flowerId ?? entry.itemId ?? entry.id),
          count: toPositiveInteger(entry.num ?? entry.count ?? entry.need),
        };
      }
      return null;
    })
    .filter((entry) => entry?.flowerId && entry?.count);
}

function getOrderFlowerRoot(syncValue) {
  return syncValue?.orderFlowerTot?.orderFlower
    ?? syncValue?.orderFlower
    ?? null;
}

function findOrdinaryResidentOrder(syncValue, boxId) {
  const orderMap = getOrderFlowerRoot(syncValue)?.orderMap;
  if (!orderMap || boxId == null) return null;
  if (Array.isArray(orderMap)) {
    return orderMap.find((row, index) => (
      Number(row?.boxId ?? row?.box ?? row?.id ?? index) === Number(boxId)
    )) || null;
  }
  return orderMap[boxId] ?? orderMap[String(boxId)] ?? null;
}

function calOrderExp(base, skill, noble) {
  return Math.max(Math.round(base * skill * 1.68 / (1 + noble)), 1);
}

function calOrderFlowerExp(base, skill, noble) {
  return Math.max(Math.round(base * skill / (1 + noble)), 1);
}

export const UNKNOWN_FLOWER_EXP_FACTOR_DEFAULT = 2;

function getUnknownFlowerExpFactor() {
  const raw = Number(process.env.RESIDENT_ORDER_UNKNOWN_FLOWER_EXP_FACTOR);
  if (!Number.isFinite(raw) || raw < 1) return UNKNOWN_FLOWER_EXP_FACTOR_DEFAULT;
  return raw;
}

/**
 * Upper bound for a flower whose `c_flower` row is not in the local package.
 * The bound is derived from shipped data (max experience of already-known
 * flowers of the same `c_item` colour grade) times a safety factor, so the
 * result can only make the experience guard more cautious, never less.
 */
function getUnknownFlowerExpCeiling(flowerId, config) {
  const color = config?.itemColorById?.get(flowerId) ?? null;
  const byColor = color == null ? null : (config?.flowerExpCeilingByColor?.get(color) ?? null);
  // `toFiniteNumber(null)` is 0, which would silently beat the global fallback,
  // so test the colour ceiling explicitly before falling back.
  const colorCeiling = Number.isFinite(byColor) && byColor > 0 ? byColor : null;
  const globalCeiling = Number.isFinite(config?.maxFlowerExperience) && config.maxFlowerExperience > 0
    ? config.maxFlowerExperience
    : null;
  const base = colorCeiling ?? globalCeiling;
  if (base == null) {
    return { ceiling: null, basis: "no-known-flower-experience", color, baseExp: null };
  }
  return {
    ceiling: Math.round(base * getUnknownFlowerExpFactor()),
    basis: colorCeiling == null ? "global-max-flower-experience" : `color-${color}-max-flower-experience`,
    color,
    baseExp: base,
  };
}

function estimateResidentOrder(iface, arg, syncValue, config, nowMs) {
  const orderRoot = getOrderFlowerRoot(syncValue);
  const flowerSkillApplied = true;
  const order = iface === "gs.orderFlower.finishOrder"
    ? findOrdinaryResidentOrder(syncValue, arg?.boxId)
    : iface === "gs.orderFlower.finishSatinOrder"
      ? orderRoot?.orderSatin
      : orderRoot?.orderDecorate;
  const requirements = normalizeFlowerRequirements(order?.flowers);
  if (!order || !requirements.length) {
    return unknown("resident-order-missing", { iface, boxId: arg?.boxId ?? null });
  }
  const nobleAdd = getNobleExperienceAdd(syncValue, config, nowMs);
  let minSubtotal = 0;
  let maxSubtotal = 0;
  const rows = [];
  const unknownFlowers = [];
  for (const requirement of requirements) {
    const flower = config.flowers.get(requirement.flowerId);
    const baseExp = toFiniteNumber(flower?.experience, null);
    const skillValue = getFlowerSkillValue(syncValue, requirement.flowerId, config);
    if (baseExp == null) {
      const bound = getUnknownFlowerExpCeiling(requirement.flowerId, config);
      if (bound.ceiling == null) {
        return unknown("resident-order-flower-config-missing", {
          iface,
          flowerId: requirement.flowerId,
        });
      }
      maxSubtotal += bound.ceiling * requirement.count;
      unknownFlowers.push({
        flowerId: requirement.flowerId,
        count: requirement.count,
        ...bound,
      });
      rows.push({
        flowerId: requirement.flowerId,
        count: requirement.count,
        baseExp: null,
        skillValue,
        skillExp: 0,
        expCeiling: bound.ceiling,
        expCeilingBasis: bound.basis,
        experienceEstimated: true,
      });
      continue;
    }
    const skillExp = flowerSkillApplied && skillValue > 0
      ? calOrderFlowerExp(baseExp, skillValue, nobleAdd)
      : 0;
    const contribution = (baseExp + skillExp) * requirement.count;
    minSubtotal += contribution;
    maxSubtotal += contribution;
    rows.push({
      flowerId: requirement.flowerId,
      count: requirement.count,
      baseExp,
      skillValue,
      skillExp,
      experienceEstimated: false,
    });
  }
  const minExp = Math.round(minSubtotal * (1 + nobleAdd));
  const maxExp = Math.round(maxSubtotal * (1 + nobleAdd));
  const partial = unknownFlowers.length > 0;
  return {
    known: true,
    minExp,
    maxExp,
    source: partial ? "resident-order-config-partial" : "resident-order-config",
    details: {
      iface,
      nobleAdd,
      flowerSkillApplied,
      rows,
      unknownFlowers,
      unknownFlowerCount: unknownFlowers.length,
      ...(partial
        ? {
            basis: "same-grade-known-flower-experience-ceiling",
            factor: getUnknownFlowerExpFactor(),
          }
        : {}),
    },
  };
}

function findCustomerOrder(syncValue, npcId) {
  const orderMap = syncValue?.orderCustomerTot?.orderCustomer?.orderMap
    ?? syncValue?.orderCustomer?.orderMap
    ?? null;
  if (!orderMap) return null;
  if (Array.isArray(orderMap)) {
    return orderMap.find((row, index) => (
      Number(row?.npcId ?? row?.id ?? index) === Number(npcId)
    )) || null;
  }
  return orderMap[npcId] ?? orderMap[String(npcId)] ?? null;
}

function estimateCustomerOrder(arg, syncValue, config, nowMs) {
  const order = findCustomerOrder(syncValue, arg?.npcId);
  const artId = toPositiveInteger(order?.artId);
  const quantity = toPositiveInteger(order?.num, 1);
  const art = config.flowerArts.get(artId);
  const baseExp = toFiniteNumber(art?.experiencePrice, null);
  const priceKnown = art?.experiencePriceKnown ?? baseExp != null;
  if (!order || !artId || baseExp == null || !quantity || priceKnown !== true) {
    return unknown("customer-order-config-missing", {
      npcId: arg?.npcId ?? null,
      artId: artId ?? null,
    });
  }
  if (!hasKnownNobleState(syncValue)) {
    return unknown("customer-order-noble-state-unknown", {
      npcId: arg?.npcId ?? null,
      artId,
    });
  }
  const nobleAdd = getNobleExperienceAdd(syncValue, config, nowMs);
  let skillValue = 0;
  let skillExp = 0;
  const skillRows = [];
  for (const flowerId of art.flowerIds || []) {
    const flower = config.flowers.get(flowerId);
    const flowerBaseExp = toFiniteNumber(flower?.experience, null);
    if (flowerBaseExp == null) {
      return unknown("customer-order-flower-config-missing", {
        npcId: arg?.npcId ?? null,
        artId,
        flowerId,
      });
    }
    const flowerSkillValue = getFlowerSkillValue(syncValue, flowerId, config);
    const flowerSkillExp = flowerSkillValue > 0
      ? calOrderExp(flowerBaseExp, flowerSkillValue, nobleAdd)
      : 0;
    skillValue += flowerSkillValue;
    skillExp += flowerSkillExp;
    skillRows.push({
      flowerId,
      baseExp: flowerBaseExp,
      skillValue: flowerSkillValue,
      skillType: ORDER_EXPERIENCE_SKILL_TYPE,
      skillExp: flowerSkillExp,
    });
  }
  const total = Math.round((baseExp + skillExp) * quantity);
  return known(total, "customer-order-config", {
    npcId: arg?.npcId ?? null,
    artId,
    quantity,
    cPriceItemId: EXPERIENCE_ITEM_ID,
    baseExp,
    skillValue,
    skillExp,
    skillRows,
    nobleAdd,
  });
}

function findPalaceOrder(syncValue, arg = {}) {
  const root = syncValue?.orderPalaceTot?.orderPalace
    ?? syncValue?.orderPalace
    ?? null;
  if (
    root
    && typeof root === "object"
    && (root.flowerId != null || root.flwId != null || root.itemId != null)
  ) {
    return root;
  }
  const orderMap = root?.orderMap ?? root;
  if (!orderMap || typeof orderMap !== "object") return null;
  const requestedId = arg.orderId ?? arg.id ?? null;
  if (requestedId != null) {
    return orderMap[requestedId] ?? orderMap[String(requestedId)] ?? null;
  }
  const rows = Array.isArray(orderMap) ? orderMap : Object.values(orderMap);
  return rows.find((row) => row && row.isFinish !== true && row.finished !== true) || null;
}

function parseTimeMs(value) {
  if (value == null || value === "") return null;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    return Math.abs(value) < 1_000_000_000_000 ? value * 1000 : value;
  }
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function sameLocalDay(leftMs, rightMs) {
  const left = new Date(leftMs);
  const right = new Date(rightMs);
  return left.getFullYear() === right.getFullYear()
    && left.getMonth() === right.getMonth()
    && left.getDate() === right.getDate();
}

function getPalaceSuitExperienceAdd(syncValue, config, nowMs) {
  const suit = config?.fashionSuits?.get(10040);
  if (
    !suit
    || !suit.unitIds?.length
    || !suit.triggerAttributeId
    || !suit.triggerLimit
    || suit.experienceAdd == null
  ) {
    return { known: false, value: null, reason: "palace-suit-config-missing" };
  }
  const fashionTot = syncValue?.fashionTot;
  const unitMap = fashionTot?.fashionUnitMap;
  if (!unitMap || typeof unitMap !== "object") {
    return { known: false, value: null, reason: "palace-fashion-unit-state-missing" };
  }
  const isFull = suit.unitIds.every((unitId) => {
    const unit = unitMap[unitId] ?? unitMap[String(unitId)] ?? null;
    return Boolean(
      unit
      && (
        unit.unlocked === true
        || unit.unlocked === 1
        || unit.cTime
      )
    );
  });
  if (!isFull) {
    return { known: true, value: 0, reason: "palace-suit-incomplete" };
  }

  const fashion = fashionTot?.fashionMap?.[10040]
    ?? fashionTot?.fashionMap?.["10040"]
    ?? {};
  const trigger = fashion?.triggerRcd?.[suit.triggerAttributeId]
    ?? fashion?.triggerRcd?.[String(suit.triggerAttributeId)]
    ?? {};
  let triggerCount = toFiniteNumber(trigger?.count, trigger?.count == null ? 0 : null);
  if (triggerCount == null) {
    return { known: false, value: null, reason: "palace-suit-trigger-count-invalid" };
  }
  if (trigger?.ltTime) {
    const triggerTimeMs = parseTimeMs(trigger.ltTime);
    if (triggerTimeMs == null) {
      return { known: false, value: null, reason: "palace-suit-trigger-time-invalid" };
    }
    if (!sameLocalDay(triggerTimeMs, nowMs)) triggerCount = 0;
  }
  return {
    known: true,
    value: triggerCount < suit.triggerLimit ? suit.experienceAdd : 0,
    reason: triggerCount < suit.triggerLimit
      ? "palace-suit-daily-bonus-available"
      : "palace-suit-daily-bonus-used",
  };
}

function estimatePalaceOrder(arg, syncValue, config, nowMs) {
  const order = findPalaceOrder(syncValue, arg);
  const flowerId = toPositiveInteger(order?.flowerId ?? order?.flwId ?? order?.itemId);
  const quantity = toPositiveInteger(
    order?.num ?? order?.need ?? order?.needNum ?? order?.flowerNum,
  );
  const flower = config.flowers.get(flowerId);
  const baseExp = toFiniteNumber(flower?.experience, null);
  const suit = getPalaceSuitExperienceAdd(syncValue, config, nowMs);
  if (!order || !flowerId || !quantity || baseExp == null || !suit.known) {
    return unknown("palace-order-state-unknown", {
      flowerId: flowerId ?? null,
      quantity: quantity ?? null,
      suitKnown: suit.known,
      suitReason: suit.reason,
    });
  }
  const nobleAdd = getNobleExperienceAdd(syncValue, config, nowMs);
  const skillValue = getFlowerSkillValue(syncValue, flowerId, config);
  const baseTotalExp = Math.round(baseExp * quantity);
  const total = Math.round(
    baseTotalExp * (1 + nobleAdd + skillValue + suit.value),
  );
  return known(total, "palace-order-config", {
    flowerId,
    quantity,
    baseExp,
    baseTotalExp,
    skillValue,
    nobleAdd,
    suitExpAdd: suit.value,
    suitReason: suit.reason,
  });
}

function estimateHarvest(arg, syncValue, config, nowMs) {
  const landId = toPositiveInteger(arg?.landId);
  const land = syncValue?.usrLandTot?.usrLand?.landMap?.[landId]
    ?? syncValue?.usrLandTot?.usrLand?.landMap?.[String(landId)]
    ?? null;
  const flowerId = toPositiveInteger(land?.flowerId);
  const cultivate = flowerId ? getCultivate(syncValue, flowerId) : null;
  const flowerLevel = toPositiveInteger(cultivate?.lvl ?? land?.lvl);
  if (!landId || !land || !flowerId || !flowerLevel) {
    return unknown("harvest-state-missing", {
      landId: landId ?? null,
      flowerId: flowerId ?? null,
      flowerLevel: flowerLevel ?? null,
    });
  }
  const exactKey = `${flowerId}${String(flowerLevel).padStart(2, "0")}`;
  const exact = config.flowerLevelExact.get(exactKey);
  const base = config.flowerLevelExact.get(String(flowerId));
  const levelCfg = config.flowerLevelCfg.get(flowerLevel);
  const baseExp = toFiniteNumber(
    exact?.harvestExp ?? base?.harvestExp ?? levelCfg?.harvestExp,
    null,
  );
  const configSource = exact?.harvestExp != null
    ? "exact"
    : base?.harvestExp != null
      ? "flower-base"
      : levelCfg?.harvestExp != null
        ? "level-config"
        : "missing";
  if (baseExp == null) {
    return unknown("harvest-config-missing", {
      landId,
      flowerId,
      flowerLevel,
    });
  }
  const flowerSkillExpAdd = getFlowerSkillValue(syncValue, flowerId, config);
  const flowerAdjustedExp = Math.round(baseExp * (1 + flowerSkillExpAdd));
  const globalExpAdd = getNobleExperienceAdd(syncValue, config, nowMs);
  return {
    known: true,
    minExp: Math.max(0, flowerAdjustedExp),
    maxExp: Math.max(0, Math.ceil(flowerAdjustedExp * (1 + globalExpAdd))),
    source: "flower-level-harvest-exp",
    details: {
      landId,
      flowerId,
      flowerLevel,
      baseExp,
      flowerSkillExpAdd,
      globalExpAdd,
      configSource,
    },
  };
}

function estimateTeamOrderReward(syncValue, config, nowMs) {
  const order = syncValue?.orderTeamTot?.orderTeam ?? null;
  const orderNum = toPositiveInteger(order?.orderNum);
  const orderConfig = config.teamOrder.orders.get(orderNum);
  const baseExp = toFiniteNumber(config.teamOrder.rewardBaseExperience, null);
  const magnification = toFiniteNumber(orderConfig?.magnification, null);
  if (!order || !orderNum || baseExp == null || magnification == null) {
    return unknown("team-order-reward-state-missing", {
      orderNum: orderNum ?? null,
    });
  }
  const pendingExp = itemAmount(order.rwd);
  const nobleAdd = getNobleExperienceAdd(syncValue, config, nowMs);
  const withNoble = Math.round((baseExp + pendingExp) * (1 + nobleAdd));
  const total = Math.round(withNoble * magnification / 100);
  return known(total, "team-order-reward-config", {
    orderNum,
    baseExp,
    pendingExp,
    nobleAdd,
    magnification,
  });
}

function currentMainTaskId(syncValue, arg) {
  return toPositiveInteger(
    arg?.taskId
      ?? arg?.id
      ?? syncValue?.taskTot?.main?.curTaskId
      ?? syncValue?.taskTot?.main?.taskId
      ?? syncValue?.taskTot?.main?.id
      ?? syncValue?.taskMainTot?.taskMain?.taskId
      ?? syncValue?.taskMainTot?.taskMain?.id
      ?? syncValue?.taskMain?.taskId
      ?? syncValue?.taskMain?.id,
  );
}

function currentCyclicNoteTaskId(syncValue, arg) {
  return toPositiveInteger(
    arg?.taskId
      ?? arg?.id
      ?? arg?.cfgId
      ?? syncValue?.actCyclicNoteTot?.actCyclicNote?.taskId
      ?? syncValue?.actCyclicNoteTot?.actCyclicNote?.cfgId,
  );
}

function findCyclicStoryActivity(syncValue, batchId) {
  const map = syncValue?.actTot?.map;
  if (!map || typeof map !== "object") return null;
  const requestedBatchId = toPositiveInteger(batchId);
  const activities = Object.values(map).filter((act) => {
    const activityType = toPositiveInteger(
      act?.tmpType ?? act?.tmpId ?? act?.d?.tmpType ?? act?.d?.tmpId,
    );
    if (activityType !== 4003) return false;
    if (!requestedBatchId) return true;
    return toPositiveInteger(act?.batchId ?? act?.d?.batchId) === requestedBatchId;
  });
  return activities.find((act) => Number(act?.phase ?? act?.d?.phase) === 2) || activities[0] || null;
}

// 每日任务领取会真实涨经验，但配置里的 c_task_dly.rewards 经验项远小于服务端实际发放
// （实测 [2,120] 的任务一次给 5909 经验），无法用配置精确预测。
// 这里给一个显式的“允许上限”，只要实际不超过它就不算未预期；一旦超过，经验保护照旧停止流程。
export const DAILY_TASK_EXP_ALLOWANCE_DEFAULT = 30000;

function getDailyTaskExpAllowance() {
  const raw = Number(process.env.DAILY_TASK_EXP_ALLOWANCE);
  if (Number.isFinite(raw) && raw >= 0) return Math.floor(raw);
  return DAILY_TASK_EXP_ALLOWANCE_DEFAULT;
}

function estimateDailyTaskReward(iface, arg = {}) {
  const allowance = getDailyTaskExpAllowance();
  return {
    known: true,
    minExp: 0,
    maxExp: allowance,
    source: "daily-task-exp-allowance",
    details: {
      iface,
      taskId: toFiniteNumber(arg?.id, null),
      boxIdx: toFiniteNumber(arg?.idx, null),
      allowance,
      basis: "server-observation: c_task_dly rewards under-report granted experience",
    },
  };
}

function estimateCyclicStoryOrder(arg, syncValue, config) {
  const batchId = toPositiveInteger(arg?.batchId);
  const orderIdx = toFiniteNumber(arg?.orderIdx, null);
  const act = findCyclicStoryActivity(syncValue, batchId);
  const data = act?.ext?.cyclicStory || act?.d?.ext?.cyclicStory;
  const info = orderIdx == null
    ? null
    : data?.orderInfo?.[orderIdx] ?? data?.orderInfo?.[String(orderIdx)] ?? null;
  const orderId = toPositiveInteger(info?.orderId, 1);
  const flowerId = toPositiveInteger(info?.flowerId);
  const order = config.cyclicStories.get(orderId);
  const flower = config.flowers.get(flowerId);
  const expOrderNum = toFiniteNumber(data?.expOrderNum, null);
  const expOrderMax = toFiniteNumber(config.cyclicStory?.expOrderMax, null);
  const expValue = toFiniteNumber(config.cyclicStory?.expValue, null);
  const details = {
    batchId: batchId ?? toPositiveInteger(act?.batchId ?? act?.d?.batchId),
    orderIdx,
    orderId,
    flowerId,
    flowerExperience: toFiniteNumber(flower?.experience, null),
    cost: toFiniteNumber(order?.cost, null),
    expOrderNum,
    expOrderMax,
    expValue,
  };

  if (!act || !info || orderIdx == null || !order || !flower) {
    return unknown("cyclic-story-order-state-missing", details);
  }
  if (expOrderNum == null || expOrderMax == null || expValue == null) {
    return unknown("cyclic-story-experience-state-missing", details);
  }
  if (expOrderNum >= expOrderMax) {
    return known(0, "cyclic-story-order-config", details);
  }
  if (details.flowerExperience == null || details.cost == null) {
    return unknown("cyclic-story-experience-config-missing", details);
  }
  return known(
    Math.ceil(details.flowerExperience * details.cost * expValue),
    "cyclic-story-order-config",
    details,
  );
}

/**
 * 邮件领取（gs.mail.pick / pickOneKey）的经验上界估算。
 *
 * 依据见 runtime/tmp/module-patch/impl-mail.md §7：
 * - 经验 = 道具 id 2（c_item#2 name="经验"），邮件附件 IMail.items = [[itemId, count], ...]；
 * - 本地 c_rwd 152 行邮件分组里含 [2,*] 的 = 0 行，但服务端运行期 IMailTmp.items / IMailAll.items
 *   允许任意 itemId，本地包证否不了线上当时的附件 → 必须按"可能有经验"估上界，不能按 0 放行；
 * - 取「服务端 items 求和」与「c_rwd 该模板分组求和」的**较大值**作为上界（只会更保守）；
 * - 找不到邮件或列表不可读 → unknown（经验保护 fail-closed，本轮不领这封）。
 */
function estimateMailPick(arg = {}, syncValue) {
  const list = extractMailList(syncValue);
  if (!list.ok) {
    return unknown("mail-list-unavailable", { iface: "gs.mail.pick" });
  }
  const msId = toFiniteNumber(arg?.msId, 0) || 0;
  const allId = toFiniteNumber(arg?.allId, 0) || 0;
  if (!msId && !allId) {
    return unknown("mail-id-missing", { iface: "gs.mail.pick", msId, allId });
  }
  const mail = (list.mails || []).find((candidate) => (
    allId
      ? (toFiniteNumber(candidate?.allId, 0) || 0) === allId
      : (toFiniteNumber(candidate?.msId, 0) || 0) === msId
  ));
  if (!mail) {
    return unknown("mail-not-found", { iface: "gs.mail.pick", msId, allId });
  }
  const items = Array.isArray(mail.items) ? mail.items : [];
  const serverExp = items.reduce((total, entry) => {
    if (!Array.isArray(entry) || entry.length < 2) return total;
    if (toFiniteNumber(entry[0], null) !== MAIL_EXPERIENCE_ITEM_ID) return total;
    const count = toFiniteNumber(entry[1], 0) || 0;
    return total + Math.max(0, count);
  }, 0);
  const tmpId = toFiniteNumber(mail?.tmpId, null);
  let configExp = 0;
  try {
    // c_rwd 里 mail 分组是「多行并集」：同一 tmpId 的几行 items 都要算进去（取和 = 上界）。
    const groups = tmpId == null
      ? null
      : (loadMailConfig()?.templateItems?.get?.(tmpId) || null);
    configExp = Array.isArray(groups)
      ? groups.reduce((total, group) => total + (Array.isArray(group) ? group : []).reduce((sum, entry) => {
          if (!Array.isArray(entry) || entry.length < 2) return sum;
          if (toFiniteNumber(entry[0], null) !== MAIL_EXPERIENCE_ITEM_ID) return sum;
          return sum + Math.max(0, toFiniteNumber(entry[1], 0) || 0);
        }, 0), 0)
      : 0;
  } catch {
    configExp = 0;
  }
  const details = { iface: "gs.mail.pick", msId, allId, tmpId, serverExp, configExp };
  if (serverExp > 0 || configExp > 0) {
    return known(
      Math.max(serverExp, configExp),
      serverExp >= configExp ? "mail-items" : "c_rwd-mail-group",
      details,
    );
  }
  return known(0, "mail-no-experience-attachment", details);
}

/**
 * 一键领取（gs.mail.pickOneKey）的经验上界：把当前所有可领邮件的经验上界相加。
 * 本工程不实现一键领取（无法逐封预估、也无法逐封延后），这里只为契约完整性给一个保守上界。
 */
function estimateMailPickOneKey(syncValue) {
  const list = extractMailList(syncValue);
  if (!list.ok) {
    return unknown("mail-list-unavailable", { iface: "gs.mail.pickOneKey" });
  }
  let total = 0;
  let counted = 0;
  for (const mail of list.mails || []) {
    if (mail?.isDel === true || mail?.isPick === true) continue;
    if (!Array.isArray(mail?.items) || !mail.items.length) continue;
    counted += 1;
    const estimate = estimateMailPick(
      { msId: mail?.msId, allId: mail?.allId },
      syncValue,
    );
    if (estimate.known !== true) {
      return unknown("mail-experience-unknown-in-one-key", { iface: "gs.mail.pickOneKey" });
    }
    total += Math.max(0, Number(estimate.maxExp) || 0);
  }
  return known(total, "mail-one-key-sum", { iface: "gs.mail.pickOneKey", counted });
}

export function estimateExperienceAction({
  iface,
  arg = {},
  syncValue,
  config = loadExperienceSettlementConfig(),
  nowMs = Date.now(),
} = {}) {
  const classification = classifyExperienceInterface(iface);
  if (!config?.compatible) {
    return unknown("experience-config-incompatible", {
      reasons: config?.reasons || ["missing-config"],
    });
  }
  if (classification.kind === "none") return known(0, "no-direct-experience", { iface });
  if (classification.kind === "pending") {
    return unknown("team-order-atomic-pending", { iface }, { pending: true });
  }
  if (iface === "gs.usrLand.harvestOneKey") {
    return unknown(
      "harvest-one-key-requires-per-land",
      {},
      { requiresPerLand: true },
    );
  }
  if (iface === "gs.usrLand.harvest") {
    return estimateHarvest(arg, syncValue, config, nowMs);
  }
  if ([
    "gs.orderFlower.finishOrder",
    "gs.orderFlower.finishSatinOrder",
    "gs.orderFlower.finishDecorateOrder",
  ].includes(iface)) {
    return estimateResidentOrder(iface, arg, syncValue, config, nowMs);
  }
  if (iface === "gs.orderCustomer.finishOrder") {
    return estimateCustomerOrder(arg, syncValue, config, nowMs);
  }
  if (iface === "gs.orderPalace.finishOrder") {
    return estimatePalaceOrder(arg, syncValue, config, nowMs);
  }
  if (iface === "gs.orderTeam.recvRwd") {
    return estimateTeamOrderReward(syncValue, config, nowMs);
  }
  if (iface === "gs.taskMain.recv") {
    const taskId = currentMainTaskId(syncValue, arg);
    const task = config.mainTasks.get(taskId);
    return task
      ? known(task.experienceReward, "main-task-config", { taskId })
      : unknown("main-task-config-missing", { taskId: taskId ?? null });
  }
  if (iface === "gs.actCyclicNote.recvTaskRwd") {
    const taskId = currentCyclicNoteTaskId(syncValue, arg);
    const task = config.cyclicNotes.get(taskId);
    return task
      ? known(task.experienceReward, "cyclic-note-config", { taskId })
      : unknown("cyclic-note-config-missing", { taskId: taskId ?? null });
  }
  if (iface === "gs.actCyclicStory.recvOrderRwd") {
    return estimateCyclicStoryOrder(arg, syncValue, config);
  }
  if (iface === "gs.taskDly.recv" || iface === "gs.taskDly.recvBox") {
    return estimateDailyTaskReward(iface, arg, syncValue);
  }
  // 邮件附件领取：上界 = max(服务端 items 的经验和, c_rwd 该模板分组的经验和)。
  // pickOneKey 一次性领全部邮件，本工程不实现一键领取（无法逐封预估），
  // 但契约里登记了字面量，这里按"全部可领邮件的经验和"给上界，保守兜底。
  if (iface === "gs.mail.pick") {
    return estimateMailPick(arg, syncValue);
  }
  if (iface === "gs.mail.pickOneKey") {
    return estimateMailPickOneKey(syncValue);
  }
  return unknown("unsupported-experience-interface", { iface });
}

export function evaluateExperienceAction({
  account,
  estimate,
  thresholdPercent = DEFAULT_EXPERIENCE_GUARD_THRESHOLD_PERCENT,
} = {}) {
  const currentExp = toFiniteNumber(account?.currentExp, null);
  const requiredExp = toFiniteNumber(account?.requiredExp, null);
  const maxExp = toFiniteNumber(estimate?.maxExp, null);
  const accountKnown = account?.known !== false
    && currentExp != null
    && requiredExp != null
    && requiredExp > 0;
  if (!accountKnown) {
    return {
      blocked: true,
      reason: "account-experience-unknown",
      currentExp,
      requiredExp,
      maxExp,
    };
  }
  if (estimate?.known !== true || maxExp == null || maxExp < 0) {
    return {
      blocked: true,
      reason: "experience-estimate-unknown",
      currentExp,
      requiredExp,
      maxExp,
    };
  }
  const projectedExp = currentExp + maxExp;
  const threshold = calculateExperienceGuardThreshold(requiredExp, thresholdPercent);
  const blocked = thresholdPercent > 0
    && maxExp > 0
    && projectedExp >= threshold.protectionLimitExp;
  return {
    blocked,
    reason: blocked
      ? "experience-protection-boundary"
      : "experience-space-available",
    currentExp,
    requiredExp,
    remainingExp: Math.max(0, requiredExp - currentExp),
    remainingToProtectionExp: Math.max(
      0,
      threshold.protectionLimitExp - currentExp,
    ),
    ...threshold,
    maxExp,
    projectedExp,
  };
}
