import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";

import {
  REQUIRED_CREDENTIAL_FIELDS,
  getMissingCredentialFields,
  normalizeCredentials,
  parseCredentialInput,
} from "./credentials.mjs";
import { protectValue, unprotectValue } from "./dpapi.mjs";
import { listUnwiredSettingKeys } from "./setting-availability.mjs";
import {
  isAllowedFlowerRackTargetArtId,
  normalizeFlowerRackTargetArtId,
} from "../flower-rack-state.mjs";
import {
  DEFAULT_EXPERIENCE_GUARD_MODE,
  DEFAULT_EXPERIENCE_GUARD_THRESHOLD_PERCENT,
  isValidExperienceGuardMode,
  isValidExperienceGuardThresholdPercent,
  normalizeExperienceGuardMode,
  DEFAULT_TEAM_ORDER_GUARD_MULTIPLIER,
  isValidTeamOrderGuardMultiplier,
} from "../experience-settlement.mjs";
import {
  RESIDENT_ORDER_DAILY_TARGET_DEFAULT,
  RESIDENT_ORDER_DAILY_TARGET_MAX,
} from "../order-state.mjs";

const SENSITIVE_FIELDS = ["CTOKEN", "PC_TOKEN", "BABI_TOKEN", "OPEN_ID"];
const CREDENTIAL_FIELDS = new Set(["CTOKEN", "PC_USER_ID", "PC_TOKEN", "BABI_TOKEN", "OPEN_ID"]);
export const DEFAULT_PROFILE_SETTINGS = {
  autoReceiveWaterwheelBuckets: true,
  skipWaterwheelVideoBuckets: false,
  autoSubmitOrdinaryResidentOrdersForLevelUp: false,
  autoSubmitCyclicStoryOrders: false,
  cyclicStoryOnlyHighestExperienceOrder: false,
  autoHandleCyclicNote: false,
  autoCompleteCyclicNoteHighestRewardTask: false,
  // 顾客订单花坊币放行掩码：7 = 收益 1/2/3 全部放行。
  // c_flowerArt 748 行 1002 基数恒为 1（收益 = 1 × order.num，$cusNeedNum=[1,3]），
  // 拒掉收益 1/2 的单不提高单位收益率，只浪费生成额度（$createCd=180~300s）。
  // 旧默认 4（只放行收益 3）会让 2/3 的顾客订单被按官方按钮拒绝。
  customerOrderFlowerCurrencyRewardReleaseMask: 7,
  experienceGuardThresholdPercent: DEFAULT_EXPERIENCE_GUARD_THRESHOLD_PERCENT,
  // 等级布防模式（用户 2026-12-09 选择「选项 C」）：
  //   - "protect"（**默认** = 现状）：0.5% 阈值 + 等级上限布防 + 越级熔断 + 人工重新布防；
  //   - "follow" ：阈值按 0 处理，等级正常上涨自动跟进上限（不熔断），
  //     但单次观察跳跃异常/经验与等级矛盾仍熔断（安全阀）。
  // 默认必须是 protect：用户硬指令「新功能默认不改变现有行为」，由用户在控制台显式切换。
  experienceGuardMode: DEFAULT_EXPERIENCE_GUARD_MODE,
  flowerRackTargetArtId: null,
  // 花架「未设置上架花艺时自动挑一个」：**默认 false（未实机验证，不进生产）**。
  // 背景：flowerRackTargetArtId 默认 null ⇒ 现状是整条花架链不上架、收益 0；本开关是补救手段。
  // 但用户 2026-12-09 硬指令「没有测试完的不要进入生产环境」⇒ 默认关闭，
  // 关闭时行为与旧版本完全一致（不上架、不制作、零副作用），只在控制台显式开启才生效。
  // 自动选择只消耗本来也不会用的花材（口径见 work/flower-rack-target-art.mjs），
  // 不花任何货币、不绕过广告；用户显式设置了花艺则完全尊重、绝不覆盖。
  flowerRackAutoSelectTargetArt: false,
  materialShopMidnightRefreshEnabled: false,
  materialShopRefreshWindowStart: "23:50",
  materialShopRefreshMaxCostYuanbao: 4,
  pearlHireItemReserveCount: 100,
  teamOrderTriggerProtectionEnabled: true,
  teamOrderPaidRenewProtectionEnabled: true,
  teamOrderGuardMultiplier: DEFAULT_TEAM_ORDER_GUARD_MULTIPLIER,
  residentOrderDailyTarget: RESIDENT_ORDER_DAILY_TARGET_DEFAULT,
  // 看视频奖励（gs.usr.share / gs.shopGiftbag 免视频路径）：**默认全部开启**（用户 2026-12-08 决定）。
  // 每条对应一个独立入口，开启后会以「免视频月卡」方式直接发请求（等价于跳过广告），
  // 违反平台规则与用户协议，存在账号被风控/封禁的风险，因此在 WebUI 上提供逐项关闭按钮。
  // 旧版本这些键默认 false：老账号由 migrateVideoRewardDefaults 一次性迁移成 true（见下方注释）。
  claimShopGiftbagYuanbaoVideo: true,
  claimShopGiftbagWaterVideo: true,
  claimWaterwheelVideoReward: true,
  claimPearlVideoReward: true,
  claimDoubleGoldVideo: true,
  claimWaterSupplementVideo: true,
  claimGuildVideoReward: true,
  // 到达型等级奖励补领（c_task_sys_lvl 等级档 + c_task_roadGrow 等级节点）：**默认 false（待实机验证）**。
  // 语义上它比看视频奖励安全（补领已获得、只是没领的一次性奖励，不绕过广告），
  // 但两个接口（gs.taskSys.<混淆方法> / gs.roadGrow.recv）**从未实机验证**：
  // 返回体结构、幂等语义、$maxLvl 截断行为都只有客户端/配置证据。
  // 按用户 2026-12-09 指令「没有测试完的不要进入生产环境」，默认关闭、链路由控制台开关控制；
  // 9905 实机验证通过后再用独立迁移标记 settingsMigrations.levelRewardsVerified 翻成 true
  // （**不要**混进 videoRewardsDefaultOn，那是另一批已验证过的入口）。
  claimLevelSysReward: false,
  claimRoadGrowReward: false,
  // 邮件（系统/补偿/活动结算邮件）附件自动领取：**默认关闭（待实机验证）**。
  // 收益依据见 runtime/tmp/module-patch/impl-mail.md §5：附件是已经发给玩家的产出，
  // 过期（IMail.eTime 或 c_mail.hours，实解主流 168h=7 天，最长 8760h）后
  // 服务端会连邮件一起删除，未领附件永久不可找回（c_mail 有 52 个模板正文写明"超时邮件将被删除"）。
  // 领取只发 gs.mail.pick（收附件），不涉及广告/分享/支付，属于白拿。
  // 但按用户指令「没测试完的功能不要进入生产环境」：gs.mail.pick 的返回体与经验结算语义
  // 尚未在真实账号验证，故默认关闭 + fail-closed（只有显式 true 才开启）。
  // 实机验证通过后：改回默认 true + normalize 改 `!== false` + 加独立迁移标记
  // settingsMigrations.mailRewardsVerified（勿混入 videoRewardsDefaultOn）。
  claimMailRewards: false,
  // 邮件领取前先过等级布防：邮件附件可能带经验（道具 id 2）。
  // 开启后领前按附件估算经验，超过保护线的邮件延后到下一轮（临期邮件例外，丢不起）。
  mailClaimRespectExperienceGuard: true,
  // 升级弹窗「分享/看视频」奖励（c_share[4]：元宝5+水滴5+金币1000）：**默认 true**（用户 2026-12-08 决定）。
  // 这条要绕过广告/分享 SDK 直接发协议请求，属于平台规则外行为，有风控/封禁风险，
  // 因此在 WebUI 上提供关闭按钮（与其它看视频奖励一致）。
  // 触发条件固定为「观察到等级真的上涨」一次，绝不遍历历史等级、绝不按天刷额度。
  // 实机证据（9905，2026-12-08）：服务端接受关闭弹窗后的 share(4) 请求并真实发奖
  // （元宝 472→477、金币 34452→35452）；但**历史等级补不回来**（发 id=7 静默不发奖），
  // 所以老账号迁移只改开关默认值，不会去补领历史等级。
  claimLevelUpShareReward: true,
  // 首次制作花艺品「分享/看视频」奖励（c_share[6]：元宝5+水滴5+金币1000）：**默认 true**
  // （用户 2026-12-09 决策「花瓶的我记得第一次是给元宝的，看广告给」）。
  // 按 artId 一次性发放：候选 = flowerArtTot.flowerArt.makeList − sRecvList − 本地已尝试，
  // 单轮最多 1 次、每天最多 5 次，两阶段落盘保证崩溃后不重发。
  // 同样绕过分享/广告 SDK，有风控风险，因此在 WebUI 上提供关闭按钮。
  claimFlowerArtFirstShareReward: true,
  // ── 三批「到达型奖励」新开关：**全部默认关闭（待实机验证）** ──
  // 收益依据：
  //   · 花艺三线达档（c_flowerCollect type=11/12/13）：实解三线合计 7110 元宝 + 加速卡/金币/水滴/称号；
  //   · 每日签到 + 累计档（c_open.sys_sign，$usrTot.sign）：首周期元宝 300，满 60 天 500；
  //   · 周活跃任务（c_task_week 5 档）：元宝 70/周 + 水滴/雇佣书/加速卡/花坊币；
  //   · 成长之路宝箱（c_task_roadGrow 4 档）：金币/VIP特权卡/花种（0 元宝）。
  // 四个接口从未在本工程实机跑过（返回体、幂等、账本路径都只有客户端/配置证据），
  // 按用户 2026-12-09 指令「没测试完的不要进入生产环境」+ AGENTS.md §18.2 默认关闭、fail-closed。
  // 9905 实机验证通过后逐个改默认 true + normalize 改 `!== false` + 独立迁移标记
  // （**不要**混进 videoRewardsDefaultOn / levelRewardsVerified）。
  claimCollectionTierReward: false,
  claimDailySignReward: false,
  // 累计档「跟随主开关」：主开关关时强制关；主开关开且本项未显式 false 时跟随开启。
  // 默认值写 false（未验证一律关），真正的跟随语义在 normalizeProfileSettings 里实现。
  claimSignGradeReward: false,
  claimTaskWeekReward: false,
  claimRoadGrowBoxReward: false,
};
const PROFILE_SETTINGS_CANONICAL_KEYS = Object.freeze(
  Object.keys(DEFAULT_PROFILE_SETTINGS),
);
const PROFILE_SETTINGS_EPOCH_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
// 「看视频奖励」7 个入口开关：默认全部关闭，只在账号设置里显式开启才生效。
// 命名对应入口见 docs/specs/2026-12-08-video-reward-audit/spec.md §3.1。
export const VIDEO_REWARD_SETTING_KEYS = Object.freeze([
  "claimShopGiftbagYuanbaoVideo",
  "claimShopGiftbagWaterVideo",
  "claimWaterwheelVideoReward",
  "claimPearlVideoReward",
  "claimDoubleGoldVideo",
  "claimWaterSupplementVideo",
  "claimGuildVideoReward",
]);
// 到达型等级奖励补领 2 项开关：**默认 false（待实机验证）**。
// 9905 实机验证通过后：把默认值改 true + normalize 改 `!== false`，
// 并用独立标记 settingsMigrations.levelRewardsVerified 给老账号做一次性迁移。
export const LEVEL_REWARD_SETTING_KEYS = Object.freeze([
  "claimLevelSysReward",
  "claimRoadGrowReward",
  "claimLevelUpShareReward",
]);
// 邮件附件自动领取 2 项开关：默认 true（附件是已发放产出，过期即删；领前过经验布防）。
export const MAIL_CLAIM_SETTING_KEYS = Object.freeze([
  "claimMailRewards",
  "mailClaimRespectExperienceGuard",
]);
// 花艺三线达档奖励领取 1 项开关：默认 false（待实机验证），只有显式 true 才开启。
export const COLLECTION_REWARD_SETTING_KEYS = Object.freeze([
  "claimCollectionTierReward",
]);
// 每日签到 + 累计档 2 项开关：默认 false（待实机验证），只有显式 true 才开启。
// 累计档跟随主开关：主开关关时强制关（normalize / merge 两处都实现）。
export const SIGN_CLAIM_SETTING_KEYS = Object.freeze([
  "claimDailySignReward",
  "claimSignGradeReward",
]);
// 周活跃任务档位 + 成长之路宝箱 2 项开关：默认 false（待实机验证）。
export const TASK_EXTRA_SETTING_KEYS = Object.freeze([
  "claimTaskWeekReward",
  "claimRoadGrowBoxReward",
]);
const PROFILE_SETTINGS_LEGACY_REVISION_KEYS = new Set([
  "autoSubmitOrdinaryResidentOrders",
]);
export const PROFILE_SETTING_INPUT_KEYS = Object.freeze([
  "autoReceiveWaterwheelBuckets",
  "skipWaterwheelVideoBuckets",
  "autoSubmitOrdinaryResidentOrdersForLevelUp",
  "autoSubmitOrdinaryResidentOrders",
  "autoSubmitCyclicStoryOrders",
  "cyclicStoryOnlyHighestExperienceOrder",
  "autoHandleCyclicNote",
  "autoCompleteCyclicNoteHighestRewardTask",
  "customerOrderFlowerCurrencyRewardReleaseMask",
  "experienceGuardThresholdPercent",
  "experienceGuardMode",
  "flowerRackTargetArtId",
  "flowerRackAutoSelectTargetArt",
  "materialShopMidnightRefreshEnabled",
  "materialShopRefreshWindowStart",
  "materialShopRefreshMaxCostYuanbao",
  "pearlHireItemReserveCount",
  "teamOrderTriggerProtectionEnabled",
  "teamOrderPaidRenewProtectionEnabled",
  "teamOrderGuardMultiplier",
  "residentOrderDailyTarget",
  "claimShopGiftbagYuanbaoVideo",
  "claimShopGiftbagWaterVideo",
  "claimWaterwheelVideoReward",
  "claimPearlVideoReward",
  "claimDoubleGoldVideo",
  "claimWaterSupplementVideo",
  "claimGuildVideoReward",
  "claimLevelSysReward",
  "claimRoadGrowReward",
  "claimMailRewards",
  "mailClaimRespectExperienceGuard",
  "claimLevelUpShareReward",
  "claimFlowerArtFirstShareReward",
  "claimCollectionTierReward",
  "claimDailySignReward",
  "claimSignGradeReward",
  "claimTaskWeekReward",
  "claimRoadGrowBoxReward",
]);

