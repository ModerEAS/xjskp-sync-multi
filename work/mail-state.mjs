import fs from "node:fs";
import { decodeConfigRows, findConfigTable } from "./flower-level-config.mjs";
import { getDefaultStaticConfigPath } from "./static-config-path.mjs";

// 邮件（系统/补偿/活动结算邮件）自动领取的状态判定。**纯函数**，不发请求。
// 完整客户端取证 / 经验归类依据 / "不领就永久丢"推导见 runtime/tmp/module-patch/impl-mail.md，此处只留结论：
//   · 接口：gs.mail.getList IArg={}；gs.mail.pick IArg={msId,allId}；gs.mail.pickOneKey IArg={}；
//     gs.mail.read / oper / del 同 pick 参数；gs.mail.delOneKey IArg={mode}。
//   · IMail：msId/allId（二选一非 0）、mode、tmpId、readDelHours、items=[[itemId,count]]、
//     cTime、eTime（过期）、isDel/isRead/isOper/isPick。
//   · 过期后服务端删邮件 ⇒ 未领附件永久丢失（eTime + c_mail.hours 168/720 实解 + #54/#55 文案）。
//   · 经验=道具 id 2；c_rwd 178 行含 [2,*] = 0 行，但服务端 IMailTmp.items 无法证否
//     ⇒ gs.mail.pick 归类「有经验需估算」，按 items 逐封估算后交给等级布防闸。
//   · 合规：只走邮件附件，不触发任何看视频入口；邮件内视频奖励按钮（ext.jumpType）只记录不实现。
export const MAIL_IFACES = Object.freeze({
  getList: "gs.mail.getList", pick: "gs.mail.pick", pickOneKey: "gs.mail.pickOneKey",
  read: "gs.mail.read", oper: "gs.mail.oper", del: "gs.mail.del", delOneKey: "gs.mail.delOneKey",
});

export const EXPERIENCE_ITEM_ID = 2;
export const YUANBAO_ITEM_ID = 1;
export const PEARL_ITEM_ID = 1006;
export const DEFAULT_EXPIRING_SOON_HOURS = 24;
export const DEFAULT_MAX_ACTIONS_PER_CYCLE = 8;
export const DEFAULT_MAIL_FAILURE_COOLDOWN_MS = 10 * 60 * 1000;
const MAIL_HAS_PICKED_PATTERN = /(?:^|[^A-Za-z0-9_])mail_hasPicked(?:$|[^A-Za-z0-9_])/;
// 带这些字段说明"要先付费/充值才能领"。协议层目前不存在（pick 的 IArg 只有 msId/allId），
// 属防御性规则：将来若服务端下发价格字段，一律跳过并留日志，绝不盲领。
const PAYMENT_FIELDS = ["cost", "price", "needRchg", "rchgId", "needPay", "payCost", "payReward"];
const HOUR_MS = 60 * 60 * 1000;
const configCache = new Map();

function toNumber(value, fallback = null) {
  if (value == null || value === "") return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function parseTimeMs(value) {
  if (value == null || value === "") return null;
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.getTime() : null;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    return value < 1_000_000_000_000 ? value * 1000 : value; // 秒级时间戳按秒转毫秒
  }
  const ms = Date.parse(String(value));
  return Number.isFinite(ms) ? ms : null;
}

