import fs from "node:fs";
import path from "node:path";

/**
 * 「首次制作花艺品」分享/看视频奖励（c_share[6]）—— 自动领取实现。
 *
 * ── 触发粒度（决定性证据，2026-12-09 复核） ────────────────────────────────
 * 1) 配置实解（findLatestStaticConfigPath + decodeConfigRows，35eb7）：
 *    c_share[6] = { name:"首次制作花艺品分享", tag:"sharingArtProduce",
 *      limitType:1, limit:999, hasShare:1, shareVideoConv:1,
 *      award:[[7,5],[1,5],[11,1000]] } → 水滴5 + 元宝5 + 金币1000；limitType=1 按天重置。
 * 2) **按 artId（花艺品）**，不是按花瓶、不是按件：
 *    - c_flowerVase 130 行全部带 shareId:6（每种花瓶都指向同一个分享配置）；
 *    - 客户端 PFlowerArtFinishDlg（game-pkg-latest/tar/game.js @1032986..@1035000）的
 *      d.artId 由 PFlowerArtDlg._onPlayEnd 传入 {artId:_curArtId, customerData, _isNew}，
 *      _tap_btn_share / _tap_btn_ad 里 "var n={opType:2,id:o}; e.UT.share(6,n,...)"，
 *      o = d.artId ⇒ **ext.id = artId**。
 * 3) 弹窗条件（PFlowerArtFinishDlg._onEnter）：
 *    "if (-1 == (e.flowerArtCtrl.d.sRecvList||[]).indexOf(artId) && (isCanShare(6)||isCanAd(6)))"
 *    ⇒ **只有该 artId 不在 sRecvList 里才弹**，且还要过 isCanShare/isCanAd
 *      （= sysOpenCtrl.isOpen("share_ArtProduce") && UT.shareOverRwd(6)==false）。
 *    所以「制作花艺品」本身不弹，**首次制作某个 artId 才弹一次**。
 * 4) 服务端账本：G.IFlowerArt = {uid, exp, makeList, sRecvList}（mo.DS.setSingle @7971850），
 *    经 IFlowerArtTot 挂在同步包 flowerArtTot.flowerArt 上（_onSyncData @8372414：
 *    "var r=e.flowerArtTot; r&&r.flowerArt&&this.setData(r.flowerArt)"）。
 *    ⇒ **可以直接从同步包判定「哪些 artId 还没领」= makeList − sRecvList**。
 *    这与 c_share[6].limit=999 的「按天重置全局计数」并不矛盾：sRecvList 是
 *    **按 artId 的一次性账本**（全局 999 只是兜底上限，现实中远达不到）。
 *
 * ── 幂等（用户硬要求：发过了就不要再发一次） ───────────────────────────────
 * A. 候选 = makeList − sRecvList − 本地已尝试集合；账本未知（无 makeList）时**不发**。
 * B. 发请求前先把 artId 写进 pending（runtime/system/flower-art-share/<profileId>.json），
 *    请求中崩溃 → 下次启动只会把该 artId 记成「已尝试、结果未知」，**绝不重发**。
 * C. 单轮最多 1 次请求；每天最多 5 次（env 可调）——即使有上百个候选也绝不批量刷。
 * D. 服务端受理但未发奖（响应无 $usrTot）= 已领过/被静默忽略，**照样记已尝试**，不重试。
 *
 * ── 风险（必须保留） ────────────────────────────────────────────────────────
 * 本实现绕过平台分享/广告 SDK 直接发 RPC，等于让广告主白付曝光费，违反平台规则与
 * 用户协议，存在被风控/封禁的风险。用户已决策：看视频/分享类奖励**默认开启**、
 * 控制台可逐项关闭（claimFlowerArtFirstShareReward=false）。
 */

