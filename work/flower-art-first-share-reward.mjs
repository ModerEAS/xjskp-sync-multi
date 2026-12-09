import fs from "node:fs";
import { FLOWER_ART_FIRST_SHARE_IFACE, FLOWER_ART_FIRST_SHARE_SETTING_KEY, FLOWER_ART_FIRST_SHARE_DAILY_LIMIT, FLOWER_ART_FIRST_SHARE_MAX_PER_ROUND, buildFlowerArtFirstShareRewardReminder, resolveFlowerArtFirstShareRewardStatePath, loadFlowerArtFirstShareRewardState, trySaveState } from "./flower-art-first-share-state.mjs";
import { extractFlowerArtShareLedger, buildFlowerArtFirstShareArgs, isFlowerArtFirstShareRewardAwarded, planFlowerArtFirstShareReward, beginFlowerArtFirstShareAttempt, applyFlowerArtFirstShareClaimResult, recoverFlowerArtFirstSharePending, summarizeFlowerArtFirstShareRewardState } from "./flower-art-first-share-ledger.mjs";
export { FLOWER_ART_FIRST_SHARE_IFACE, FLOWER_ART_FIRST_SHARE_ID, FLOWER_ART_FIRST_SHARE_SETTING_KEY, FLOWER_ART_FIRST_SHARE_DAILY_LIMIT, FLOWER_ART_FIRST_SHARE_MAX_PER_ROUND, FLOWER_ART_FIRST_SHARE_STATE_VERSION, buildFlowerArtFirstShareRewardReminder, resolveFlowerArtFirstShareRewardStatePath, createEmptyFlowerArtFirstShareRewardState, normalizeFlowerArtFirstShareRewardState, loadFlowerArtFirstShareRewardState, saveFlowerArtFirstShareRewardState } from "./flower-art-first-share-state.mjs";
export { extractFlowerArtShareLedger, collectAttemptedArtIds, collectFlowerArtFirstShareCandidates, buildFlowerArtFirstShareArgs, isFlowerArtFirstShareRewardAwarded, countAttemptsForDay, planFlowerArtFirstShareReward, beginFlowerArtFirstShareAttempt, applyFlowerArtFirstShareClaimResult, recoverFlowerArtFirstSharePending, summarizeFlowerArtFirstShareRewardState } from "./flower-art-first-share-ledger.mjs";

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