/** 只读加载 c_mail（模板存活小时数、退款类模板）与 c_rwd 的 mail 分组附件（模板级次级预估）。 */
export function loadMailConfig(configPath = getDefaultStaticConfigPath()) {
  const key = String(configPath || "");
  if (configCache.has(key)) return configCache.get(key);
  const empty = {
    available: false, templateCount: 0, hoursByTemplate: new Map(),
    refundTemplateIds: new Set(), templateItems: new Map(), sourcePath: null,
  };
  if (!key || !fs.existsSync(key)) { configCache.set(key, empty); return empty; }
  try {
    const raw = JSON.parse(fs.readFileSync(key, "utf8"));
    const mailTable = findConfigTable(raw, "c_mail");
    const rwdTable = findConfigTable(raw, "c_rwd");
    const hoursByTemplate = new Map();
    const refundTemplateIds = new Set();
    let templateCount = 0;
    for (const row of mailTable ? decodeConfigRows(mailTable, "c_mail") : []) {
      const id = toNumber(row?.id, null);
      if (id == null || id < 0) continue; // id=-1 是 $reward 元数据行，不是邮件模板
      templateCount += 1;
      const hours = toNumber(row?.hours, null);
      if (hours > 0) hoursByTemplate.set(id, hours);
      if (/refund/i.test(String(row?.key ?? ""))) refundTemplateIds.add(id);
    }
    const templateItems = new Map();
    for (const row of rwdTable ? decodeConfigRows(rwdTable, "c_rwd") : []) {
      const groupId = toNumber(row?.mail, null);
      if (groupId == null || !Array.isArray(row?.items)) continue;
      templateItems.set(groupId, [...(templateItems.get(groupId) || []), row.items]);
    }
    const config = {
      available: templateCount > 0, templateCount, hoursByTemplate, refundTemplateIds, templateItems,
      sourcePath: mailTable ? key + ": c_mail + c_rwd" : null,
    };
    configCache.set(key, config);
    return config;
  } catch {
    configCache.set(key, empty);
    return empty;
  }
}

const LIST_PATHS = ["mailTot", "$mailTot"];
const unavailable = { ok: false, reason: "mail-list-unavailable", mails: [] };

/** 从 lazySync 取邮件列表；取不到就 ok=false（fail-closed：一封都不领）。 */
export function extractMailList(sync) {
  if (!sync || typeof sync !== "object") return unavailable;
  for (const name of LIST_PATHS) {
    const tot = sync[name];
    if (tot == null) continue;
    if (typeof tot !== "object" && !Array.isArray(tot)) continue;
    // IMailTot = { red, list, tmpMap, mailAll }：个人邮件在 list/map，全服邮件在 mailAll。
    // 2026-12-16 实机：9905 的几种邮件分散在这两处，只读 list/map 会把全服邮件当「找不到」。
    const mails = [];
    if (Array.isArray(tot)) {
      mails.push(...tot);
    } else {
      if (Array.isArray(tot.list)) mails.push(...tot.list);
      if (Array.isArray(tot.mailAll)) mails.push(...tot.mailAll);
      const map = tot.map;
      if (map && typeof map === "object" && !Array.isArray(map)) mails.push(...Object.values(map));
    }
    const hasKnownSource = Array.isArray(tot.list)
      || Array.isArray(tot.mailAll)
      || (tot.map && typeof tot.map === "object" && !Array.isArray(tot.map));
    if (!mails.length && !hasKnownSource) continue;
    // 同一封邮件可能既是 map 项又在 mailAll 里：按 allId/msId 去重，避免计划出两条同一个动作。
    const seen = new Set();
    const unique = [];
    for (const mail of mails) {
      if (!mail || typeof mail !== "object") continue;
      const key = (Number(mail.allId) || 0) + ":" + (Number(mail.msId) || 0);
      if (seen.has(key)) continue;
      seen.add(key);
      unique.push(mail);
    }
    return { ok: true, reason: null, mails: unique };
  }
  return unavailable;
}

function sumItemId(items, itemId) {
  if (!Array.isArray(items)) return 0;
  let total = 0;
  for (const entry of items) {
    if (!Array.isArray(entry) || entry.length < 2) continue;
    if (toNumber(entry[0], null) !== itemId) continue;
    const count = toNumber(entry[1], null);
    if (count != null && count > 0) total += count;
  }
  return total;
}

export const estimateMailExperience = (items) => sumItemId(items, EXPERIENCE_ITEM_ID);
export const estimateMailYuanbao = (items) => sumItemId(items, YUANBAO_ITEM_ID);
export const estimateMailPearl = (items) => sumItemId(items, PEARL_ITEM_ID);

