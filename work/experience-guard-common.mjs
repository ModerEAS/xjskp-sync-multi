export const EXPERIENCE_GUARD_STATE_VERSION = 1;
export const EXPERIENCE_GUARD_REARM_VERSION = 1;
export const EXPERIENCE_GUARD_SETTLEMENT_RECOVERY_VERSION = 1;
export const SETTLEMENT_RECOVERY_MODE_FINGERPRINT = "fingerprint";
export const SETTLEMENT_RECOVERY_MODE_LEGACY_UNVERIFIED = "legacy-unverified";
const MAX_SETTLEMENT_OPERATOR_REASON_LENGTH = 500;

// 等级布防模式（账号设置 experienceGuardMode，枚举二选一，默认 protect）：
//   - protect：**现状行为**。0.5% 阈值 + 等级上限布防；等级越过 ceilingLevel 即熔断，
//     之后所有有经验动作全停，直到控制台人工「重新布防」。
//   - follow ：用户 2026-12-09 选定的「选项 C 放宽等级布防」。阈值按 0 处理（不卡升级），
//     等级正常上涨时自动把 armedLevel/ceilingLevel 跟到新等级（= 自动重新布防），不进入熔断。
//     **安全阀保留**：单次权威观察等级跳跃异常（默认 >= 2 级）或经验与等级自相矛盾时，
//     仍然熔断并停收益动作，等待人工重新布防（防「数据异常 / 封号前兆」）。
export const EXPERIENCE_GUARD_MODES = Object.freeze({
  PROTECT: "protect",
  FOLLOW: "follow",
});
export const DEFAULT_EXPERIENCE_GUARD_MODE = EXPERIENCE_GUARD_MODES.PROTECT;
// ---- follow 模式安全阀口径（用户 2026-12-09 拍板）------------------------------
// 背景：9905（测试号）放开等级后从 8 级一路涨，单轮涨 2~3 级是**正常现象**：
//   公会的解锁条件是 c_open.sys_fml.cnd = ["$mainTask","1150001"]，而
//   c_task_main#1150001 = 「等级提升至 13 级」——9905 卡在 8 级连公会都开不了，
//   所以「放开等级、让它升到 13 级以上」本身就是测试目标（公会/公会赛/森林能量）。
// 因此安全阀不能用「涨 1 级就熔断」的旧口径，两根标尺一起用：
//   1) 等级跳跃：一次权威观察内涨 >= 5 级才熔断（2~4 级视为低等级快速升级的常态）；
//   2) 经验倍数：单次动作带来的经验 >= 当前等级升级所需经验 × 10 才熔断。
//      依据：正常经验动作（花艺三线/任务奖励）单次只占本级所需经验的零点几个百分点；
//      即便「系统任务 173 条共 11489 经验」这种批量奖励，对 8 级所需 5000 经验也只有
//      ~2.3 倍；而异常回写/封号前兆常见的是一次动作灌进 10 万级经验（对 8 级 = 20 倍）。
//      → 倍数比绝对数值稳：等级越高，同样的绝对经验越不可能异常。
//      信号来源：observeAuthoritative 的 evidence.actualExpDelta（动作响应里的经验道具增量，
//      见 garden-state.mjs parseExperienceSettlementEvidence）；没有 evidence 时跳过这条。
//   3) 经验与等级自相矛盾（等级涨了但当前经验 >= 本级升级所需经验）也熔断。
// 任一条命中即 breached，follow 模式不会自动解除，必须人工「重新布防」。
// 两个阈值都可通过构造参数覆盖（maxAutoFollowLevelJump / maxAutoFollowExpMultiplier），
// 生产环境用默认值；测试和排障按需调整。
export const DEFAULT_EXPERIENCE_GUARD_MAX_AUTO_FOLLOW_LEVEL_JUMP = 5;
export const DEFAULT_EXPERIENCE_GUARD_MAX_AUTO_FOLLOW_EXP_MULTIPLIER = 10;

export function isValidExperienceGuardMode(value) {
  return value === EXPERIENCE_GUARD_MODES.PROTECT
    || value === EXPERIENCE_GUARD_MODES.FOLLOW;
}

export function normalizeExperienceGuardMode(
  value,
  fallback = DEFAULT_EXPERIENCE_GUARD_MODE,
) {
  if (isValidExperienceGuardMode(value)) return value;
  return isValidExperienceGuardMode(fallback)
    ? fallback
    : DEFAULT_EXPERIENCE_GUARD_MODE;
}

export function normalizeMaxAutoFollowLevelJump(value) {
  const number = Number(value);
  return Number.isInteger(number) && number >= 1
    ? number
    : DEFAULT_EXPERIENCE_GUARD_MAX_AUTO_FOLLOW_LEVEL_JUMP;
}

export function normalizeMaxAutoFollowExpMultiplier(value) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 1
    ? number
    : DEFAULT_EXPERIENCE_GUARD_MAX_AUTO_FOLLOW_EXP_MULTIPLIER;
}

// 从动作证据里取「这一次动作带来的经验增量」。
// 兼容 evidence.actualExpDelta（garden-state 的 canonical 字段）与 deduplicatedDelta（旧字段）。
export function readEvidenceExpGain(evidence) {
  if (!evidence || typeof evidence !== "object") return null;
  return nonNegativeNumber(evidence.actualExpDelta)
    ?? nonNegativeNumber(evidence.deduplicatedDelta)
    ?? null;
}

function finiteNumber(value, fallback = null) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

export function positiveLevel(value) {
  const number = finiteNumber(value, null);
  return number != null && number >= 0 ? Math.floor(number) : null;
}

export function nonNegativeNumber(value) {
  const number = finiteNumber(value, null);
  return number != null && number >= 0 ? number : null;
}

export function clone(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}

export function timestamp(nowFn) {
  return new Date(nowFn()).toISOString();
}

export function normalizeProfileId(profileId) {
  const value = String(profileId || "default").trim();
  if (!value || !/^[A-Za-z0-9._-]+$/.test(value)) {
    throw new TypeError("Invalid experience guard profile id");
  }
  return value;
}

export function normalizeSettlementRecoveryMode(value) {
  const mode = value == null || value === ""
    ? SETTLEMENT_RECOVERY_MODE_FINGERPRINT
    : String(value).trim();
  return [
    SETTLEMENT_RECOVERY_MODE_FINGERPRINT,
    SETTLEMENT_RECOVERY_MODE_LEGACY_UNVERIFIED,
  ].includes(mode)
    ? mode
    : null;
}

export function normalizeSettlementOperatorReason(value) {
  if (typeof value !== "string") return null;
  const reason = value.trim();
  if (!reason || reason.length > MAX_SETTLEMENT_OPERATOR_REASON_LENGTH) return null;
  return reason;
}

