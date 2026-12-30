// 自动化运行时状态宿主（依赖注入用）：把主文件里的模块级可变状态收敛成一个显式传递的对象。
//
// 背景与方案：docs/specs/2026-12-09-dryrun-state-di/spec.md
// ⚠️ 命名注意：本文件的状态对象 `automationState` 与主文件里的局部函数 `refreshCycleState`
//    （它的作用是「刷新同步数据」）**没有任何关系**，只是名字都带 "state" 而已。
//    当初曾把这个对象叫 cycleState，因为与 refreshCycleState 只差一个词、极易改错，已改名避开 cycle。
//
// 三条约定：
//   1. 本模块**只导出工厂，不创建实例**。实例必须由 work/inspect-garden-dryrun.mjs
//      在模块求值期创建一次 —— 这样「主文件被 ?cache-bust 成多份 ⇒ 每份各有一份状态」的语义不变。
//      一旦本模块自己持有单例，多份 dryrun 就会共享同一份状态，立刻复现「单跑绿、整组红」。
//   2. 使用状态的函数一律接收 state 参数，**不给默认值**：漏传必须当场 TypeError，
//      绝不允许静默新建一份（那会让冷却/去重/限次全部失效 → 请求风暴）。
//   3. 每批 DI 只把当批真正搬走的字段加进来，不做提前抽象。

import { createMailFailureCooldown } from "./mail-state.mjs";
import { MAIL_FAILURE_COOLDOWN_MS } from "./automation-settings-defaults.mjs";
import { createSignClaimTracker } from "./sign-claim.mjs";
import { createLevelRewardClaimTracker } from "./level-reward-state.mjs";
import { createTaskExtraClaimTracker } from "./task-extra-state.mjs";
import { createCollectionClaimTracker } from "./collection-state.mjs";
import { createRunHistory } from "./run-history.mjs";
import { createActionLedger } from "./action-executor.mjs";

/**
 * 自动化运行时状态（逐批扩充）。
 * @typedef {object} AutomationState
 * @property {Map<string, number>} benefitBoxFailureUntil 福利宝箱失败冷却表：iface → 解禁时间戳(ms)
 * @property {Map<number, number>} orderMilestoneFailureUntil 居民订单里程碑档位冷却表：target → 解禁时间戳(ms)
 * @property {number} dailyTaskEnterAttemptAtMs 每日任务面板进入重试时间戳(ms)：0 表示本轮还没试过
 * @property {Map<string, number>} dailyTaskFailureUntil 每日任务失败冷却表：动作 key → 解禁时间戳(ms)
 * @property {ReturnType<typeof createMailFailureCooldown>} mailFailureCooldown 邮件领取失败冷却表：mailKey → 解禁时间戳(ms)，带 isBlocked/markFailure/clear 三个方法
 * @property {number} mailListAttemptAtMs 上一次补拉邮件列表（gs.mail.getList）的时间戳(ms)；列表不在登录包时最多 10 分钟试一次
 * @property {ReturnType<typeof createSignClaimTracker>} signClaimTracker 每日签到领取记账本：{ claimed:Set, cooldownUntil:Map }，整体透传给 runSignClaimRound
 * @property {{ value: boolean }} videoOrderPathBWarned 「订单侧视频奖励 path B 未接线」这次说明已经打过日志没有；只用于避免重复刷屏
 * @property {Map<string, number>} videoOrderFailureUntil 视频订单失败冷却表：key「video:<shareId>:<boxId|kind>」→ 解禁时间戳(ms)，窗口 5 分钟
 *   普通失败/明确终态仍用这张每动作内存表；有界结构化未知数字码改记 videoShareUnknownBackoff（per-shareId 共享持久账本）。
 * @property {ReturnType<typeof createLevelRewardClaimTracker>} levelRewardClaimTracker 等级奖励记账本：{ claimed:Set, cooldownUntil:Map }，整体透传给 runLevelRewardClaimRound
 * @property {ReturnType<typeof createTaskExtraClaimTracker>} taskExtraClaimTracker 周活跃/成长宝箱记账本：{ claimed:Set, cooldownUntil:Map }，整体透传给 runTaskExtraClaimRound
 * @property {object|null} vipTiming 一日 VIP 用卡/每日礼包最近一轮脱敏结果：状态文档 vipTiming.lastRound 用
 * @property {ReturnType<typeof createCollectionClaimTracker>} collectionClaimTracker 花艺三线达档记账本：{ cooldownUntil:Map }，整体透传给 runCollectionClaimRound
 * @property {ReturnType<typeof createRunHistory>} runHistory 本次进程启动后的顾客订单检查/处理历史：{ startedAt, startedAtText, customerOrderCheckSeq, customerOrderChecks[], customerOrderSubmissions[] }。不落盘读回，重启即空
 * @property {Map<string, { cachedAt: number, context: object }>} statusDocumentContextCache 状态文档「上一轮上下文」缓存：cacheKey → { cachedAt, context }，TTL 5 分钟。**读上一轮、写本轮** 的语义靠它
 * @property {object|null} activeAutomationModuleHealth 模块健康登记表实例；mainInternal 创建、多个业务线读取，整体赋值不给解构
 * @property {object|null} lastGardenArtifactCompletion 上一次状态文档落盘完成度；writeStatusDocuments 写、emitAutomationReady 读
 * @property {number} lastOnlineHeartTickAttemptAtMs 上一次在线心跳 attempt 时间戳(ms)；0 表示本进程还没打过
 * @property {number} lastFmlLandScanAttemptAtMs 上一次公会土地扫描时间戳(ms)；0 表示本进程还没扫过
 * @property {Map<number, number>} videoShareClaimCache 视频分享最小间隔去重表：shareId → 上次领取时间戳(ms)。**A（逐入口领）与 A+（水桶领桶前领）两条路径共用这一张表**，避免同一 shareId 在窗口内重复扣额度
 * @property {Map<number, number>} videoShareClaimCooldownUntil 视频分享「服务端拒绝」冷却表：shareId → 冷却结束时间戳(ms)。收到「已领取/额度用尽/未加入公会」等拒绝后记到当天零点；非结构化未知错误/超时保留 10 分钟内存冷却；结构化未知数字码另写入 videoShareUnknownBackoff 递增并持久；冷却内不再发请求（2026-12-15 9905 十五轮实测：曾每 60 秒重撞、15 轮白发 39 次）
 * @property {Map<number, {code: string|null, count: number, untilMs: number, degraded?: boolean, persistenceFailed?: boolean}>} videoShareUnknownBackoff 结构化未知错误码的连续退避表（普通视频分享、视频订单分享与礼包8/15共用的gs.usr.share）；按shareId记最近同码次数/解禁时间，持久账本按profile隔离；非结构化unknown不进入此表
 * @property {Map<string, number>} videoShareConfirmedUsage 视频分享已确认成功用量：`本地日零点毫秒:shareId` → 服务端成功应答次数。仅供下一次额度门与同步计数取较大值；同进程由 A/A+ 共用并经 work/video-share-usage-ledger.mjs 持久化恢复（不代表实际到账）。
 * @property {Map<string, string>} videoShareConfirmedUsageGuard 视频分享确认用量账本的当日停发标记：`本地日零点毫秒:shareId` → 原因（坏账本/pending/写失败）；只拦对应 shareId 的后续请求
 * @property {Map<number, { lastAt: number }>} freeGiftbagCache 免费礼包进程内冷却表：shopId → { lastAt }，防止同一进程内重复领同一个礼包直到 cd 过去
 * @property {{ value: boolean }} freeGiftbagEnterKeysLogged 「礼包 enter 结构已经打过一次日志」标志；只用于避免重复刷屏
 * @property {ReturnType<typeof createActionLedger>} actionLedger 动作流水账：最近 50 条成功/失败动作，状态文档 recentActions 从这里取
 * @property {Map<number, { dayKey: string, ok: boolean, atMs: number }>} yzCallDailyLedger
 *   为紫打call 每日领取账本：batchId → { dayKey（上海自然日）, ok, atMs }。同一天最多发一次申请。
 * @property {object|null} loopMeasurements 日常循环实测记账运行时（loop-measurements-runtime 创建，跨轮/跨日累计，落盘 runtime）；null 表示本进程尚未初始化
 */