// 过期时间：优先服务端 eTime；其次读后删除 readDelHours；最后用 c_mail.hours 兜底。
export function resolveMailExpiryAt(mail, config = null) {
  const exact = parseTimeMs(mail?.eTime);
  if (exact != null) return exact;
  const readDelHours = toNumber(mail?.readDelHours, null);
  const readAtMs = parseTimeMs(mail?.rTime);
  if (mail?.isRead === true && readDelHours > 0 && readAtMs != null) {
    return readAtMs + readDelHours * HOUR_MS;
  }
  const createdAt = parseTimeMs(mail?.cTime);
  const hours = toNumber(config?.hoursByTemplate?.get?.(toNumber(mail?.tmpId, null)), null);
  return createdAt != null && hours != null && hours > 0 ? createdAt + hours * HOUR_MS : null;
}

// skip 裁决：只看"这封该不该动"，与经验无关。
function decideSkip(mail, config) {
  if (mail?.isDel === true) return { reason: "mail-deleted" };
  if (mail?.isPick === true) return { reason: "mail-already-picked" };
  const items = Array.isArray(mail?.items) ? mail.items : [];
  if (!items.length) return { reason: "mail-no-attachment" };
  const paidEvidence = PAYMENT_FIELDS.filter((field) => mail?.[field] != null);
  if (paidEvidence.length) return { reason: "mail-requires-payment", paidEvidence };
  const hasNegative = items.some((entry) => Array.isArray(entry) && toNumber(entry[1], 0) < 0);
  const tmpId = toNumber(mail?.tmpId, null);
  const isRefund = /refund/i.test(String(mail?.tmpKey ?? ""))
    || (tmpId != null && config?.refundTemplateIds?.has?.(tmpId) === true);
  return isRefund || hasNegative ? { reason: "mail-refund-or-negative", items } : null;
}

// 经验上界：优先用服务端已解析的附件；附件缺失时退回 c_rwd 里该模板分组的附件（并集取和）。
function estimateExperienceWithSource(mail, items, config) {
  const serverExp = estimateMailExperience(items);
  if (serverExp > 0) return { estimatedExperience: serverExp, estimatedExperienceSource: "mail-items" };
  const groups = config?.templateItems?.get?.(Number(toNumber(mail?.tmpId, null))) || null;
  const configExp = groups ? groups.reduce((t, group) => t + estimateMailExperience(group), 0) : 0;
  return configExp > 0
    ? { estimatedExperience: configExp, estimatedExperienceSource: "c_rwd-mail-group" }
    : { estimatedExperience: 0, estimatedExperienceSource: "none" };
}

// claim / defer 裁决：只按"会不会把等级推过布防阈值"决定是否延后。
function decideClaim(mail, context) {
  const { nowMs, config, respectExperienceGuard, expiringSoonHours, experienceGuard } = context;
  const items = mail.items;
  const expiresAtMs = resolveMailExpiryAt(mail, config);
  const secondsLeft = expiresAtMs == null ? null : Math.max(0, Math.round((expiresAtMs - nowMs) / 1000));
  const expiringSoon = secondsLeft != null && secondsLeft <= expiringSoonHours * 3600;
  const estimate = estimateExperienceWithSource(mail, items, config);
  const action = {
    kind: "mailPick", iface: MAIL_IFACES.pick, expiresAtMs, secondsLeft, expiringSoon, ...estimate,
    estimatedYuanbao: estimateMailYuanbao(items),
    estimatedPearl: estimateMailPearl(items),
    items,
  };
  const claimReason = expiringSoon
    ? "mail-expiring-overrides-experience-guard"
    : "mail-claimable-free-attachment";
  // ── 临期邮件覆盖经验保护：**有意为之，不是 bug**（lead 2026-12-09 已批准保留）──
  // 取舍：两种损失不可逆性不对称。
  //   · 邮件过期 = 服务端连邮件一起删除，附件**永久丢失、不可恢复**；
  //   · 经验超保护线 = 只是「这一轮先不领」，邮件还在，下一轮经验空间变大后**仍可领取**。
  // 所以在「临期（≤ EXPIRING_SOON_HOURS，默认 24h）」这个唯一场景下，宁可冒一次破防风险
  // 也要把附件先领走；等级跳变风险见 docs/specs/2026-12-08-yuanbao-coverage/spec.md R2。
  // 非临期邮件仍然严格按 remainingToProtectionExp 延后（下面的 defer 分支），不做任何放宽。
  // 若将来要收紧：删掉本行的 `|| expiringSoon` 即可，但请同步更新 impl-mail.md §7 与测试用例 10。
  if (estimate.estimatedExperience <= 0 || respectExperienceGuard !== true || expiringSoon) {
    return { decision: "claim", action: { ...action, reason: claimReason } };
  }
  if (!experienceGuard || typeof experienceGuard !== "object") {
    return { decision: "defer", action: { ...action, reason: "mail-experience-guard-unknown" } };
  }
  const limit = toNumber(experienceGuard.remainingToProtectionExp, null);
  const blocked = experienceGuard.blocked === true || limit == null
    || estimate.estimatedExperience > limit;
  return blocked
    ? { decision: "defer", action: { ...action, reason: "mail-experience-guard-deferred" } }
    : { decision: "claim", action: { ...action, reason: claimReason } };
}

