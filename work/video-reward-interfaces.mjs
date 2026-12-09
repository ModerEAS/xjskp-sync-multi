export const SHARE_IFACE = "gs.usr.share";

// ───────────────────────── 订单侧视频奖励 ─────────────────────────
// 客户端：orderFlowerCtrl.recvOrderRwd(id) → gs.orderFlower.recvOrderRwd {target:id}
// 官方 DS：IArg_recvOrderRwd = {target:0}，无 token 字段；另有 ressuieOrderRwd {}（原始拼写）
export const ORDER_VIDEO_IFACES = {
  recvOrderRwd: "gs.orderFlower.recvOrderRwd",
  ressuieOrderRwd: "gs.orderFlower.ressuieOrderRwd",
};

/**
 * gs.shopGiftbag —— 商城礼包（含「免费元宝礼包」这类看视频免费领的）
 * 客户端：shopGiftbagCtrl.enter {} → buy {shopId, num}
 * 广告路径不走 buy，而是 UT.share(c_shop_giftbag[shopId].shareId, {opType:1, id:shopId})
 */
export const SHOP_GIFTBAG_IFACES = {
  enter: "gs.shopGiftbag.enter",
  buy: "gs.shopGiftbag.buy",
};