export const FLOWER_ART_FIRST_SHARE_IFACE = "gs.usr.share";
export const FLOWER_ART_FIRST_SHARE_ID = 6;
export const FLOWER_ART_FIRST_SHARE_SETTING_KEY = "claimFlowerArtFirstShareReward";
export const FLOWER_ART_FIRST_SHARE_DAILY_LIMIT = 5;
export const FLOWER_ART_FIRST_SHARE_MAX_PER_ROUND = 1;
export const FLOWER_ART_FIRST_SHARE_STATE_VERSION = 1;
const MAX_KEPT_ATTEMPTS = 500;
const PROFILE_ID_PATTERN = /^[A-Za-z0-9._-]+$/;
const LEDGER_HOLDER_PATHS = [
  ["flowerArtTot", "flowerArt"],
  ["flowerArtTot"],
  ["flowerArt"],
];

/** 首次制作花艺品分享奖励的中文人话提醒（阶段三：控制台/日志提示） */
export function buildFlowerArtFirstShareRewardReminder(artName) {
  if (artName == null || artName === "") return null;
  return "刚做出新的花艺品「" + String(artName) + "」：游戏里会弹"
    + "「分享/看视频领 元宝5 + 水滴5 + 金币1000」，关掉就没了；"
    + "协议层只能按 artId 补一次，想拿请手动点一下。";
}

function finiteArtId(value) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

function localDayKey(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (!date || Number.isNaN(date.getTime())) return null;
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return date.getFullYear() + "-" + month + "-" + day;
}

/**
 * 状态文件路径：默认 runtime/system/flower-art-share/<profileId>.json
 * （与 level-up-share-rewards / experience-guards 同构）。
 */
export function resolveFlowerArtFirstShareRewardStatePath({ statePath, settingsPath, profileId } = {}) {
  if (statePath) return path.resolve(String(statePath));
  if (!settingsPath) return null;
  const normalizedProfileId = String(profileId || "default").trim();
  if (!normalizedProfileId || !PROFILE_ID_PATTERN.test(normalizedProfileId)) {
    throw new TypeError("Invalid flower art first share reward profile id");
  }
  const runtimeDir = path.dirname(path.dirname(path.resolve(String(settingsPath))));
  return path.join(runtimeDir, "system", "flower-art-share", normalizedProfileId + ".json");
}

export function createEmptyFlowerArtFirstShareRewardState(profileId = null) {
  return {
    version: FLOWER_ART_FIRST_SHARE_STATE_VERSION,
    profileId: profileId ? String(profileId) : null,
    // 崩溃恢复：发请求前写入，请求结束后清空。非 null 表示「这条 artId 结果未知」。
    pending: null,
    attempts: [],
    updatedAt: null,
  };
}

function normalizeAttemptEntry(entry) {
  if (!entry || typeof entry !== "object") return null;
  const artId = finiteArtId(entry.artId);
  if (artId == null) return null;
  return {
    artId,
    at: typeof entry.at === "string" && entry.at ? entry.at : null,
    awarded: entry.awarded === true,
    error: typeof entry.error === "string" && entry.error ? entry.error : null,
  };
}

function normalizePending(entry) {
  if (!entry || typeof entry !== "object") return null;
  const artId = finiteArtId(entry.artId);
  if (artId == null) return null;
  return { artId, at: typeof entry.at === "string" && entry.at ? entry.at : null };
}

export function normalizeFlowerArtFirstShareRewardState(raw, { profileId = null } = {}) {
  const state = createEmptyFlowerArtFirstShareRewardState(profileId);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return state;
  state.pending = normalizePending(raw.pending);
  if (Array.isArray(raw.attempts)) {
    state.attempts = raw.attempts.map(normalizeAttemptEntry).filter(Boolean).slice(-MAX_KEPT_ATTEMPTS);
  }
  state.updatedAt = typeof raw.updatedAt === "string" ? raw.updatedAt : null;
  return state;
}

export function loadFlowerArtFirstShareRewardState({ fileSystem = fs, statePath, profileId = null } = {}) {
  const empty = createEmptyFlowerArtFirstShareRewardState(profileId);
  if (!statePath) return { state: empty, corrupted: false };
  try {
    const raw = fileSystem.readFileSync(statePath, "utf8");
    return {
      state: normalizeFlowerArtFirstShareRewardState(JSON.parse(raw), { profileId }),
      corrupted: false,
    };
  } catch (error) {
    if (error?.code === "ENOENT") return { state: empty, corrupted: false };
    return { state: empty, corrupted: true };
  }
}

