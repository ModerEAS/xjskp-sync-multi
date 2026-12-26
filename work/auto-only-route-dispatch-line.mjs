// AUTO_ONLY 双阶段入口调度线（第 28 批，2026-12-26，task-253 rev36）。
//
// 从 inspect-garden-dryrun.mjs 的 mainInternal 原样搬出 18 个同形 AUTO_ONLY 门块：
//   early：登录回包到手后、月花 bridge / 首条 gs.usr.lazySync 之前（原 2305–2404，11 门）；
//   late ：启动同步 / 经验布防 / 状态文档之后、orders-status 与常规循环之前（原 2514–2589，7 门）。
// 原语义：按表顺序找第一个 route.enabled；命中后 await runner(ws, gsToken, syncValue, options)，
// success/throw 都 finally ws.close() 一次，throw 原样上抛；仅命中才 return true，main 命中即 return。
// 纯调度：零模块级可变状态；不持有/不接收主文件状态宿主。13 个无状态入口直接 import 既有 runner；
// 6 个有状态入口的实现仍由主文件同名薄壳捕获状态，经 statefulRunners（键 = runner 名）传入。

import {
  runAchievementClaimAutoLoop,
  runAchievementScanAutoLoop,
  runSignScanAutoLoop,
  runCollectionScanAutoLoop,
  runRoadGrowOnlyAutoLoop,
  runRoadGrowScanAutoLoop,
  runRoadGrowBoxAutoLoop,
  runRoadGrowBox60AutoLoop,
  runRoadGrowClaimAutoLoop,
  runMonthFlowerScanAutoLoop,
  runMonthFlowerBuyAutoLoop,
  runFlowerUpgradeOnlyAutoLoop,
  runSignClaimOnlyAutoLoop,
} from "./auto-only-entry-line.mjs";

// 13 个无状态 runner 的唯一引用表；表与调用方都不得改写它。
export const AUTO_ONLY_STATELESS_RUNNERS = Object.freeze({
  runAchievementClaimAutoLoop,
  runAchievementScanAutoLoop,
  runSignScanAutoLoop,
  runCollectionScanAutoLoop,
  runRoadGrowOnlyAutoLoop,
  runRoadGrowScanAutoLoop,
  runRoadGrowBoxAutoLoop,
  runRoadGrowBox60AutoLoop,
  runRoadGrowClaimAutoLoop,
  runMonthFlowerScanAutoLoop,
  runMonthFlowerBuyAutoLoop,
  runFlowerUpgradeOnlyAutoLoop,
  runSignClaimOnlyAutoLoop,
});

// early：登录后、首条 lazySync 之前的 12 个 AUTO_ONLY 门（顺序即优先级，勿重排）。
export const AUTO_ONLY_EARLY_ROUTE_GATES = Object.freeze([
  // AUTO_ONLY=sign-scan：只允许登录（gs.index.login）这一次同步；只读登录回包里的签到账本，
  // 生成白名单摘要并打印 JSON，不发任何业务请求，也不写状态。
  Object.freeze({ route: "signScanRoute", runner: "runSignScanAutoLoop" }),
  // AUTO_ONLY=collection-scan：只允许登录（gs.index.login）这一次同步；只读登录回包里的
  // collectRwdTot 生成花艺三线只读扫描摘要并打印 JSON，不发任何业务/领取请求，也不写状态。
  Object.freeze({ route: "collectionScanRoute", runner: "runCollectionScanAutoLoop" }),
  // AUTO_ONLY=roadgrow：最小单次探针只允许登录（gs.index.login）这一次业务同步；
  // 在 lazySync / 土地刷新 / 经验布防 / 状态文档写入之前结束，不进入常规整轮。
  Object.freeze({ route: "roadGrowOnlyRoute", runner: "runRoadGrowOnlyAutoLoop" }),
  // AUTO_ONLY=roadgrow-scan：同样只允许登录（gs.index.login）这一次业务同步；
  // 只读扫描并写 state.lastObservation，不调用任何领取/同步接口，结束立即关 WS 返回。
  Object.freeze({ route: "roadGrowScanRoute", runner: "runRoadGrowScanAutoLoop" }),
  // AUTO_ONLY=roadgrow-box：同样只允许登录这一次业务同步；只读 score/gradeRecord，
  // 严格条件满足才发唯一一次 gs.roadGrow.recvBox {idx:1}；结束即关 WS 返回，不进入 lazySync。
  Object.freeze({ route: "roadGrowBoxRoute", runner: "runRoadGrowBoxAutoLoop" }),
  // AUTO_ONLY=roadgrow-box60：同样只允许登录这一次业务同步；只读 score/gradeRecord，
  // 严格条件满足才发唯一一次 gs.roadGrow.recvBox {idx:2}；结束即关 WS 返回，不进入 lazySync。
  Object.freeze({ route: "roadGrowBox60Route", runner: "runRoadGrowBox60AutoLoop" }),
  // AUTO_ONLY=roadgrow-claim：同样只允许登录这一次业务同步；只用登录回包 progress/recvMap
  // 实时重算白名单候选，严格条件满足才发唯一一次 gs.roadGrow.recv {id}；结束即关 WS 返回。
  Object.freeze({ route: "roadGrowClaimRoute", runner: "runRoadGrowClaimAutoLoop" }),
  // AUTO_ONLY=month-flower-scan：同样只允许登录这一次业务同步；只用登录回包生成白名单汇总，
  // 零业务请求（不调用 lazySync/土地刷新/心跳）；结束即关 WS 返回。
  Object.freeze({ route: "monthFlowerScanRoute", runner: "runMonthFlowerScanAutoLoop" }),
  // AUTO_ONLY=month-flower-buy：同样只允许登录这一次业务同步；全条件满足才至多发一次
  // gs.monthFlower.buy {}（独立 pending→in-flight→confirmed 状态文件）；结束即关 WS 返回。
  Object.freeze({ route: "monthFlowerBuyRoute", runner: "runMonthFlowerBuyAutoLoop" }),
  // AUTO_ONLY=flower-upgrade：同样只允许登录这一次业务同步；只用登录回包 syncValue 过闸门，
  // 仅 guard 明确 allow 才恰好发 1 次 gs.cultivate.upgrade {flowerId}；结束即关 WS 返回。
  Object.freeze({ route: "flowerUpgradeOnlyRoute", runner: "runFlowerUpgradeOnlyAutoLoop" }),
  // AUTO_ONLY=achievement-scan：登录回包 taskTot.ach 成就资格只读扫描；零业务请求、不写状态；
  // 追加在 early 末尾，原 10 门相对顺序与优先级保持不变。
  Object.freeze({ route: "achievementScanRoute", runner: "runAchievementScanAutoLoop" }),
  // AUTO_ONLY=achievement-claim：登录回包 taskTot.ach 只读判定 + 当前配置白名单；白名单免费达标
  // 交集升序取第一个，至多 1 次 gs.taskAch.recv {id}；独立 pending→in-flight→confirmed 账本。
  Object.freeze({ route: "achievementClaimRoute", runner: "runAchievementClaimAutoLoop" }),
]);

