// 花架业务的常量与预设花艺表。
export const FLOWER_RACK_IFACES = {
  sell: "gs.flowerRack.sell",
  sellOneKey: "gs.flowerRack.sellOneKey",
  recvSellMoney: "gs.flowerRack.recvSellMoney",
  recvOneKey: "gs.flowerRack.recvOneKey",
  makeFlowerArt: "gs.flowerArt.makeFlowerArt",
};

export const TARGET_FLOWER_RACK_ART_ID = 301722;
export const TARGET_FLOWER_RACK_ART_NAME = "丹青瓷瓶：轻紫大花葱 + 蓝叶苏铁 + 粉鹤芋";
export const FLOWER_RACK_GROUP_SIZE = 12;
export const FLOWER_RACK_TARGET_GROUPS = 6;
export const FLOWER_RACK_REQUIRED_ART_COUNT = FLOWER_RACK_GROUP_SIZE * FLOWER_RACK_TARGET_GROUPS;
export const FLOWER_RACK_DOUBLE_GOLD_MIN_REMAINING_MS = 60 * 1000;
export const FLOWER_RACK_SELL_SECONDS_PER_ITEM = 240;
export const FLOWER_RACK_RECOMMENDATION_LIMIT = 5;
export const FLOWER_RACK_GOLD_ITEM_ID = 11;

export const FLOWER_RACK_ART_PRESETS = Object.freeze({
  305101: {
    artId: 305101,
    name: "藤韵花篮：棉花小熊 + 轮生冬青 + 粉红木槿花",
  },
  301722: {
    artId: 301722,
    name: TARGET_FLOWER_RACK_ART_NAME,
  },
  302003: {
    artId: 302003,
    name: "幽木流芳：星河映蕊 + 粉樱月见草 + 金白德鸢",
  },
  302009: {
    artId: 302009,
    name: "幽木流芳：星河映蕊 + 蜜合月见草 + 金白德鸢",
  },
});
export const FLOWER_RACK_ALLOWED_TARGET_ART_IDS = Object.freeze(
  Object.keys(FLOWER_RACK_ART_PRESETS).map((value) => Number(value)),
);