function atomicWriteJsonSync(fileSystem, filePath, value) {
  const text = JSON.stringify(value, null, 2) + "\n";
  const temporaryPath = filePath + "." + process.pid + "." + Date.now() + "."
    + Math.random().toString(16).slice(2) + ".tmp";
  fileSystem.mkdirSync(path.dirname(filePath), { recursive: true });
  try {
    fileSystem.writeFileSync(temporaryPath, text, "utf8");
    fileSystem.renameSync(temporaryPath, filePath);
  } finally {
    try {
      fileSystem.rmSync(temporaryPath, { force: true });
    } catch {
      // 临时文件清理失败不影响主流程
    }
  }
}

export function saveFlowerArtFirstShareRewardState({ fileSystem = fs, statePath, state } = {}) {
  if (!statePath) return false;
  atomicWriteJsonSync(fileSystem, statePath, state);
  return true;
}

/** 落盘 + 失败只告警（不抛）：调用方需要自己判断「是否允许继续发请求」。 */
function trySaveState({ fileSystem, statePath, state, warn }) {
  if (!statePath) return true;
  try {
    saveFlowerArtFirstShareRewardState({ fileSystem, statePath, state });
    return true;
  } catch (error) {
    warn({
      step: "flowerArtFirstShareRewardStateWriteFailed",
      statePath,
      message: String(error?.message || error),
    });
    return false;
  }
}

/**
 * 从同步包提取花艺品账本。
 * - madeArtIds：flowerArtTot.flowerArt.makeList（已制作过的 artId）
 * - receivedArtIds：flowerArtTot.flowerArt.sRecvList（服务端「首次分享奖励已领」账本）
 * - known=false 表示同步包里没有 makeList ⇒ 无法判定候选 ⇒ 调用方必须不发请求。
 */
export function extractFlowerArtShareLedger(sync) {
  const empty = {
    known: false,
    receivedKnown: false,
    sourcePath: null,
    madeArtIds: new Set(),
    receivedArtIds: new Set(),
  };
  if (!sync || typeof sync !== "object") return empty;

  let holder = null;
  let sourcePath = null;
  for (const segments of LEDGER_HOLDER_PATHS) {
    let cursor = sync;
    let found = true;
    for (const segment of segments) {
      if (!cursor || typeof cursor !== "object" || !Object.hasOwn(cursor, segment)) {
        found = false;
        break;
      }
      cursor = cursor[segment];
    }
    if (found && cursor && typeof cursor === "object") {
      holder = cursor;
      sourcePath = segments.join(".") + ".makeList";
      break;
    }
  }
  if (!holder) return empty;
  if (!Object.hasOwn(holder, "makeList")) return empty;
  if (!Array.isArray(holder.makeList)) return empty;

  const madeArtIds = new Set();
  for (const entry of holder.makeList) {
    const artId = finiteArtId(entry);
    if (artId != null) madeArtIds.add(artId);
  }
  const receivedArtIds = new Set();
  // 客户端同口径：(e.flowerArtCtrl.d.sRecvList||[]) —— 缺失即空数组。
  const receivedKnown = Object.hasOwn(holder, "sRecvList") && Array.isArray(holder.sRecvList);
  if (receivedKnown) {
    for (const entry of holder.sRecvList) {
      const artId = finiteArtId(entry);
      if (artId != null) receivedArtIds.add(artId);
    }
  }
  return { known: true, receivedKnown, sourcePath, madeArtIds, receivedArtIds };
}

/** 已尝试过的 artId 集合（attempts + 崩溃残留 pending 都算）。 */
export function collectAttemptedArtIds(state) {
  const out = new Set();
  for (const entry of state?.attempts || []) {
    const artId = finiteArtId(entry?.artId);
    if (artId != null) out.add(artId);
  }
  const pendingArtId = finiteArtId(state?.pending?.artId);
  if (pendingArtId != null) out.add(pendingArtId);
  return out;
}

/**
 * 候选 = 已制作 − 服务端已领 − 本地已尝试。
 * 升序返回（artId 小的先领，行为稳定、便于测试与复盘）。
 */