export function normalizePearlHireItemReserveCount(value, fallback = 100) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : fallback;
}

// 每日居民订单目标上限设置：0 表示关闭该上限（沿用 RESIDENT_ORDER_DAILY_TARGET=0 的既有语义），
// 其余取 1..RESIDENT_ORDER_DAILY_TARGET_MAX 的整数；非整数、负数、超大值或非数字一律回退默认值 200。
export { RESIDENT_ORDER_DAILY_TARGET_MAX };

export function normalizeResidentOrderDailyTarget(
  value,
  fallback = RESIDENT_ORDER_DAILY_TARGET_DEFAULT,
) {
  return typeof value === "number"
    && Number.isSafeInteger(value)
    && value >= 0
    && value <= RESIDENT_ORDER_DAILY_TARGET_MAX
    ? value
    : fallback;
}

export function normalizeCustomerOrderFlowerCurrencyRewardReleaseMask(
  value,
  fallback = DEFAULT_PROFILE_SETTINGS.customerOrderFlowerCurrencyRewardReleaseMask,
) {
  return typeof value === "number"
    && Number.isSafeInteger(value)
    && value >= 0
    && value <= 7
    ? value
    : fallback;
}

export function normalizeMaterialShopRefreshWindowStart(value, fallback = "23:50") {
  return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
    ? value
    : fallback;
}

