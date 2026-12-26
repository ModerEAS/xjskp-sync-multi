import { unknown, known } from "./experience-settlement-common.mjs";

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
  // 订单驱动新花培育开种 gs.cultivate.cultivate：只扣 c_flower.culCost 材料、无直接经验奖励表；
  // 归 none。若实机回包出现 $usrTot 经验到账，必须改为 conditional 估算。
  "gs.cultivate.cultivate",
  // 成熟培育成果领取 gs.cultivate.recv：配置里没有 recv 专属奖励表（c_flower/c_flowerLvl/c_task_main 等
  // 检索无 recv 经验或道具奖励），客户端培育成功弹窗只展示 c_flower.shareRwd（那是 share7 的奖励）。
  // 因此归 none；若实机回包出现 $usrTot 经验（item 2）到账，必须改为 conditional 估算。
  "gs.cultivate.recv",
  "gs.pearl.recvDailyFree",
  "gs.pearl.getRecommendList",
  "gs.pearl.getHireStateByUids",
  "gs.pearl.refresh",
  "gs.pearlPlace.hire",
  "gs.pearlPlace.recv",
  "gs.pearlPlace.recvOneKey",
  // 邮件列表（gs.mail.getList）：登录包没有 mailTot 时补拉一次；只读列表、不发放奖励。
  "gs.mail.getList",
  "gs.actYzCall.dailyRecv",
  // VIP 时机（vip-timing-impl）：用卡与每日 VIP 礼包都不产经验道具——
  // gs.bag.use {iid:1008,num:1} 只改 rchgTot.cardMap 的 VIP 生效时间；
  // gs.rchgCard.recv {type:1} 只给元宝(1)/水滴(7) 每日礼包。默认关闭、未实机。
  "gs.bag.use",
  "gs.rchgCard.recv",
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
  // ── 成就累计里程碑单次领取（work/achievement-claim-gate.mjs，c_task_ach）──
  // 实解当前激活配置 c_task_ach 17 行：rewards 全为花种/花瓶（21066..21077、3014..3017、3029），
  // 不含经验道具(2)，achPoint 全 0，也无元宝奖励。服务端只按该静态表发奖，无邮件的动态 items 通道。
  // 归 none；若实机回包出现 $usrTot 经验道具(2) 到账，必须改为 conditional 估算后再谈启用。
  "gs.taskAch.recv",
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
  // 月度 VIP 专属花购买（month-flower-gate）：168 元宝换 1 颗种子（c_item#21700 等），
  // 直接扣元宝/进背包种子，配置无直接经验奖励表；归 none。若实机回包出现经验道具(2)到账，
  // 必须改为 conditional 估算后再谈启用。
  "gs.monthFlower.buy",
]);

export function classifyExperienceInterface(iface) {
  const key = String(iface || "");
  if (DIRECT_EXPERIENCE_IFACES.has(key)) return { kind: "direct", iface: key };
  if (PENDING_EXPERIENCE_IFACES.has(key)) return { kind: "pending", iface: key };
  if (CONDITIONAL_EXPERIENCE_IFACES.has(key)) return { kind: "conditional", iface: key };
  if (NO_DIRECT_EXPERIENCE_IFACES.has(key)) return { kind: "none", iface: key };
  return { kind: "unknown", iface: key };
}