export function collectFlowerArtFirstShareCandidates({ ledger, state } = {}) {
  if (!ledger?.known) return [];
  const attempted = collectAttemptedArtIds(state);
  const out = [];
  for (const rawArtId of ledger.madeArtIds) {
    // 防御：账本理论上已归一化，但调用方可能传入未经 extract 的集合。
    const artId = finiteArtId(rawArtId);
    if (artId == null) continue;
    if (ledger.receivedArtIds.has(artId)) continue;
    if (attempted.has(artId)) continue;
    out.push(artId);
  }
  return out.sort((a, b) => a - b);
}

/** 客户端 PC 端真实发送形态：shareId=6，ext={opType:1, id:artId}。 */
export function buildFlowerArtFirstShareArgs(artId) {
  if (typeof artId !== "number" || !Number.isSafeInteger(artId) || artId <= 0) {
    throw new TypeError("artId must be a positive integer");
  }
  return { shareId: FLOWER_ART_FIRST_SHARE_ID, ext: { opType: 1, id: artId } };
}

/** 服务端「真的发奖」判据：响应里带 $usrTot；只有 taskTot/shareTot 表示受理但不发。 */
export function isFlowerArtFirstShareRewardAwarded(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
    && Object.hasOwn(value, "$usrTot");
}

export function countAttemptsForDay(state, nowMs = Date.now()) {
  const todayKey = localDayKey(nowMs);
  if (!todayKey) return 0;
  return (state?.attempts || []).filter((entry) => localDayKey(entry.at) === todayKey).length;
}

/**
 * 判定本轮是否需要发送领取请求（纯函数）。
 * 顺序很重要：账本未知 > 设置关闭 > 无候选 > 当日上限。
 * @returns {{action:"skip"|"claim", reason:string, artId:number|null, candidates:number[], nextState:object}}
 */
export function planFlowerArtFirstShareReward({
  state,
  ledger,
  enabled,
  nowMs = Date.now(),
  dailyLimit = FLOWER_ART_FIRST_SHARE_DAILY_LIMIT,
} = {}) {
  const current = normalizeFlowerArtFirstShareRewardState(state, {
    profileId: state?.profileId ?? null,
  });
  const nextState = { ...current, attempts: [...current.attempts] };
  const skip = (reason, candidates = []) => ({
    action: "skip",
    reason,
    artId: null,
    candidates,
    nextState,
  });

  if (!ledger?.known) return skip("ledger-unknown");
  const candidates = collectFlowerArtFirstShareCandidates({ ledger, state: current });
  if (enabled !== true) return skip("disabled", candidates);
  if (candidates.length === 0) return skip("no-candidate", candidates);
  const attemptsToday = countAttemptsForDay(current, nowMs);
  if (attemptsToday >= dailyLimit) return skip("daily-limit-reached", candidates);
  return { action: "claim", reason: "first-made-art", artId: candidates[0], candidates, nextState };
}

/** 阶段一（请求前落盘）：登记 pending，保证崩溃后不再重发。 */
export function beginFlowerArtFirstShareAttempt(state, { artId, at = new Date().toISOString() } = {}) {
  const current = normalizeFlowerArtFirstShareRewardState(state, {
    profileId: state?.profileId ?? null,
  });
  const normalizedArtId = finiteArtId(artId);
  if (normalizedArtId == null) return current;
  return {
    ...current,
    pending: { artId: normalizedArtId, at: String(at) },
    updatedAt: String(at),
  };
}

/** 阶段二（请求后落盘）：记录结果并清空 pending。成功/静默未发奖/失败都算一次「尝试」。 */
export function applyFlowerArtFirstShareClaimResult(state, {
  artId,
  at = new Date().toISOString(),
  awarded = false,
  error = null,
} = {}) {
  const current = normalizeFlowerArtFirstShareRewardState(state, {
    profileId: state?.profileId ?? null,
  });
  const normalizedArtId = finiteArtId(artId);
  if (normalizedArtId == null) return current;
  const attempts = [
    ...current.attempts,
    {
      artId: normalizedArtId,
      at: String(at),
      awarded: awarded === true,
      error: error ? String(error).slice(0, 300) : null,
    },
  ].slice(-MAX_KEPT_ATTEMPTS);
  return { ...current, pending: null, attempts, updatedAt: String(at) };
}