/**
 * 创建一份运行时状态。纯工厂：不读环境变量、不写文件、不含模块级状态。
 * @returns {AutomationState}
 */
export function createAutomationState() {
  return {
    benefitBoxFailureUntil: new Map(),
    orderMilestoneFailureUntil: new Map(),
    dailyTaskEnterAttemptAtMs: 0,
    dailyTaskFailureUntil: new Map(),
    mailFailureCooldown: createMailFailureCooldown({ cooldownMs: MAIL_FAILURE_COOLDOWN_MS }),
    mailListAttemptAtMs: 0,
    signClaimTracker: createSignClaimTracker(),
    videoOrderPathBWarned: { value: false },
    videoOrderFailureUntil: new Map(),
    levelRewardClaimTracker: createLevelRewardClaimTracker(),
    taskExtraClaimTracker: createTaskExtraClaimTracker(),
    collectionClaimTracker: createCollectionClaimTracker(),
    runHistory: createRunHistory(),
    statusDocumentContextCache: new Map(),
    activeAutomationModuleHealth: null,
    lastGardenArtifactCompletion: null,
    lastOnlineHeartTickAttemptAtMs: 0,
    lastFmlLandScanAttemptAtMs: 0,
    videoShareClaimCache: new Map(),
    videoShareClaimCooldownUntil: new Map(),
    videoShareUnknownBackoff: new Map(),
    videoShareConfirmedUsage: new Map(),
    videoShareConfirmedUsageGuard: new Map(),
    freeGiftbagCache: new Map(),
    freeGiftbagEnterKeysLogged: { value: false },
    actionLedger: createActionLedger(),
    yzCallDailyLedger: new Map(),
    loopMeasurements: null,
    // 培育成功分享奖励（c_share[7]）最近一轮结果：状态文档 cultivationShareReward.lastRound 用。
    cultivationShareReward: null,
    // 成熟培育成果自动领取（gs.cultivate.recv）最近一轮结果：状态文档 cultivationRecv.lastRound 用。
    cultivationRecv: null,
    // 订单驱动新花培育（gs.cultivate.cultivate，默认关）最近一轮结果：状态文档 orderCultivation.lastRound 用。
    orderCultivation: null,
    // 一日 VIP 用卡 + 每日 VIP 礼包（默认关、未实机）最近一轮脱敏结果：状态文档 vipTiming.lastRound 用。
    vipTiming: null,
  };
}