export const MATERIAL_SHOP_REFRESH_MAX_COST_YUANBAO_OPTIONS = Object.freeze([
  0, 1, 2, 4, 8, 12, 16,
]);

export function normalizeMaterialShopRefreshMaxCostYuanbao(value, fallback = 4) {
  return MATERIAL_SHOP_REFRESH_MAX_COST_YUANBAO_OPTIONS.includes(value)
    ? value
    : fallback;
}

// 「看视频奖励默认开启」的一次性迁移标记（记录在 profile 文件的 settingsMigrations 字段里）。
// 背景：旧版本这 7 项默认 false，老账号文件里存的是显式 false。只改默认值改不动它们，
// 所以需要一次性迁移：
//   - 文件里没有 settingsMigrations.videoRewardsDefaultOn 标记 => 把 7 项强制写成 true 并打标记；
//   - 已有标记 => 完全不动（用户在新默认值下自己关掉的必须尊重）。
// 迁移是幂等的：重复执行第二次一定走"已有标记"分支，不会再改任何值。
export const VIDEO_REWARD_DEFAULT_ON_MIGRATION = "videoRewardsDefaultOn";

// 迁移覆盖的键 = 7 个看视频奖励 + 1 个升级分享奖励（都是"看广告/分享类"默认开启项）。
// 不含 claimLevelSysReward / claimRoadGrowReward：那两项在旧版本里就已是 true，
// 没有"老账号存成 false 需要纠正"的历史包袱。
export const VIDEO_REWARD_DEFAULT_ON_KEYS = Object.freeze([
  ...VIDEO_REWARD_SETTING_KEYS,
  "claimLevelUpShareReward",
  // 首次制作花艺品分享奖励（c_share[6]）——同类「看广告/分享」入口，默认开启。
  // 老账号文件里没有这个键（normalize 缺省即 true），但为与其余 8 项同口径一并写入。
  "claimFlowerArtFirstShareReward",
]);

export function migrateVideoRewardDefaults(record) {
  const currentMigrations = isPlainRecord(record?.settingsMigrations)
    ? record.settingsMigrations
    : null;
  const currentSettings = isPlainRecord(record?.settings) ? record.settings : {};
  if (currentMigrations && currentMigrations[VIDEO_REWARD_DEFAULT_ON_MIGRATION] === true) {
    return {
      changed: false,
      settings: currentSettings,
      settingsMigrations: currentMigrations,
    };
  }
  const settings = { ...currentSettings };
  for (const key of VIDEO_REWARD_DEFAULT_ON_KEYS) settings[key] = true;
  return {
    changed: true,
    settings,
    settingsMigrations: {
      ...(currentMigrations || {}),
      [VIDEO_REWARD_DEFAULT_ON_MIGRATION]: true,
    },
  };
}

