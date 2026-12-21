// work/order-constants.mjs — 订单相关常量、接口名与共享文案（从 order-state.mjs 原样搬出）
// 由 work/order-state.mjs 按功能拆分而来（纯搬迁，逻辑与文案未改）。

export const SPECIAL_ORDER_DEFS = {
  satin: {
    label: "丝绸订单",
    iface: "gs.orderFlower.finishSatinOrder",
    sourcePath: "orderFlowerTot.orderFlower.orderSatin",
    videoShareId: 19,
  },
  decorate: {
    label: "建材订单",
    iface: "gs.orderFlower.finishDecorateOrder",
    sourcePath: "orderFlowerTot.orderFlower.orderDecorate",
    videoShareId: 34,
  },
};

export const ORDER_FLOWER_IFACES = {
  finishOrder: "gs.orderFlower.finishOrder",
  // 视频单（isVideo=1）不是交花订单：客户端 _tap_btn_ad 走 UT.share(shareId)，
  // 最终调用 gs.usr.share。PC 端激励广告拉不起来（909007），但服务端不校验
  // ext.token，直接提交即可完成并发放 videoRwd。
  shareReward: "gs.usr.share",
  // 居民订单里程碑：客户端 orderFlowerCtrl.recvOrderRwd(target)，
  // target=1..4 对应 c_orderRwd.$targetNum 的 15/30/45/60 档位。
  recvOrderRwd: "gs.orderFlower.recvOrderRwd",
};

// 客户端 _tap_btn_ad 的 shareId 映射：普通居民单 5、丝绸 19、建材 34。
export const ORDER_VIDEO_SHARE_IDS = {
  ordinary: 5,
  satin: 19,
  decorate: 34,
};

// 居民订单里程碑的当日完成数口径。
// 客户端 540.0.6 的 UT.getOrderTdyNum（game.js 中的 function l(r)）定义：
//   getOrderTdyNum(1) = getTdyCount(105)
//   getOrderTdyNum(7) = max(getTdyCount(109) - 1, 0)
//   getOrderTdyNum(8) = max(getTdyCount(116) - 1, 0)
// getTdyCount(n) 读 _usrCntMgr.getMb(n)，由同步包 r.cntMap 填充；记录缺失/过期时返回 0。
// 所以 1/7/8 只是客户端旧编号参数，真实 cntMap key 是 105/109/116；
// 该式与居民订单板/订单页「今日完成」完全一致（旧包 351.0.2 也是直接读 105/109/116）。
// 正常：普通 105 不减；丝绸 109 / 建材 116 先减 1 再下限 0。
export const ORDER_MILESTONE_COUNT_SOURCES = Object.freeze([
  Object.freeze({ kind: "ordinary", orderType: 1, countType: 105, subtract: 0 }),
  Object.freeze({ kind: "satin", orderType: 7, countType: 109, subtract: 1 }),
  Object.freeze({ kind: "decorate", orderType: 8, countType: 116, subtract: 1 }),
]);
export const ORDER_MILESTONE_COUNT_TYPES = Object.freeze(
  ORDER_MILESTONE_COUNT_SOURCES.map((source) => source.countType),
);

// 每轮默认允许提交的视频单数量；服务端会立刻补新视频单，1 个/轮吞吐过低。
export const ORDER_VIDEO_MAX_PER_CYCLE_DEFAULT = 3;

export const ORDER_CUSTOMER_IFACES = {
  genOrder: "gs.orderCustomer.genOrder",
  makeFlowerArt: "gs.flowerArt.makeFlowerArt",
  finishOrder: "gs.orderCustomer.finishOrder",
  rejectOrder: "gs.orderCustomer.rejectOrder",
};

// Official 411.0.10 c_item identifies 1002 as 花坊币. This is the reward
// identity only; the maximum reward is always calculated from cPrice * order num.
export const FLOWER_CURRENCY_ITEM_ID = 1002;

// Official game.js calls usrCtrl.getTdyCount(107) for customer-order completion.
export const CUSTOMER_ORDER_DAILY_COUNT_TYPE = 107;

export const CUSTOMER_ORDER_FLOWER_CURRENCY_REWARD_VALUES = Object.freeze([1, 2, 3]);

