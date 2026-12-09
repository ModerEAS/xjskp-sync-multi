// 订单侧视频奖励 path B（本工程不接线）：**只打一次说明日志**，永不发请求。
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（DI-3 批），逻辑零改动。
// ⚠️ 本模块不含模块级可变状态：「已打过日志」的盒子由调用方通过 state 参数注入。
//    这里保留原来的 { value } 盒子形状（而不是改成裸的布尔字段），好处是搬动只改「从哪拿」，
//    判定与写回两行仍然是 .value 读写，语义面最小。
//
// 原文件注释（原样保留）：
/**
 * B：订单侧视频奖励（gs.orderFlower.recvOrderRwd { target }）—— **本工程不接线**。
 *
 * 外部补丁假定 collectVideoOrderCandidates(summarizeOrderFlowerStatus()) 能返回
 * [{ target: boxId }]，但本工程真实结构不满足这一前提：
 *   1. satin / decorate 是「单个订单对象」而不是 orders 数组；summarizeSpecialOrder 只返回
 *      isVideo / videoClaimable / videoShareId / videoRwd / npcId / finishCnt / cdTime 等字段，
 *      **不含 boxId**，因此这两类拿不到 path B 需要的 target。
 *   2. 只有 ordinary.orders 带 boxId，但普通居民视频单奖励已由既有链路
 *      （order-state.mjs getAutoSubmitVideoOrderActions → gs.usr.share shareId 5/19/34）领取，
 *      属于已实机验证链路，本任务禁止改动；再接 path B 会重复领取。
 *   3. 更关键的是 target 语义冲突：本工程 gs.orderFlower.recvOrderRwd 的 target 已被
 *      「居民订单里程碑」占用（15/30/45/60 档位，见 autoReceiveOrderMilestones 与契约注释
 *      {target:1..4}）；外部文档主张 target = boxId，二者是同一 RPC 的两种解释，未实机确证，
 *      误用会给已领档位打冷却或直接报错。
 * 结论：AUTO_CLAIM_VIDEO_ORDER 默认关闭，且即便显式开启也不发送任何请求，只打印一次说明。
 *       work/video-reward.mjs 里的 claimOrderVideoReward / collectVideoOrderCandidates 保留但未调用。
 */
export async function claimVideoOrderRewards(_ws, _gsToken, _syncValue, cycle, state) {
  if (state.videoOrderPathBWarned.value) return;
  state.videoOrderPathBWarned.value = true;
  console.log(JSON.stringify({
    step: "videoOrderPathBNotWired",
    cycle,
    reason: "special-order summary has no boxId; recvOrderRwd.target is reserved by resident-order milestone",
  }));
}