export function createProfileStore(options = {}) {
  const accountsDir = options.accountsDir || path.join(process.cwd(), "runtime", "accounts");
  const protect = options.protect || protectValue;
  const unprotect = options.unprotect || unprotectValue;
  const now = options.now || (() => new Date());
  const fileSystem = options.fs || fs;
  const createSettingsEpoch = options.createSettingsEpoch || randomUUID;
  const profileWriteQueues = new Map();

  async function importProfile(input = {}) {
    const parsed = parseCredentialInput(input.credentialText || "");
    const credentials = normalizeCredentials({
      ...parsed,
      ...(input.credentials || {}),
    });
    const id = sanitizeProfileId(input.id || credentials.PC_USER_ID || input.label || `profile-${Date.now()}`);
    return enqueueProfileWrite(id, async () => {
      await fileSystem.mkdir(accountsDir, { recursive: true });
      const existing = await readProfileFile(id).catch(() => null);
      const hasProtocolState = hasProfileSettingsProtocolMarker(existing);
      if (hasProtocolState && Object.hasOwn(input, "settings")) {
        const error = new Error("Settings cannot be imported into a protocol profile");
        error.code = "PROFILE_SETTINGS_IMPORT_NOT_SUPPORTED";
        error.statusCode = 400;
        throw error;
      }
      const timestamp = now().toISOString();
      const record = {
        version: 1,
        id,
        label: String(input.label || existing?.label || id),
        pcUserId: credentials.PC_USER_ID || existing?.pcUserId || "",
        createdAt: existing?.createdAt || timestamp,
        updatedAt: timestamp,
        lastValidatedAt: existing?.lastValidatedAt || null,
        serverIdx: normalizeServerIdx(existing?.serverIdx ?? existing?.lastGsIdx),
        serverText: formatServerText(existing?.serverIdx ?? existing?.lastGsIdx),
        settings: hasProtocolState
          ? existing.settings
          : mergeProfileSettings(existing?.settings, input.settings),
        ...copyProfileSettingsProtocolMarkers(existing),
        secrets: {
          ...(existing?.secrets || {}),
        },
      };

      for (const field of SENSITIVE_FIELDS) {
        if (credentials[field]) {
          record.secrets[field] = protect(credentials[field]);
        }
      }

      await writeJsonAtomic(profilePath(id), record);
      return toProfileSummary(record, credentials);
    });
  }

  async function listProfiles() {
    await fileSystem.mkdir(accountsDir, { recursive: true });
    const entries = await fileSystem.readdir(accountsDir, { withFileTypes: true });
    const profiles = [];
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
      try {
        profiles.push(toProfileSummary(await readProfileFile(path.basename(entry.name, ".json"))));
      } catch {
        // Ignore damaged account files; the UI still loads the healthy profiles.
      }
    }
    return profiles.sort((a, b) => a.label.localeCompare(b.label, "zh-CN") || a.id.localeCompare(b.id));
  }

  async function getProfile(id) {
    return toProfileSummary(await readProfileFile(id));
  }

  // 迁移是纯投影：读路径不改写 profile 文件（与「只读设置不落盘」的既有约束一致）。
  // 真正落盘发生在下面 updateProfileSettings / 协议写入路径，那时本来就要写文件。
  async function getProfileSettings(id) {
    const record = await readProfileFile(id);
    return normalizeProfileSettings(migrateVideoRewardDefaults(record).settings);
  }

  async function updateProfileSettings(id, settings = {}) {
    return enqueueProfileWrite(id, async () => {
      const record = await readProfileFile(id);
      if (hasProfileSettingsProtocolMarker(record)) {
        const error = new Error("Profile settings protocol precondition is required");
        error.code = "PROFILE_SETTINGS_PRECONDITION_REQUIRED";
        error.statusCode = 428;
        throw error;
      }
      const migrated = migrateVideoRewardDefaults(record);
      if (migrated.changed) record.settingsMigrations = migrated.settingsMigrations;
      record.settings = mergeProfileSettings(migrated.settings, settings);
      record.updatedAt = now().toISOString();
      await writeJsonAtomic(profilePath(id), record);
      return toProfileSummary(record);
    });
  }

  async function loadProfileEnv(id) {
    const record = await readProfileFile(id);
    const credentials = {
      PC_USER_ID: record.pcUserId || "",
    };
    for (const field of SENSITIVE_FIELDS) {
      if (record.secrets?.[field]) {
        credentials[field] = unprotect(record.secrets[field]);
      }
    }
    const normalized = normalizeCredentials(credentials);
    const missing = getMissingCredentialFields(normalized);
    if (missing.length) {
      throw new Error(`Profile ${id} is missing credentials: ${missing.join(", ")}`);
    }
    return normalized;
  }

  async function readSettingsStateForProtocol(id) {
    assertCanonicalProtocolProfileId(id);
    return enqueueProfileWrite(id, async () => {
      const record = await readProfileFile(id);
      const prepared = prepareProfileSettingsProtocolState(
        record,
        id,
        createSettingsEpoch,
      );
      if (prepared.persisted) {
        await writeJsonAtomic(profilePath(id), prepared.record);
      }
      return buildProtocolStoreResult(
        prepared.record,
        prepared.snapshot,
        prepared.persisted,
      );
    });
  }

  async function compareAndWriteTentativeSettingsForProtocol(id, options = {}) {
    assertCanonicalProtocolProfileId(id);
    return enqueueProfileWrite(id, async () => {
      const record = await readProfileFile(id);
      const prepared = prepareProfileSettingsProtocolState(
        record,
        id,
        createSettingsEpoch,
      );
      assertCompleteProtocolSnapshot(options.expectedSnapshot);
      if (!protocolSnapshotsEqual(prepared.snapshot, options.expectedSnapshot)) {
        if (prepared.persisted) {
          await writeJsonAtomic(profilePath(id), prepared.record);
        }
        return {
          ...buildProtocolStoreResult(
            prepared.record,
            prepared.snapshot,
            prepared.persisted,
          ),
          matched: false,
          applied: false,
        };
      }

      const patch = options.patch;
      if (
        !isPlainRecord(patch)
        || Object.keys(patch).length === 0
        || Object.keys(patch).some((key) => !Object.hasOwn(DEFAULT_PROFILE_SETTINGS, key))
      ) {
        throw profileSettingsStoreError(
          "INVALID_PROFILE_SETTINGS",
          "Protocol patch must contain canonical profile setting keys",
        );
      }
      const merged = normalizeCanonicalSettings(
        mergeProfileSettings(prepared.snapshot.settings, patch),
      );
      const changedKeys = PROFILE_SETTINGS_CANONICAL_KEYS.filter(
        (key) => !jsonScalarEqual(merged[key], prepared.snapshot.settings[key]),
      );
      if (changedKeys.length === 0) {
        if (prepared.persisted) {
          await writeJsonAtomic(profilePath(id), prepared.record);
        }
        return {
          ...buildProtocolStoreResult(
            prepared.record,
            prepared.snapshot,
            prepared.persisted,
          ),
          matched: true,
          applied: false,
          previousSnapshot: cloneProtocolSnapshot(prepared.snapshot),
        };
      }
      if (prepared.snapshot.settingsRevision === Number.MAX_SAFE_INTEGER) {
        throw profileSettingsStoreError(
          "PROFILE_SETTINGS_REVISION_INVALID",
          "Profile settings revision cannot be incremented safely",
        );
      }

      const nextRevision = prepared.snapshot.settingsRevision + 1;
      const nextKeyRevisions = {
        ...prepared.snapshot.settingsKeyRevisions,
      };
      for (const key of changedKeys) nextKeyRevisions[key] = nextRevision;
      const nextRecord = {
        ...prepared.record,
        settings: merged,
        settingsEpoch: prepared.snapshot.settingsEpoch,
        settingsRevision: nextRevision,
        settingsKeyRevisions: nextKeyRevisions,
        updatedAt: now().toISOString(),
      };
      const nextSnapshot = buildProtocolSnapshot(nextRecord, {
        settings: merged,
        settingsEpoch: prepared.snapshot.settingsEpoch,
        settingsRevision: nextRevision,
        settingsKeyRevisions: nextKeyRevisions,
      });
      const tentativeResult = {
        ...buildProtocolStoreResult(nextRecord, nextSnapshot, true),
        matched: true,
        applied: true,
        changedKeys,
        previousSnapshot: cloneProtocolSnapshot(prepared.snapshot),
      };
      try {
        await writeJsonAtomic(profilePath(id), nextRecord);
      } catch (cause) {
        const error = new Error("Tentative profile settings write result is unknown", {
          cause,
        });
        error.code = "PROFILE_SETTINGS_TENTATIVE_WRITE_UNKNOWN";
        error.tentativeResult = tentativeResult;
        throw error;
      }
      return tentativeResult;
    });
  }

  async function conditionalRollbackSettingsForProtocol(id, options = {}) {
    assertCanonicalProtocolProfileId(id);
    return enqueueProfileWrite(id, async () => {
      assertCompleteProtocolSnapshot(options.tentativeSnapshot);
      assertCompleteProtocolSnapshot(options.previousSnapshot);
      const record = await readProfileFile(id);
      const prepared = prepareProfileSettingsProtocolState(
        record,
        id,
        createSettingsEpoch,
      );
      if (!protocolSnapshotsEqual(prepared.snapshot, options.tentativeSnapshot)) {
        return {
          ...buildProtocolStoreResult(
            prepared.record,
            prepared.snapshot,
            false,
          ),
          rolledBack: false,
        };
      }
      if (
        options.previousSnapshot.settingsEpoch
        !== options.tentativeSnapshot.settingsEpoch
      ) {
        throw profileSettingsStoreError(
          "PROFILE_SETTINGS_EPOCH_INVALID",
          "Conditional rollback cannot change the settings epoch",
        );
      }
      const rollbackRecord = {
        ...prepared.record,
        settings: { ...options.previousSnapshot.settings },
        settingsEpoch: options.previousSnapshot.settingsEpoch,
        settingsRevision: options.previousSnapshot.settingsRevision,
        settingsKeyRevisions: {
          ...options.previousSnapshot.settingsKeyRevisions,
        },
      };
      const rollbackSnapshot = buildProtocolSnapshot(
        rollbackRecord,
        options.previousSnapshot,
      );
      await writeJsonAtomic(profilePath(id), rollbackRecord);
      return {
        ...buildProtocolStoreResult(rollbackRecord, rollbackSnapshot, true),
        rolledBack: true,
      };
    });
  }

  async function loadProfileCredentialFields(id, fields = []) {
    const requested = Array.from(new Set(fields));
    for (const field of requested) {
      if (!CREDENTIAL_FIELDS.has(field)) {
        const error = new Error(`Unsupported credential field: ${field}`);
        error.code = "UNSUPPORTED_CREDENTIAL_FIELD";
        throw error;
      }
    }
    const record = await readProfileFile(id);
    return Object.fromEntries(requested.map((field) => {
      if (field === "PC_USER_ID") return [field, record.pcUserId || ""];
      return [field, record.secrets?.[field] ? unprotect(record.secrets[field]) : ""];
    }));
  }

  async function markValidated(id, date = now(), details = {}) {
    return enqueueProfileWrite(id, async () => {
      const record = await readProfileFile(id);
      record.lastValidatedAt = date.toISOString();
      record.updatedAt = date.toISOString();
      if (Object.hasOwn(details || {}, "serverIdx")) {
        record.serverIdx = normalizeServerIdx(details.serverIdx);
        record.serverText = formatServerText(record.serverIdx);
      }
      await writeJsonAtomic(profilePath(id), record);
      return toProfileSummary(record);
    });
  }

  async function resetCredentials(id) {
    return enqueueProfileWrite(id, async () => {
      const record = await readProfileFile(id);
      record.secrets = {};
      record.lastValidatedAt = null;
      record.serverIdx = null;
      record.serverText = null;
      record.updatedAt = now().toISOString();
      await writeJsonAtomic(profilePath(id), record);
      return toProfileSummary(record);
    });
  }

  async function deleteProfile(id) {
    return enqueueProfileWrite(id, async () => {
      const record = await readProfileFile(id);
      await fileSystem.rm(profilePath(id), { force: true });
      return toProfileSummary(record);
    });
  }

  async function readProfileFile(id) {
    const raw = await fileSystem.readFile(profilePath(id), "utf8");
    return JSON.parse(raw);
  }

  function profilePath(id) {
    return path.join(accountsDir, `${sanitizeProfileId(id)}.json`);
  }

  function enqueueProfileWrite(id, operation) {
    const key = sanitizeProfileId(id);
    const previous = profileWriteQueues.get(key) || Promise.resolve();
    const current = previous.catch(() => {}).then(operation);
    let tracked;
    tracked = current.finally(() => {
      if (profileWriteQueues.get(key) === tracked) profileWriteQueues.delete(key);
    });
    profileWriteQueues.set(key, tracked);
    return tracked;
  }

  async function writeJsonAtomic(filePath, value) {
    await fileSystem.mkdir(path.dirname(filePath), { recursive: true });
    const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`;
    try {
      await fileSystem.writeFile(tmpPath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
      await fileSystem.rename(tmpPath, filePath);
    } finally {
      await fileSystem.rm(tmpPath, { force: true }).catch(() => {});
    }
  }

  return {
    accountsDir,
    importProfile,
    listProfiles,
    getProfile,
    getProfileSettings,
    updateProfileSettings,
    readSettingsStateForProtocol,
    compareAndWriteTentativeSettingsForProtocol,
    conditionalRollbackSettingsForProtocol,
    loadProfileCredentialFields,
    loadProfileEnv,
    markValidated,
    resetCredentials,
    deleteProfile,
  };
}

export function sanitizeProfileId(value) {
  const slug = String(value ?? "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/[^A-Za-z0-9_-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase();
  return slug || `profile-${Date.now()}`;
}

export function normalizeProfileSettings(settings = {}) {
  const hasNewSetting = Object.hasOwn(settings || {}, "autoSubmitOrdinaryResidentOrdersForLevelUp");
  const levelUpEnabled = hasNewSetting
    ? settings.autoSubmitOrdinaryResidentOrdersForLevelUp === true
    : settings?.autoSubmitOrdinaryResidentOrders === true;
  const normalized = {
    ...DEFAULT_PROFILE_SETTINGS,
    autoReceiveWaterwheelBuckets:
      typeof settings?.autoReceiveWaterwheelBuckets === "boolean"
        ? settings.autoReceiveWaterwheelBuckets
        : true,
    skipWaterwheelVideoBuckets:
      typeof settings?.skipWaterwheelVideoBuckets === "boolean"
        ? settings.skipWaterwheelVideoBuckets
        : false,
    autoSubmitOrdinaryResidentOrdersForLevelUp: levelUpEnabled,
    autoSubmitOrdinaryResidentOrders: levelUpEnabled,
    autoSubmitCyclicStoryOrders: settings?.autoSubmitCyclicStoryOrders === true,
    cyclicStoryOnlyHighestExperienceOrder:
      settings?.cyclicStoryOnlyHighestExperienceOrder === true,
    autoHandleCyclicNote: settings?.autoHandleCyclicNote === true,
    autoCompleteCyclicNoteHighestRewardTask:
      settings?.autoCompleteCyclicNoteHighestRewardTask === true,
    customerOrderFlowerCurrencyRewardReleaseMask:
      normalizeCustomerOrderFlowerCurrencyRewardReleaseMask(
        settings?.customerOrderFlowerCurrencyRewardReleaseMask,
      ),
    experienceGuardThresholdPercent: isValidExperienceGuardThresholdPercent(
      settings?.experienceGuardThresholdPercent,
    )
      ? settings.experienceGuardThresholdPercent
      : DEFAULT_EXPERIENCE_GUARD_THRESHOLD_PERCENT,
    // 枚举二选一；旧文件缺键或写了非法值一律回落到 protect（fail-safe，保持现状）。
    experienceGuardMode: normalizeExperienceGuardMode(settings?.experienceGuardMode),
    flowerRackTargetArtId: normalizeFlowerRackTargetArtId(settings?.flowerRackTargetArtId),
    // 默认关闭（未实机验证）：只有显式 true 才开启，缺省/非法值一律回落到 false（fail-closed）。
    flowerRackAutoSelectTargetArt: settings?.flowerRackAutoSelectTargetArt === true,
    materialShopMidnightRefreshEnabled:
      settings?.materialShopMidnightRefreshEnabled === true,
    materialShopRefreshWindowStart: normalizeMaterialShopRefreshWindowStart(
      settings?.materialShopRefreshWindowStart,
    ),
    materialShopRefreshMaxCostYuanbao: normalizeMaterialShopRefreshMaxCostYuanbao(
      settings?.materialShopRefreshMaxCostYuanbao,
    ),
    pearlHireItemReserveCount: normalizePearlHireItemReserveCount(settings?.pearlHireItemReserveCount),
    teamOrderTriggerProtectionEnabled:
      typeof settings?.teamOrderTriggerProtectionEnabled === "boolean"
        ? settings.teamOrderTriggerProtectionEnabled
        : true,
    teamOrderPaidRenewProtectionEnabled:
      typeof settings?.teamOrderPaidRenewProtectionEnabled === "boolean"
        ? settings.teamOrderPaidRenewProtectionEnabled
        : true,
    teamOrderGuardMultiplier: isValidTeamOrderGuardMultiplier(
      settings?.teamOrderGuardMultiplier,
    )
      ? settings.teamOrderGuardMultiplier
      : DEFAULT_TEAM_ORDER_GUARD_MULTIPLIER,
    residentOrderDailyTarget: normalizeResidentOrderDailyTarget(
      settings?.residentOrderDailyTarget,
    ),
    // 看视频奖励 7 项：缺省即 true（默认开启），只有显式 false 才关闭。
    // 旧版本这里写成 `=== true`（缺省 false）；老账号的显式 false 值由
    // migrateVideoRewardDefaults 一次性迁移，避免"改了默认值但老账号仍是关"。
    claimShopGiftbagYuanbaoVideo: settings?.claimShopGiftbagYuanbaoVideo !== false,
    claimShopGiftbagWaterVideo: settings?.claimShopGiftbagWaterVideo !== false,
    claimWaterwheelVideoReward: settings?.claimWaterwheelVideoReward !== false,
    claimPearlVideoReward: settings?.claimPearlVideoReward !== false,
    claimDoubleGoldVideo: settings?.claimDoubleGoldVideo !== false,
    claimWaterSupplementVideo: settings?.claimWaterSupplementVideo !== false,
    claimGuildVideoReward: settings?.claimGuildVideoReward !== false,
    // 等级奖励补领：默认关闭（待实机验证），只有显式 true 才开启。
    // 验证通过后改成 `!== false` 并配合 settingsMigrations.levelRewardsVerified 一次性迁移。
    claimLevelSysReward: settings?.claimLevelSysReward === true,
    claimRoadGrowReward: settings?.claimRoadGrowReward === true,
    // 邮件附件自动领取：默认关闭（待实机验证），只有显式 true 才开启（fail-closed）。
    // 与 work/inspect-garden-dryrun.mjs 的 DEFAULT_PROFILE_SETTINGS/normalizeProfileSettings 保持一致，
    // 否则会出现「控制台显示关、dryrun 实际在发请求」的错位（本项目已踩过三次）。
    claimMailRewards: settings?.claimMailRewards === true,
    // 邮件领取前的经验布防：缺省即开启（fail-safe），只有显式 false 才关闭。
    mailClaimRespectExperienceGuard:
      settings?.mailClaimRespectExperienceGuard !== false,
    // 升级分享奖励：缺省即 true（默认开启），只有显式 false 才关闭。
    claimLevelUpShareReward: settings?.claimLevelUpShareReward !== false,
    // 首次制作花艺品分享奖励：缺省即 true（默认开启），只有显式 false 才关闭。
    claimFlowerArtFirstShareReward: settings?.claimFlowerArtFirstShareReward !== false,
    // 花艺三线达档领取：默认关闭（待实机验证），只有显式 true 才开启（fail-closed）。
    claimCollectionTierReward: settings?.claimCollectionTierReward === true,
    // 每日签到：默认关闭（待实机验证），只有显式 true 才开启（fail-closed）。
    claimDailySignReward: settings?.claimDailySignReward === true,
    // 累计档：跟随主开关 —— 主开关关时强制关；主开关开时缺省跟随开，只有显式 false 才单独关。
    claimSignGradeReward: settings?.claimDailySignReward === true
      && settings?.claimSignGradeReward !== false,
    // 周活跃任务 + 成长之路宝箱：默认关闭（待实机验证），只有显式 true 才开启（fail-closed）。
    // 必须与 work/inspect-garden-dryrun.mjs 的 DEFAULT_PROFILE_SETTINGS / normalizeProfileSettings
    // 两处一致，否则会出现「控制台显示关、dryrun 实际在发请求」（本项目已踩过三次）。
    claimTaskWeekReward: settings?.claimTaskWeekReward === true,
    claimRoadGrowBoxReward: settings?.claimRoadGrowBoxReward === true,
  };
  // 未接线的设置键一律强制为 false（有效值恒为 false）：
  // 登记处见 work/system/setting-availability.mjs（单一事实来源）。
  // 理由：没接线的功能不该有「文件里存着 true」的状态，否则将来接线时会突然开始领东西，
  // 用户会莫名其妙。接线完成、把 availability 的 wired 改成 true 之后，这个循环自动不再作用于该键。
  for (const key of listUnwiredSettingKeys()) {
    if (Object.hasOwn(normalized, key)) normalized[key] = false;
  }
  return normalized;
}

export function mergeProfileSettings(existing = {}, input = {}) {
  const settings = normalizeProfileSettings(existing);
  if (Object.hasOwn(input || {}, "autoReceiveWaterwheelBuckets")) {
    if (typeof input.autoReceiveWaterwheelBuckets !== "boolean") {
      const err = new Error("Invalid autoReceiveWaterwheelBuckets");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.autoReceiveWaterwheelBuckets = input.autoReceiveWaterwheelBuckets;
  }
  if (Object.hasOwn(input || {}, "skipWaterwheelVideoBuckets")) {
    if (typeof input.skipWaterwheelVideoBuckets !== "boolean") {
      const err = new Error("Invalid skipWaterwheelVideoBuckets");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.skipWaterwheelVideoBuckets = input.skipWaterwheelVideoBuckets;
  }
  if (Object.hasOwn(input || {}, "autoSubmitOrdinaryResidentOrdersForLevelUp")) {
    if (typeof input.autoSubmitOrdinaryResidentOrdersForLevelUp !== "boolean") {
      const err = new Error(
        "Invalid autoSubmitOrdinaryResidentOrdersForLevelUp",
      );
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.autoSubmitOrdinaryResidentOrdersForLevelUp =
      input.autoSubmitOrdinaryResidentOrdersForLevelUp;
  } else if (Object.hasOwn(input || {}, "autoSubmitOrdinaryResidentOrders")) {
    if (typeof input.autoSubmitOrdinaryResidentOrders !== "boolean") {
      const err = new Error("Invalid autoSubmitOrdinaryResidentOrders");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.autoSubmitOrdinaryResidentOrdersForLevelUp =
      input.autoSubmitOrdinaryResidentOrders;
  }
  if (Object.hasOwn(input || {}, "autoSubmitCyclicStoryOrders")) {
    if (typeof input.autoSubmitCyclicStoryOrders !== "boolean") {
      const err = new Error("Invalid autoSubmitCyclicStoryOrders");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.autoSubmitCyclicStoryOrders = input.autoSubmitCyclicStoryOrders;
  }
  if (Object.hasOwn(input || {}, "cyclicStoryOnlyHighestExperienceOrder")) {
    if (typeof input.cyclicStoryOnlyHighestExperienceOrder !== "boolean") {
      const err = new Error("Invalid cyclicStoryOnlyHighestExperienceOrder");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.cyclicStoryOnlyHighestExperienceOrder =
      input.cyclicStoryOnlyHighestExperienceOrder;
  }
  if (Object.hasOwn(input || {}, "autoCompleteCyclicNoteHighestRewardTask")) {
    if (typeof input.autoCompleteCyclicNoteHighestRewardTask !== "boolean") {
      const err = new Error("Invalid autoCompleteCyclicNoteHighestRewardTask");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.autoCompleteCyclicNoteHighestRewardTask =
      input.autoCompleteCyclicNoteHighestRewardTask;
  }
  if (Object.hasOwn(input || {}, "autoHandleCyclicNote")) {
    if (typeof input.autoHandleCyclicNote !== "boolean") {
      const err = new Error("Invalid autoHandleCyclicNote");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.autoHandleCyclicNote = input.autoHandleCyclicNote;
  }
  if (Object.hasOwn(input || {}, "customerOrderFlowerCurrencyRewardReleaseMask")) {
    const value = input.customerOrderFlowerCurrencyRewardReleaseMask;
    if (normalizeCustomerOrderFlowerCurrencyRewardReleaseMask(value, null) == null) {
      const err = new Error("Invalid customerOrderFlowerCurrencyRewardReleaseMask");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.customerOrderFlowerCurrencyRewardReleaseMask = value;
  }
  if (Object.hasOwn(input || {}, "experienceGuardThresholdPercent")) {
    const value = input.experienceGuardThresholdPercent;
    if (!isValidExperienceGuardThresholdPercent(value)) {
      const err = new Error("Invalid experienceGuardThresholdPercent");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.experienceGuardThresholdPercent = value;
  }
  if (Object.hasOwn(input || {}, "experienceGuardMode")) {
    const value = input.experienceGuardMode;
    // 枚举显式校验：非法值直接 400，不静默回落 protect——
    // 否则用户以为已经切到 follow，实际仍在 protect，属于"看起来放宽了却没放宽"的危险错位。
    if (!isValidExperienceGuardMode(value)) {
      const err = new Error("Invalid experienceGuardMode");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.experienceGuardMode = value;
  }
  if (Object.hasOwn(input || {}, "flowerRackTargetArtId")) {
    if (!isAllowedFlowerRackTargetArtId(input.flowerRackTargetArtId)) {
      const err = new Error("Invalid flowerRackTargetArtId");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.flowerRackTargetArtId = normalizeFlowerRackTargetArtId(input.flowerRackTargetArtId);
  }
  if (Object.hasOwn(input || {}, "flowerRackAutoSelectTargetArt")) {
    // 只接受布尔（fail-closed，不接受 "true"/1 之类）。
    if (typeof input.flowerRackAutoSelectTargetArt !== "boolean") {
      const err = new Error("Invalid flowerRackAutoSelectTargetArt");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.flowerRackAutoSelectTargetArt = input.flowerRackAutoSelectTargetArt;
  }
  if (Object.hasOwn(input || {}, "pearlHireItemReserveCount")) {
    const value = input.pearlHireItemReserveCount;
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
      const err = new Error("Invalid pearlHireItemReserveCount");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.pearlHireItemReserveCount = value;
  }
  if (Object.hasOwn(input || {}, "teamOrderTriggerProtectionEnabled")) {
    if (typeof input.teamOrderTriggerProtectionEnabled !== "boolean") {
      const err = new Error(
        "Invalid teamOrderTriggerProtectionEnabled",
      );
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.teamOrderTriggerProtectionEnabled =
      input.teamOrderTriggerProtectionEnabled;
  }
  if (Object.hasOwn(input || {}, "materialShopMidnightRefreshEnabled")) {
    if (typeof input.materialShopMidnightRefreshEnabled !== "boolean") {
      const err = new Error("Invalid materialShopMidnightRefreshEnabled");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.materialShopMidnightRefreshEnabled =
      input.materialShopMidnightRefreshEnabled;
  }
  if (Object.hasOwn(input || {}, "materialShopRefreshWindowStart")) {
    const value = input.materialShopRefreshWindowStart;
    if (normalizeMaterialShopRefreshWindowStart(value, null) == null) {
      const err = new Error("Invalid materialShopRefreshWindowStart");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.materialShopRefreshWindowStart = value;
  }
  if (Object.hasOwn(input || {}, "materialShopRefreshMaxCostYuanbao")) {
    const value = input.materialShopRefreshMaxCostYuanbao;
    if (!MATERIAL_SHOP_REFRESH_MAX_COST_YUANBAO_OPTIONS.includes(value)) {
      const err = new Error("Invalid materialShopRefreshMaxCostYuanbao");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.materialShopRefreshMaxCostYuanbao = value;
  }
  if (Object.hasOwn(input || {}, "teamOrderPaidRenewProtectionEnabled")) {
    if (typeof input.teamOrderPaidRenewProtectionEnabled !== "boolean") {
      const err = new Error(
        "Invalid teamOrderPaidRenewProtectionEnabled",
      );
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.teamOrderPaidRenewProtectionEnabled =
      input.teamOrderPaidRenewProtectionEnabled;
  }
  if (Object.hasOwn(input || {}, "teamOrderGuardMultiplier")) {
    const value = input.teamOrderGuardMultiplier;
    if (!isValidTeamOrderGuardMultiplier(value)) {
      const err = new Error("Invalid teamOrderGuardMultiplier");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.teamOrderGuardMultiplier = value;
  }
  if (Object.hasOwn(input || {}, "residentOrderDailyTarget")) {
    const value = input.residentOrderDailyTarget;
    if (normalizeResidentOrderDailyTarget(value, null) == null) {
      const err = new Error("Invalid residentOrderDailyTarget");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.residentOrderDailyTarget = value;
  }
  // 看视频奖励开关：必须是布尔，否则 400（fail-closed，不接受 "true"/1 之类）。
  for (const key of VIDEO_REWARD_SETTING_KEYS) {
    if (!Object.hasOwn(input || {}, key)) continue;
    if (typeof input[key] !== "boolean") {
      const err = new Error(`Invalid ${key}`);
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings[key] = input[key];
  }
  // 等级奖励补领开关：同样只接受布尔；默认值由 normalizeProfileSettings 保证为 true。
  for (const key of LEVEL_REWARD_SETTING_KEYS) {
    if (!Object.hasOwn(input || {}, key)) continue;
    if (typeof input[key] !== "boolean") {
      const err = new Error(`Invalid ${key}`);
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings[key] = input[key];
  }
  // 邮件附件自动领取 / 领前经验布防：只接受布尔（fail-closed，不接受 "true"/1 之类）。
  // 默认值由 normalizeProfileSettings 保证为 true。
  for (const key of MAIL_CLAIM_SETTING_KEYS) {
    if (!Object.hasOwn(input || {}, key)) continue;
    if (typeof input[key] !== "boolean") {
      const err = new Error(`Invalid ${key}`);
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings[key] = input[key];
  }
  // 升级分享奖励开关：只接受布尔（fail-closed，不接受 "true"/1 之类）。
  if (Object.hasOwn(input || {}, "claimLevelUpShareReward")) {
    if (typeof input.claimLevelUpShareReward !== "boolean") {
      const err = new Error("Invalid claimLevelUpShareReward");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.claimLevelUpShareReward = input.claimLevelUpShareReward;
  }
  // 首次制作花艺品分享奖励开关：只接受布尔（fail-closed，不接受 "true"/1 之类）。
  if (Object.hasOwn(input || {}, "claimFlowerArtFirstShareReward")) {
    if (typeof input.claimFlowerArtFirstShareReward !== "boolean") {
      const err = new Error("Invalid claimFlowerArtFirstShareReward");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.claimFlowerArtFirstShareReward = input.claimFlowerArtFirstShareReward;
  }
  // 三批到达型奖励开关：只接受布尔（fail-closed，不接受 "true"/1 之类）。
  for (const key of [
    ...COLLECTION_REWARD_SETTING_KEYS,
    ...SIGN_CLAIM_SETTING_KEYS,
    ...TASK_EXTRA_SETTING_KEYS,
  ]) {
    if (!Object.hasOwn(input || {}, key)) continue;
    if (typeof input[key] !== "boolean") {
      const err = new Error(`Invalid ${key}`);
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings[key] = input[key];
  }
  // 累计档跟随主开关：主开关关时强制关（与 normalizeProfileSettings 同口径）。
  if (settings.claimDailySignReward !== true) settings.claimSignGradeReward = false;
  settings.autoSubmitOrdinaryResidentOrders = settings.autoSubmitOrdinaryResidentOrdersForLevelUp;
  // 未接线键在写入路径同样强制 false（与 normalizeProfileSettings 同口径，
  // 登记处见 work/system/setting-availability.mjs）：避免 patch 把一个 true 落到 profile 文件里，
  // 等将来接线上线后突然开始领东西。接线完成后这里自动不再生效。
  for (const key of listUnwiredSettingKeys()) {
    if (Object.hasOwn(settings, key)) settings[key] = false;
  }
  return settings;
}

function prepareProfileSettingsProtocolState(record, canonicalId, createSettingsEpoch) {
  const nextRecord = { ...record };
  let persisted = false;
  let settingsEpoch = record.settingsEpoch;
  if (!Object.hasOwn(record, "settingsEpoch")) {
    settingsEpoch = createSettingsEpoch();
    if (!isProtocolSettingsEpoch(settingsEpoch)) {
      throw profileSettingsStoreError(
        "PROFILE_SETTINGS_EPOCH_INVALID",
        "Settings epoch generator returned an invalid UUID v4",
      );
    }
    nextRecord.settingsEpoch = settingsEpoch;
    persisted = true;
  } else if (!isProtocolSettingsEpoch(settingsEpoch)) {
    throw profileSettingsStoreError(
      "PROFILE_SETTINGS_EPOCH_INVALID",
      "Profile settings epoch is invalid",
    );
  }

  const hasRevision = Object.hasOwn(record, "settingsRevision");
  const hasKeyRevisions = Object.hasOwn(record, "settingsKeyRevisions");
  let settingsRevision = 0;
  let settingsKeyRevisions = Object.fromEntries(
    PROFILE_SETTINGS_CANONICAL_KEYS.map((key) => [key, 0]),
  );
  if (!hasRevision && hasKeyRevisions) {
    throw profileSettingsStoreError(
      "PROFILE_SETTINGS_REVISION_INVALID",
      "Profile has key revisions without a profile settings revision",
    );
  }
  if (hasRevision) {
    if (!isProtocolSettingsRevision(record.settingsRevision)) {
      throw profileSettingsStoreError(
        "PROFILE_SETTINGS_REVISION_INVALID",
        "Profile settings revision is invalid",
      );
    }
    settingsRevision = Object.is(record.settingsRevision, -0)
      ? 0
      : record.settingsRevision;
    if (!hasKeyRevisions) {
      settingsKeyRevisions = Object.fromEntries(
        PROFILE_SETTINGS_CANONICAL_KEYS.map((key) => [key, settingsRevision]),
      );
      nextRecord.settingsKeyRevisions = settingsKeyRevisions;
      persisted = true;
    } else {
      if (!isPlainRecord(record.settingsKeyRevisions)) {
        throw profileSettingsStoreError(
          "PROFILE_SETTINGS_REVISION_INVALID",
          "Profile settings key revisions must be an object",
        );
      }
      const allowedKeys = new Set([
        ...PROFILE_SETTINGS_CANONICAL_KEYS,
        ...PROFILE_SETTINGS_LEGACY_REVISION_KEYS,
      ]);
      if (Object.keys(record.settingsKeyRevisions).some((key) => !allowedKeys.has(key))) {
        throw profileSettingsStoreError(
          "PROFILE_SETTINGS_REVISION_INVALID",
          "Profile settings key revisions contain an unknown key",
        );
      }
      settingsKeyRevisions = {};
      for (const key of PROFILE_SETTINGS_CANONICAL_KEYS) {
        const value = record.settingsKeyRevisions[key];
        if (isProtocolSettingsRevision(value) && value > settingsRevision) {
          throw profileSettingsStoreError(
            "PROFILE_SETTINGS_REVISION_INVALID",
            "A profile settings key revision exceeds the profile revision",
          );
        }
        settingsKeyRevisions[key] = isProtocolSettingsRevision(value)
          ? (Object.is(value, -0) ? 0 : value)
          : settingsRevision;
      }
      if (
        !protocolKeyRevisionsEqual(record.settingsKeyRevisions, settingsKeyRevisions)
        || Object.keys(record.settingsKeyRevisions).some(
          (key) => PROFILE_SETTINGS_LEGACY_REVISION_KEYS.has(key),
        )
      ) {
        nextRecord.settingsKeyRevisions = settingsKeyRevisions;
        persisted = true;
      }
    }
    if (Object.is(record.settingsRevision, -0)) {
      nextRecord.settingsRevision = 0;
      persisted = true;
    }
  }

  // 「看视频奖励默认开启」一次性迁移：在这里只是**投影到快照**，不设置 persisted ——
  // 协议层有「无变更不写 profile」的强约束（system-profile-settings-service.test.mjs 覆盖）。
  // 迁移值会在第一次真实写入（updateProfileSettings / 协议 patch 落盘）时随 merged 一起持久化。
  const migratedVideoRewards = migrateVideoRewardDefaults(record);
  if (migratedVideoRewards.changed) {
    // 只在内存里带上迁移结果：这样任何一次真实写入（协议 patch / rollback / updateProfileSettings）
    // 都会顺带把 true 值与迁移标记一起落盘，而"纯读"仍然一个字节都不写。
    nextRecord.settings = migratedVideoRewards.settings;
    nextRecord.settingsMigrations = migratedVideoRewards.settingsMigrations;
  }
  const settings = normalizeCanonicalSettings(nextRecord.settings);
  if (nextRecord.id !== canonicalId) {
    nextRecord.id = canonicalId;
    persisted = true;
  }
  return {
    record: nextRecord,
    persisted,
    snapshot: buildProtocolSnapshot(nextRecord, {
      settings,
      settingsEpoch,
      settingsRevision,
      settingsKeyRevisions,
    }),
  };
}

function hasProfileSettingsProtocolMarker(record) {
  return Boolean(
    record
    && [
      "settingsEpoch",
      "settingsRevision",
      "settingsKeyRevisions",
    ].some((key) => Object.hasOwn(record, key)),
  );
}

function copyProfileSettingsProtocolMarkers(record) {
  if (!record) return {};
  const markers = {};
  for (const key of [
    "settingsEpoch",
    "settingsRevision",
    "settingsKeyRevisions",
    "settingsMigrations",
  ]) {
    if (Object.hasOwn(record, key)) {
      markers[key] = (key === "settingsKeyRevisions" || key === "settingsMigrations")
        && isPlainRecord(record[key])
        ? { ...record[key] }
        : record[key];
    }
  }
  return markers;
}

function buildProtocolStoreResult(record, snapshot, persisted) {
  return {
    profile: toProfileSummary(record),
    snapshot: cloneProtocolSnapshot(snapshot),
    persisted,
  };
}

function buildProtocolSnapshot(record, snapshot) {
  return {
    settings: { ...snapshot.settings },
    settingsEpoch: snapshot.settingsEpoch,
    settingsRevision: snapshot.settingsRevision,
    settingsKeyRevisions: { ...snapshot.settingsKeyRevisions },
    profileUpdatedAt: record.updatedAt || null,
  };
}

function cloneProtocolSnapshot(snapshot) {
  return {
    settings: { ...snapshot.settings },
    settingsEpoch: snapshot.settingsEpoch,
    settingsRevision: snapshot.settingsRevision,
    settingsKeyRevisions: { ...snapshot.settingsKeyRevisions },
    profileUpdatedAt: snapshot.profileUpdatedAt || null,
  };
}

function normalizeCanonicalSettings(settings = {}) {
  const normalized = normalizeProfileSettings(settings);
  return Object.fromEntries(
    PROFILE_SETTINGS_CANONICAL_KEYS.map((key) => [key, normalized[key]]),
  );
}

function protocolSnapshotsEqual(left, right) {
  return Boolean(
    left
    && right
    && left.settingsEpoch === right.settingsEpoch
    && left.settingsRevision === right.settingsRevision
    && PROFILE_SETTINGS_CANONICAL_KEYS.every(
      (key) => (
        jsonScalarEqual(left.settings?.[key], right.settings?.[key])
        && left.settingsKeyRevisions?.[key] === right.settingsKeyRevisions?.[key]
      ),
    )
  );
}

function protocolKeyRevisionsEqual(left, right) {
  return (
    isPlainRecord(left)
    && Object.keys(left).length === PROFILE_SETTINGS_CANONICAL_KEYS.length
    && PROFILE_SETTINGS_CANONICAL_KEYS.every(
      (key) => left[key] === right[key],
    )
  );
}

function assertCompleteProtocolSnapshot(snapshot) {
  let normalizedSettings = null;
  try {
    normalizedSettings = snapshot?.settings
      ? normalizeCanonicalSettings(snapshot.settings)
      : null;
  } catch {
    normalizedSettings = null;
  }
  const valid = Boolean(
    snapshot
    && isPlainRecord(snapshot.settings)
    && Object.keys(snapshot.settings).length === PROFILE_SETTINGS_CANONICAL_KEYS.length
    && isProtocolSettingsEpoch(snapshot.settingsEpoch)
    && isProtocolSettingsRevision(snapshot.settingsRevision)
    && isPlainRecord(snapshot.settingsKeyRevisions)
    && Object.keys(snapshot.settingsKeyRevisions).length === PROFILE_SETTINGS_CANONICAL_KEYS.length
    && PROFILE_SETTINGS_CANONICAL_KEYS.every(
      (key) => (
        Object.hasOwn(snapshot.settings, key)
        && jsonScalarEqual(snapshot.settings[key], normalizedSettings?.[key])
        && Object.hasOwn(snapshot.settingsKeyRevisions, key)
        && isProtocolSettingsRevision(snapshot.settingsKeyRevisions[key])
        && snapshot.settingsKeyRevisions[key] <= snapshot.settingsRevision
      ),
    )
  );
  if (!valid) {
    throw new TypeError("A complete settings protocol snapshot is required");
  }
}

function assertCanonicalProtocolProfileId(id) {
  if (typeof id !== "string" || !id || sanitizeProfileId(id) !== id) {
    throw profileSettingsStoreError(
      "INVALID_PROFILE_ID_CANONICAL_FORM",
      "Profile ID must already be canonical",
    );
  }
}

function isProtocolSettingsEpoch(value) {
  return typeof value === "string" && PROFILE_SETTINGS_EPOCH_PATTERN.test(value);
}

function isProtocolSettingsRevision(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function isPlainRecord(value) {
  if (value == null || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function jsonScalarEqual(left, right) {
  return left === right || (Number.isNaN(left) && Number.isNaN(right));
}

function profileSettingsStoreError(code, message) {
  const error = new Error(message);
  error.code = code;
  error.statusCode = code === "INVALID_PROFILE_SETTINGS" ? 400 : 503;
  return error;
}

export function normalizeServerIdx(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

export function formatServerText(value) {
  const serverIdx = normalizeServerIdx(value);
  return serverIdx == null ? null : `区服 ${serverIdx}`;
}

function toProfileSummary(record, explicitCredentials = null) {
  const credentials = explicitCredentials || {
    PC_USER_ID: record.pcUserId || "",
    ...Object.fromEntries(SENSITIVE_FIELDS.map((field) => [field, record.secrets?.[field] ? "__protected__" : ""])),
  };
  const missingFields = getMissingCredentialFields(credentials);
  return {
    id: record.id,
    label: record.label || record.id,
    pcUserId: record.pcUserId || "",
    createdAt: record.createdAt || null,
    updatedAt: record.updatedAt || null,
    lastValidatedAt: record.lastValidatedAt || null,
    serverIdx: normalizeServerIdx(record.serverIdx ?? record.lastGsIdx),
    serverText: record.serverText || formatServerText(record.serverIdx ?? record.lastGsIdx),
    hasCredentials: missingFields.length === 0,
    missingFields,
    // 尚未落盘的迁移也要体现在投影里：老账号一打开控制台就看到"默认开启"的开关状态。
    settings: normalizeProfileSettings(migrateVideoRewardDefaults(record).settings),
  };
}
