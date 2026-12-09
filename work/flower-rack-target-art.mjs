export { FLOWER_RACK_TARGET_ART_GROUP_SIZE_DEFAULT, FLOWER_RACK_TARGET_ART_SELL_SECONDS_DEFAULT, FLOWER_RACK_TARGET_ART_AUTO_MIN_GROUPS, FLOWER_RACK_TARGET_ART_ORDER_DISCOUNT_RATE, FLOWER_RACK_TARGET_ART_SELL_GLD_RATE_DEFAULT, FLOWER_RACK_TARGET_ART_GOLD_ITEM_ID, normalizeFlowerRackInventory, getFlowerRackInventoryCount, getFlowerRackTargetArtSellGldRate } from "./flower-rack-target-art-inventory.mjs";
export { getFlowerRackTargetArtCycle, buildFlowerRackTargetArtCandidates, assessFlowerRackTargetArtOrderConflict, pickDefaultTargetArtId } from "./flower-rack-target-art-cycle.mjs";
export { collectFlowerRackOrderPressure, loadFlowerRackCycleConfig } from "./flower-rack-order-pressure.mjs";

// 花架「默认目标花艺」自动选择（纯函数，配置驱动，无副作用）。
//
// 背景：默认账号的 flowerRackTargetArtId 是 null ⇒ 不自动上架 ⇒ 花架链收益为 0。
// 本模块在「用户没显式设置」时用配置 + 当前库存算出一张候选表，挑出净收益最高、
// 库存够支撑若干组、且不饿死顾客订单/居民订单的花艺，交给 flower-rack-state.mjs 上架。
//
// ── 已取证口径（不要再重复侦察）─────────────────────────────────────────────
// 【售卖是定额售罄】客户端 getRackState = elapsed >= num × $sellTime*1000 ? 2 : 1
//   （纯本地时间推算，不需要玩家购买）。c_flowerRack 全局行：$sellNum=12、$sellTime=240
//   ⇒ 每组(12 件) × 240s = 48 分钟定额售罄。$lockTime 只限制「取消售卖」，不参与结算。
// 【收取金额】客户端 getGldAdd() = isAdCard() || videoDoubleCtrl.isExist() ⇒ 收取那一刻的
//   倍率；与上架时间无关。所以：上架越早，同样花材能多开几批；双倍窗口只影响收取倍率。
// ⇒ 每小时毛收入 = 售价 × 12 × (60/48) = 售价 × 15（一批 = 一组 = 12 件）。
//
// 【花材机会成本 = 「不打花艺、直接把花卖掉」能换到的金币】
//   客户端 PBagSellFlowerDlg._chgPrice（game.js 花市出售对话框）：
//     price = Math.ceil(c_flower(flowerId).gld × ratio) × (getGldAdd() + 1)
//   其中 ratio = c_flower 全局行的 $sellGld / 1e4，实测 $sellGld = 4500 ⇒ 0.45。
//   ⇒ 每个花材的机会成本 = ceil(gld × 0.45)（金币，与双倍 buff 无关，按 1 倍计）。
//   这套口径与客户端完全同源：花材 gld 是配置里的静态值，不是估算。
//   若某花材缺 gld（配置异常）⇒ costUnknown = true，**不做减法**（netGoldPerHour = null），
//   只在报告里列出，默认也不参与自动选择（无法证明它是赚的）。
//
// 【库存可持续组数】floor(可制作件数 / 每组件数)，可制作件数 = min over 花材 floor(库存/每件消耗)。
//   花架不消耗花瓶（客户端 makeFlowerArt 传 vaseId + flowersIds，花架成品按库存计），
//   与 flower-rack-state.mjs 既有 craftableCount 口径一致。
//
// 【与订单冲突】顾客订单/居民订单/宫廷订单都直接消耗花材（同一份 bag）。若把花材做成花艺上架，
//   订单就缺料。判据（两级）：
//   1) 严重冲突（直接淘汰该候选）：做完「一组」后剩余库存 < 该花材未完成订单需求量
//      ⇔ stock − needPerGroup × groupSize < orderNeed；
//   2) 轻微冲突（保留但打折）：pressure = clamp(orderNeed / stock, 0, 1)，
//      净收益折扣 = 1 − 0.5 × pressure（订单占用越多，越大比例的花材其实另有用途）。
//   orderNeed 由调用方注入（options.orderPressure：{ flowerId: 需求件数 }），
//   默认空表 ⇒ 不冲突；判定与折扣规则都可调，且完整写在返回结构里便于复盘。