function classifyMail(mail, context) {
  // allId 非 0 时 msId 归零，复刻客户端 _onWashMbData_b；请求体两个字段都要给。
  const allId = toNumber(mail?.allId, 0) || 0;
  const msId = allId ? 0 : toNumber(mail?.msId, 0) || 0;
  const base = {
    mailKey: String(msId) + ":" + String(allId), msId, allId, tmpId: toNumber(mail?.tmpId, null),
  };
  const skip = decideSkip(mail, context.config);
  if (skip) return { ...base, decision: "skip", ...skip };
  const verdict = decideClaim(mail, context);
  return {
    ...base,
    decision: verdict.decision,
    action: { ...verdict.action, args: { msId, allId }, mailKey: base.mailKey, tmpId: base.tmpId },
  };
}

function buildSummaryText(claimable, deferred, expiringSoonCount, maxActionsPerCycle) {
  if (!claimable.length) {
    const extra = deferred.length ? "，另 " + deferred.length + " 封因等级布防延后" : "";
    return "无带免费附件的待领邮件" + extra;
  }
  const yuanbao = claimable.reduce((t, action) => t + action.estimatedYuanbao, 0);
  const experience = claimable.reduce((t, action) => t + action.estimatedExperience, 0);
  return "可领 " + claimable.length + " 封（本轮上限 " + maxActionsPerCycle + "，临期 "
    + expiringSoonCount + " 封，元宝 " + yuanbao + "，经验 " + experience + "）";
}

function buildUnknownPlan(config, reason, maxActionsPerCycle) {
  return {
    ok: false, reason, status: "unknown", statusText: "邮件数据未知",
    reasonText: "未读到 mailTot（gs.mail.getList 未执行或同步缺失），本轮不领取任何邮件",
    actions: [], pendingActions: [], skipped: [], deferred: [],
    totals: { claimable: 0, expiringSoonCount: 0, claimableYuanbao: 0, claimableExperience: 0 },
    configAvailable: config.available, configSourcePath: config.sourcePath, maxActionsPerCycle,
  };
}

const expirySortKey = (expiresAtMs) => (expiresAtMs == null ? Number.MAX_SAFE_INTEGER : expiresAtMs);