// late：启动同步完成后的 7 个 AUTO_ONLY 门（顺序即优先级，勿重排）。
export const AUTO_ONLY_LATE_ROUTE_GATES = Object.freeze([
  // AUTO_ONLY=flower-rack：启动并同步到可得状态后只跑一次受限花架动作；
  // 不进入 runGardenCycle，也不触碰任何其它模块。阶段/预算/计划不符在发送前抛出。
  Object.freeze({ route: "flowerRackOnlyRoute", runner: "runFlowerRackOnlyAutoLoop" }),
  // AUTO_ONLY=benefit-box：启动并同步到可得状态后只允许至多 1 次 gs.benefitBox.draw；
  // 成功后只允许 1 次配对 gs.usr.lazySync 核验；不进入 runGardenCycle，也不触碰任何其它模块。
  Object.freeze({ route: "benefitBoxOnlyRoute", runner: "runBenefitBoxOnlyAutoLoop" }),
  // AUTO_ONLY=daily-task：启动并同步到可得状态后只允许至多 1 次 gs.taskDly.recv {id}；
  // 成功后只允许 1 次配对 gs.usr.lazySync 核验；不进入 runGardenCycle，也不触碰其它模块。
  Object.freeze({ route: "dailyTaskOnlyRoute", runner: "runDailyTaskOnlyAutoLoop" }),
  // AUTO_ONLY=sign-claim：启动并同步到可得状态后只允许至多 1 次 gs.sign.sign {patchDay:null}，
  // 成功后至多 1 次配对 gs.usr.lazySync 核验；独立状态文件两阶段落盘，不进入 runGardenCycle。
  Object.freeze({ route: "signClaimOnlyRoute", runner: "runSignClaimOnlyAutoLoop" }),
  // AUTO_ONLY=vip-gift：启动并同步到可得状态后，只可能发 1 次 gs.rchgCard.recv {type:1}；
  // 无 bag.use/配对同步，确认仅看合并回包后的 giftClaimedToday，非 confirmed 留 unknown 同日阻断。
  Object.freeze({ route: "vipGiftOnlyRoute", runner: "runVipGiftOnlyAutoLoop" }),
  // AUTO_ONLY=pearl：启动并同步到可得状态后只跑一次现有珍珠线；
  // 不进入 ensureMailList / runGardenCycle / 常规循环。任何异常直接抛出，绝不退回整轮。
  Object.freeze({ route: "pearlOnlyRoute", runner: "runPearlOnlyAutoLoop" }),
  // AUTO_ONLY=pearl-daily-free：只允许启动同步后一次 gs.pearl.recvDailyFree {} 与
  // 一次配对 gs.usr.lazySync 核验；不进入旧珍珠线、常规整轮或任何其它模块。
  Object.freeze({ route: "pearlDailyFreeOnlyRoute", runner: "runPearlDailyFreeOnlyAutoLoop" }),
]);

/**
 * 按 gates 顺序找第一个 enabled 的 route：只执行它，成功/抛错都在 finally 关一次 ws；
 * runner 抛错原样上抛且不尝试后续 gate；没有 enabled 时返回 false、不关 ws。
 * @param {readonly {route: string, runner: string}[]} gates
 * @param {Record<string, {enabled?: boolean}>} routes
 * @param {{close: () => void}} ws
 * @param {string} gsToken
 * @param {any} syncValue
 * @param {any} options
 * @param {Record<string, Function>} [statefulRunners] 主文件薄壳传入；可覆盖同名无状态 runner（测试注入）
 * @returns {Promise<boolean>}
 */
export async function dispatchAutoOnlyGates(gates, routes, ws, gsToken, syncValue, options, statefulRunners = {}) {
  for (const gate of gates) {
    if (!routes[gate.route].enabled) continue;
    const runner = statefulRunners[gate.runner] || AUTO_ONLY_STATELESS_RUNNERS[gate.runner];
    if (typeof runner !== "function") throw new TypeError(`Unknown AUTO_ONLY runner: ${gate.runner}`);
    try {
      await runner(ws, gsToken, syncValue, options);
    } finally {
      ws.close();
    }
    return true;
  }
  return false;
}