/**
 * 崩溃恢复：pending 非 null 表示「已发过请求但结果未知」。
 * 按用户硬要求（发过了就不要再发），一律当作已尝试：不重发、不计成功。
 */
export function recoverFlowerArtFirstSharePending(state, { at = new Date().toISOString() } = {}) {
  const current = normalizeFlowerArtFirstShareRewardState(state, {
    profileId: state?.profileId ?? null,
  });
  if (!current.pending) return { state: current, recovered: null };
  const recovered = { ...current.pending };
  const next = applyFlowerArtFirstShareClaimResult(current, {
    artId: recovered.artId,
    at,
    awarded: false,
    error: "pending-unresolved",
  });
  return { state: next, recovered };
}

export function summarizeFlowerArtFirstShareRewardState(state, {
  nowMs = Date.now(),
  dailyLimit = FLOWER_ART_FIRST_SHARE_DAILY_LIMIT,
} = {}) {
  const current = normalizeFlowerArtFirstShareRewardState(state, {
    profileId: state?.profileId ?? null,
  });
  const attemptsToday = countAttemptsForDay(current, nowMs);
  return {
    attemptsToday,
    remainingToday: Math.max(0, dailyLimit - attemptsToday),
    dailyLimit,
    totalAttempts: current.attempts.length,
    awardedCount: current.attempts.filter((entry) => entry.awarded === true).length,
    pending: current.pending,
    lastAttempt: current.attempts[current.attempts.length - 1] || null,
  };
}

/**
 * 事件驱动入口（dryrun 每轮同步后调用一次）：
 *   1) 读持久化状态；2) 崩溃恢复 pending；3) 纯函数判定；
 *   4) 需要时**最多发 1 个** gs.usr.share；5) 两阶段落盘。
 * 任何异常都被吞掉并只记日志，不阻塞自动化主循环（与本仓库 video-reward 接线一致）。
 *
 * @returns {Promise<{action:string, reason:string, artId:number|null, awarded:boolean|null,
 *   candidates:number[], reminder:string|null, responseKeys:string[]|null, statePath:string|null}>}
 */