// 默认全部放行（1/2/3）。c_flowerArt 748 行 1002 基数恒为 1（收益 = 1 × order.num，
// $cusNeedNum=[1,3]），拒掉收益 1/2 的单不会提高单位收益率，只会浪费生成额度
//（$createCd=180~300s）：旧默认 4（只放行 3）等于白丢 2/3 的顾客订单。
export const DEFAULT_CUSTOMER_ORDER_FLOWER_CURRENCY_REWARD_RELEASE_MASK = 7;

export const ORDER_PALACE_IFACES = {
  enter: "gs.orderPalace.enter",
  finishOrder: "gs.orderPalace.finishOrder",
  refreshOrder: "gs.orderPalace.refreshOrder",
};

const ORDER_CUSTOMER_KIND_TEXT = "顾客订单";

const CUSTOMER_DOUBLE_GOLD_MIN_REMAINING_MS = 60_000;

const ORDER_PALACE_KIND_TEXT = "宫廷订单";

const PALACE_DOUBLE_GOLD_MIN_REMAINING_MS = 60_000;

const RESIDENT_BOARD_COUNT_TYPE = 105;

const RESIDENT_BOARD_TEAM_TRIGGER_COUNTS = [50, 100];

const RESIDENT_BOARD_SPECIAL_ORDER_STOP_COUNTS = RESIDENT_BOARD_TEAM_TRIGGER_COUNTS.map((count) => count - 1);

const TEAM_ORDER_DOUBLE_GOLD_MIN_REMAINING_MS = 180_000;

const SPECIAL_ORDER_COUNT_TYPES = {
  satin: 109,
  decorate: 116,
};

const SPECIAL_ORDER_DAILY_LIMITS = {
  satin: 120,
  decorate: 120,
};

const SPECIAL_ORDER_STAT_FIELDS = {
  satin: "orderSatinFinishNum",
  decorate: "orderDecorateFinishNum",
};

// 每日居民订单目标：达到后当天不再提交交花单（普通/丝绸/建材）。
// 视频单（gs.usr.share 领取 videoRwd）不占这个 200 单额度，日目标已满时仍要领取奖励。
// 默认按“居民订单板总数”计算（普通 + 丝绸 + 建材），与游戏内「完成 N 次居民订单」
// 的计数口径一致（实测 = cntMap[105] + 109 + 116 的当日完成数）；
// RESIDENT_ORDER_DAILY_TARGET_SCOPE=ordinary 时只按普通居民订单（cntMap[105].tdyCnt）计算；
// RESIDENT_ORDER_DAILY_TARGET=0 关闭该上限。
export const RESIDENT_ORDER_DAILY_TARGET_DEFAULT = 200;

// 账号设置「每日居民订单目标」的可配置范围（0 表示关闭上限，其余 1..1000）。
// 控制器侧 work/system/profile-store.mjs 与 worker 侧设置归一化都引用这里，避免两处写死。
export const RESIDENT_ORDER_DAILY_TARGET_MAX = 1000;

const ORDINARY_ORDER_STAT_FIELD = "orderFlowerFinishNum";

const FLOWER_ART_MAKE_LIST_PATHS = [
  ["flowerArtTot", "flowerArt", "makeList"],
  ["flowerArtTot", "makeList"],
  ["flowerArt", "makeList"],
];

const DEFAULT_ITEM_NAMES = {
  1: "元宝",
  11: "金币",
  1002: "花坊币",
  1006: "珍珠",
};

// 跨模块/门面需要，但原文件未 export 的符号（补导出，语义不变）：
export {
  CUSTOMER_DOUBLE_GOLD_MIN_REMAINING_MS,
  DEFAULT_ITEM_NAMES,
  FLOWER_ART_MAKE_LIST_PATHS,
  ORDER_CUSTOMER_KIND_TEXT,
  ORDER_PALACE_KIND_TEXT,
  ORDINARY_ORDER_STAT_FIELD,
  PALACE_DOUBLE_GOLD_MIN_REMAINING_MS,
  RESIDENT_BOARD_COUNT_TYPE,
  RESIDENT_BOARD_SPECIAL_ORDER_STOP_COUNTS,
  RESIDENT_BOARD_TEAM_TRIGGER_COUNTS,
  SPECIAL_ORDER_COUNT_TYPES,
  SPECIAL_ORDER_DAILY_LIMITS,
  SPECIAL_ORDER_STAT_FIELDS,
  TEAM_ORDER_DOUBLE_GOLD_MIN_REMAINING_MS,
};