/** 主入口：输入 lazySync + 配置/布防状态，输出本轮的领取动作、跳过与延后清单。 */
export function planMailClaims(sync, options = {}) {
  const config = options.config || loadMailConfig(options.configPath);
  const maxActionsPerCycle = Math.max(1, toNumber(options.maxActionsPerCycle, DEFAULT_MAX_ACTIONS_PER_CYCLE));
  const context = {
    nowMs: toNumber(options.nowMs, Date.now()),
    config,
    respectExperienceGuard: options.respectExperienceGuard !== false,
    expiringSoonHours: toNumber(options.expiringSoonHours, DEFAULT_EXPIRING_SOON_HOURS),
    experienceGuard: options.experienceGuard ?? null,
  };
  const list = extractMailList(sync);
  if (!list.ok) return buildUnknownPlan(config, list.reason, maxActionsPerCycle);
  const claimable = [];
  const skipped = [];
  const deferred = [];
  for (const mail of list.mails) {
    const result = classifyMail(mail, context);
    if (result.decision === "claim") claimable.push(result.action);
    else if (result.decision === "defer") deferred.push(result.action);
    else {
      skipped.push({
        mailKey: result.mailKey, tmpId: result.tmpId, reason: result.reason,
        paidEvidence: result.paidEvidence || [], items: result.items || [],
      });
    }
  }
  // 临期优先：按过期时间升序，eTime 未知的排最后。
  claimable.sort((left, right) => expirySortKey(left.expiresAtMs) - expirySortKey(right.expiresAtMs));
  const expiringSoonCount = claimable.filter((action) => action.expiringSoon).length;
  const actions = claimable.slice(0, maxActionsPerCycle);
  return {
    ok: true, reason: null,
    status: claimable.length ? "ready" : "idle",
    statusText: claimable.length ? "可领取" : "无待领邮件",
    reasonText: buildSummaryText(claimable, deferred, expiringSoonCount, maxActionsPerCycle),
    actions, pendingActions: actions, skipped, deferred,
    totals: {
      claimable: claimable.length, expiringSoonCount,
      claimableYuanbao: claimable.reduce((t, action) => t + action.estimatedYuanbao, 0),
      claimableExperience: claimable.reduce((t, action) => t + action.estimatedExperience, 0),
      deferredCount: deferred.length, skippedCount: skipped.length,
    },
    configAvailable: config.available, configSourcePath: config.sourcePath, maxActionsPerCycle,
  };
}

/** 本轮实际要执行的条数（供 dryrun 的 --max 覆盖用）。 */
export function getMailClaimActions(plan, options = {}) {
  const actions = Array.isArray(plan?.actions) ? plan.actions : [];
  const maxActions = toNumber(options.maxActions, null);
  return maxActions != null && maxActions >= 0 ? actions.slice(0, maxActions) : actions;
}

/** 失败冷却：按 mailKey 记账，冷却期内不再重试同一封（参照 benefitBoxFailureUntil）。 */
export function createMailFailureCooldown({ cooldownMs = DEFAULT_MAIL_FAILURE_COOLDOWN_MS } = {}) {
  const until = new Map();
  const terminal = new Set();
  const windowMs = Math.max(0, toNumber(cooldownMs, DEFAULT_MAIL_FAILURE_COOLDOWN_MS));
  return {
    windowMs,
    get size() { return until.size; },
    get terminalSize() { return terminal.size; },
    isBlocked(mailKey, nowMs = Date.now()) {
      const blockedUntil = until.get(String(mailKey));
      return Boolean(blockedUntil && blockedUntil > nowMs);
    },
    markFailure(mailKey, nowMs = Date.now()) { until.set(String(mailKey), nowMs + windowMs); },
    clear(mailKey) { until.delete(String(mailKey)); },
    // 已确认的终态只在本进程兜底（持久化在独立哈希账本）；成功领取不会清除它。
    isTerminal(mailKey) { return terminal.has(String(mailKey)); },
    markTerminal(mailKey) { terminal.add(String(mailKey)); },
  };
}

function collectMailErrorText(error) {
  const parts = [];
  if (typeof error?.message === "string") parts.push(error.message);
  if (typeof error?.errMsg === "string") parts.push(error.errMsg);
  else if (error?.errMsg && typeof error.errMsg === "object") {
    try { parts.push(JSON.stringify(error.errMsg)); } catch {}
  }
  return parts.join("\n");
}

// 只认服务器明确的「邮件附件已领取」终态（$mail_hasPicked）；网络/未知/泛化失败一律不算。
export function isMailAlreadyPickedError(error) {
  return MAIL_HAS_PICKED_PATTERN.test(collectMailErrorText(error));
}