export async function maybeClaimFlowerArtFirstShareReward({
  request,
  settings,
  sync,
  profileId = null,
  statePath,
  settingsPath,
  nowMs = Date.now(),
  dailyLimit = FLOWER_ART_FIRST_SHARE_DAILY_LIMIT,
  maxPerRound = FLOWER_ART_FIRST_SHARE_MAX_PER_ROUND,
  fileSystem = fs,
  log = () => {},
  warn = () => {},
  resolveArtName = null,
} = {}) {
  // 缺省即开启（用户决策：看视频/分享类默认开），只有显式 false 才关闭。
  const enabled = settings?.[FLOWER_ART_FIRST_SHARE_SETTING_KEY] !== false;
  const resolvedStatePath = resolveFlowerArtFirstShareRewardStatePath({
    statePath,
    settingsPath,
    profileId,
  });
  const { state, corrupted } = loadFlowerArtFirstShareRewardState({
    fileSystem,
    statePath: resolvedStatePath,
    profileId,
  });
  if (corrupted) {
    warn({ step: "flowerArtFirstShareRewardStateInvalid", statePath: resolvedStatePath });
  }

  // 崩溃恢复优先于一切判定：pending 存在说明上次已经发出去过，绝不重发。
  const recoveredResult = recoverFlowerArtFirstSharePending(state, {
    at: new Date(Number(nowMs)).toISOString(),
  });
  let nextState = recoveredResult.state;
  if (recoveredResult.recovered) {
    warn({
      step: "flowerArtFirstShareRewardPendingRecovered",
      artId: recoveredResult.recovered.artId,
      at: recoveredResult.recovered.at,
      action: "treated-as-attempted",
    });
    trySaveState({ fileSystem, statePath: resolvedStatePath, state: nextState, warn });
  }

  const ledger = extractFlowerArtShareLedger(sync);
  const plan = planFlowerArtFirstShareReward({
    state: nextState,
    ledger,
    enabled,
    nowMs,
    dailyLimit,
  });
  nextState = plan.nextState;
  const reminder = plan.artId == null
    ? null
    : buildFlowerArtFirstShareRewardReminder(
      resolveArtName ? resolveArtName(plan.artId) : String(plan.artId),
    );

  if (plan.action !== "claim" || maxPerRound < 1) {
    const reason = maxPerRound < 1 ? "round-cap" : plan.reason;
    log({
      step: "flowerArtFirstShareRewardSkip",
      reason,
      artId: plan.artId,
      candidates: plan.candidates.length,
      enabled,
      ledgerKnown: ledger.known,
      ledgerSourcePath: ledger.sourcePath,
    });
    return {
      action: "skip",
      reason,
      artId: plan.artId,
      awarded: null,
      candidates: plan.candidates,
      reminder: null,
      responseKeys: null,
      statePath: resolvedStatePath,
    };
  }

  const args = buildFlowerArtFirstShareArgs(plan.artId);
  // ── 阶段一：请求前先把 artId 写进 pending（请求中崩溃 → 下次只记未知结果，不重发）
  const attemptedAt = new Date(Number(nowMs)).toISOString();
  nextState = beginFlowerArtFirstShareAttempt(nextState, { artId: plan.artId, at: attemptedAt });
  // 落盘失败必须放弃本次请求：否则崩溃后无法保证不重发。
  if (!trySaveState({ fileSystem, statePath: resolvedStatePath, state: nextState, warn })) {
    return {
      action: "skip",
      reason: "state-write-failed",
      artId: plan.artId,
      awarded: null,
      candidates: plan.candidates,
      reminder: null,
      responseKeys: null,
      statePath: resolvedStatePath,
    };
  }

  log({
    step: "flowerArtFirstShareRewardClaimPlan",
    iface: FLOWER_ART_FIRST_SHARE_IFACE,
    args,
    artId: plan.artId,
    candidates: plan.candidates.length,
    reason: plan.reason,
  });
  let awarded = false;
  let error = null;
  let responseKeys = null;
  try {
    const result = await request(
      FLOWER_ART_FIRST_SHARE_IFACE,
      args,
      "flower art first share reward claim failed",
    );
    const value = result?.value;
    responseKeys = value && typeof value === "object" && !Array.isArray(value)
      ? Object.keys(value).slice(0, 24)
      : null;
    awarded = isFlowerArtFirstShareRewardAwarded(value);
  } catch (requestError) {
    error = String(requestError?.message || requestError);
  }
  // ── 阶段二：记录结果并清空 pending
  nextState = applyFlowerArtFirstShareClaimResult(nextState, {
    artId: plan.artId,
    at: attemptedAt,
    awarded,
    error,
  });
  trySaveState({ fileSystem, statePath: resolvedStatePath, state: nextState, warn });
  if (error) {
    warn({
      step: "flowerArtFirstShareRewardClaimFailed",
      shareId: args.shareId,
      ext: args.ext,
      artId: plan.artId,
      message: error,
    });
  } else {
    log({
      step: "flowerArtFirstShareRewardClaim",
      shareId: args.shareId,
      ext: args.ext,
      artId: plan.artId,
      ok: true,
      awarded,
      awardedText: awarded
        ? "真实发奖（响应含 $usrTot）"
        : "服务端已受理但未发奖（响应无 $usrTot，该花艺品可能已领过）",
      responseKeys,
    });
  }
  log({
    step: "flowerArtFirstShareRewardSummary",
    ...summarizeFlowerArtFirstShareRewardState(nextState, { nowMs, dailyLimit }),
  });
  return {
    action: "claim",
    reason: error ? "claim-failed" : awarded ? "claimed" : "accepted-without-award",
    artId: plan.artId,
    awarded,
    candidates: plan.candidates,
    reminder,
    responseKeys,
    statePath: resolvedStatePath,
  };
}