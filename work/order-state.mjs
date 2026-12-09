// work/order-state.mjs — 订单状态模块入口（公开 API 门面）。
// 2026-12-09 按「一个功能一个模块」拆分：实现见同目录 order-*.mjs / resident-order.mjs /
// palace-order.mjs / customer-order*.mjs；本文件只做再导出，对外导出的符号与拆分前完全一致。

// order-constants
export {
  SPECIAL_ORDER_DEFS,
  ORDER_FLOWER_IFACES,
  ORDER_VIDEO_SHARE_IDS,
  ORDER_MILESTONE_COUNT_TYPES,
  ORDER_VIDEO_MAX_PER_CYCLE_DEFAULT,
  ORDER_CUSTOMER_IFACES,
  FLOWER_CURRENCY_ITEM_ID,
  CUSTOMER_ORDER_DAILY_COUNT_TYPE,
  CUSTOMER_ORDER_FLOWER_CURRENCY_REWARD_VALUES,
  DEFAULT_CUSTOMER_ORDER_FLOWER_CURRENCY_REWARD_RELEASE_MASK,
  ORDER_PALACE_IFACES,
  RESIDENT_ORDER_DAILY_TARGET_DEFAULT,
  RESIDENT_ORDER_DAILY_TARGET_MAX,
} from "./order-constants.mjs";

// order-config
export {
  loadFlowerArtConfig,
  loadItemNameMap,
  loadOrderCustomerNpcConfig,
  loadOrderFlowerConfig,
  loadOrderMilestoneConfig,
} from "./order-config.mjs";

// order-flower-art
export {
  summarizeFlowerArtInventory,
} from "./order-flower-art.mjs";

// resident-board
export {
  getSpecialOrderCompletionCounts,
} from "./resident-board.mjs";

// special-order
export {
  markSpecialOrderStockRejection,
  isSpecialOrderActionable,
  hasActionableSpecialOrder,
} from "./special-order.mjs";

// resident-order
export {
  markOrdinaryResidentOrderRefill,
  summarizeOrderFlowerStatus,
} from "./resident-order.mjs";

// palace-order
export {
  summarizeOrderPalaceStatus,
  getAutoSubmitPalaceOrderActions,
  getPalaceReservedFlowerBag,
} from "./palace-order.mjs";

// customer-order-reward
export {
  getCustomerOrderFlowerCurrencyReward,
  normalizeCustomerOrderFlowerCurrencyRewardReleaseMask,
  getCustomerOrderFlowerCurrencyRewardReleaseRewards,
} from "./customer-order-reward.mjs";

// customer-order
export {
  getCustomerOrderDailyLimitStatus,
  summarizeOrderCustomerStatus,
} from "./customer-order.mjs";

// order-milestone
export {
  summarizeOrderMilestoneStatus,
  getAutoReceiveOrderMilestoneActions,
} from "./order-milestone.mjs";

// order-actions
export {
  getAutoSubmitVideoOrderActions,
  getAutoSubmitOrderActions,
  getAutoSubmitOrdinaryResidentOrderActions,
  getAutoSubmitCustomerOrderActions,
} from "./order-actions.mjs";
