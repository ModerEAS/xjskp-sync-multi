// 队列卡片注册表：一张卡片 = 一条登记。
// 加卡片时：在这里加一条登记（key / 数据键 / 标题 / 页签 / 尺寸 / build / patch），
// 再把数据接到 app-queue-views*.js 的 view 上。占几格由尺寸决定，不需要写任何布局 CSS。
// 尺寸：md = 占 1 格；lg = 容器够宽时占 2 格；full = 通栏。
import {
  createGenericCard,
  patchGenericCard,
} from "./queue-dashboard-card-base.js";
import {
  createCustomerOrderCard,
  createMainTaskCard,
  createOrdinaryCard,
  createSatinMaterialCard,
  createWaterwheelCard,
  patchCustomerOrderCard,
  patchMainTaskCard,
  patchOrdinaryCard,
  patchSatinMaterialCard,
  patchWaterwheelCard,
} from "./queue-dashboard-cards-common.js";
import {
  createExperienceGuardCard,
  patchExperienceGuardCard,
} from "./queue-dashboard-card-experience-guard.js";
import {
  createFlowerRackCard,
  createMaterialShopCard,
  createPearlCard,
  patchFlowerRackCard,
  patchMaterialShopCard,
  patchPearlCard,
} from "./queue-dashboard-cards-secondary.js";
import {
  createLevelRewardCard,
  createMailClaimCard,
  createVideoRewardCard,
  createYzCallCard,
  patchLevelRewardCard,
  patchMailClaimCard,
  patchVideoRewardCard,
  patchYzCallCard,
} from "./queue-dashboard-cards-reward.js";

const CARD_TABS = ["common", "secondary"];
const CARD_SIZES = ["md", "lg", "full"];

function defineQueueCard(definition) {
  const { key, data, title, tab, size = "md", build, patch } = definition;
  if (!key) throw new Error("queue card: key 必填");
  if (!data) throw new Error(`queue card ${key}: data（数据键）必填`);
  if (!title) throw new Error(`queue card ${key}: title 必填`);
  if (!CARD_TABS.includes(tab)) throw new Error(`queue card ${key}: 未知页签 ${tab}`);
  if (!CARD_SIZES.includes(size)) throw new Error(`queue card ${key}: 未知尺寸 ${size}`);
  if (typeof build !== "function") throw new Error(`queue card ${key}: build 必须是函数`);
  if (typeof patch !== "function") throw new Error(`queue card ${key}: patch 必须是函数`);
  return Object.freeze({ key, data, title, tab, size, build, patch });
}

// 简单卡片（标题 + 待处理数 + 状态 + 规则 + 可选指标）不用写函数，一行登记即可。
function metricCard(definition) {
  return defineQueueCard({
    ...definition,
    build: (document, card) => createGenericCard(document, card, definition.metrics || []),
    patch: patchGenericCard,
  });
}

// 「常用」页：顺序就是页面上的排布顺序。
const COMMON_CARDS = Object.freeze([
  defineQueueCard({ key: "waterwheel", data: "waterwheel", title: "水车水滴", tab: "common", size: "lg", build: createWaterwheelCard, patch: patchWaterwheelCard }),
  // 「看视频奖励」紧跟水车卡片（水车视频奖励开关在水车卡片里，其余 6 项在此卡片）。
  defineQueueCard({ key: "video-reward", data: "videoReward", title: "看视频奖励", tab: "common", size: "lg", build: createVideoRewardCard, patch: patchVideoRewardCard }),
  // 「到达型奖励领取」紧跟看视频奖励卡片（等级奖励 2 项默认关、其余默认开，与看视频奖励的默认开不同）。
  defineQueueCard({ key: "level-reward", data: "levelReward", title: "到达型奖励领取（花艺三线/签到/周活跃默认开启）", tab: "common", size: "lg", build: createLevelRewardCard, patch: patchLevelRewardCard }),
  // 「邮件附件自动领取」紧跟等级奖励补领卡片（同样默认开启，且是白拿已发放的产出）。
  defineQueueCard({ key: "mail-claim", data: "mailClaim", title: "邮件附件自动领取", tab: "common", size: "md", build: createMailClaimCard, patch: patchMailClaimCard }),
  defineQueueCard({ key: "yz-call", data: "yzCall", title: "为紫打call 每日免费道具", tab: "common", size: "md", build: createYzCallCard, patch: patchYzCallCard }),
  metricCard({ key: "free-water", data: "freeWater", title: "挑水工水滴", tab: "common", size: "md" }),
  defineQueueCard({ key: "ordinary-resident", data: "ordinary", title: "普通居民订单", tab: "common", size: "lg", build: createOrdinaryCard, patch: patchOrdinaryCard }),
  defineQueueCard({ key: "satin-material", data: "satin", title: "丝绸建材", tab: "common", size: "md", build: createSatinMaterialCard, patch: patchSatinMaterialCard }),
  defineQueueCard({ key: "experience-guard", data: "experienceGuard", title: "经验保护", tab: "common", size: "full", build: createExperienceGuardCard, patch: patchExperienceGuardCard }),
  metricCard({ key: "land-replant", data: "land", title: "土地补种", tab: "common", size: "md" }),
  defineQueueCard({ key: "main-task", data: "mainTask", title: "主线任务", tab: "common", size: "md", build: createMainTaskCard, patch: patchMainTaskCard }),
  defineQueueCard({ key: "customer-order", data: "customer", title: "顾客订单", tab: "common", size: "md", build: createCustomerOrderCard, patch: patchCustomerOrderCard }),
]);

// 「不常用」页：顺序就是页面上的排布顺序。
const SECONDARY_CARDS = Object.freeze([
  defineQueueCard({ key: "flower-rack", data: "flowerRack", title: "花架金币", tab: "secondary", size: "lg", build: createFlowerRackCard, patch: patchFlowerRackCard }),
  metricCard({ key: "palace-order", data: "palace", title: "宫廷订单", tab: "secondary", size: "md" }),
  metricCard({ key: "guild-land", data: "guild", title: "公会土地", tab: "secondary", size: "md" }),
  defineQueueCard({ key: "pearl", data: "pearl", title: "珍珠采集", tab: "secondary", size: "md", build: createPearlCard, patch: patchPearlCard }),
  defineQueueCard({
    key: "material-shop",
    data: "materialShop",
    title: "材料商城",
    tab: "secondary",
    size: "md",
    // 材料商城多要一个「元宝价格上限」下拉的可选值，来自渲染器选项。
    build: (document, card, options) => createMaterialShopCard(document, card, options.materialShopCostOptions || []),
    patch: patchMaterialShopCard,
  }),
]);

// 按登记顺序建卡，返回「数据键 → 卡片记录」。render 阶段不再重建，只打补丁。
function createQueueCards(definitions, document, options) {
  const records = {};
  for (const card of definitions) records[card.data] = card.build(document, card, options);
  return records;
}

function patchQueueCards(definitions, records, view, document, options) {
  for (const card of definitions) {
    card.patch(records[card.data], view?.[card.data] ?? {}, document, options);
  }
}

export {
  CARD_SIZES,
  CARD_TABS,
  COMMON_CARDS,
  SECONDARY_CARDS,
  createQueueCards,
  defineQueueCard,
  metricCard,
  patchQueueCards,
};
