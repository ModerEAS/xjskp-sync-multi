// 控制台前端配置常量：队列分组、标签页键、材料商城花费阈值与游戏版本文案。

const QUEUE_MODULE_GROUPS = {
  common: [
    { label: "水车水滴", aliases: ["水车水桶"] },
    { label: "挑水工水滴" },
    { label: "普通居民订单" },
    { label: "丝绸建材", aliases: ["丝绸/建材"] },
    { label: "经验保护" },
    { label: "土地补种" },
    { label: "主线任务" },
    { label: "顾客订单" },
  ],
  secondary: [
    { label: "宫廷订单" },
    { label: "公会土地" },
    { label: "花架金币" },
    { label: "珍珠采集" },
    { label: "材料商城" },
  ],
  activities: [
    { area: "莳花纪闻" },
  ],
};

const QUEUE_TAB_KEYS = new Set(["common", "secondary", "activities", "cyclic-note", "team-orders"]);

// 未接线开关的固定提示文案（用户 2026-12-09：「把图标先做成灰的，实际接完了之后才让我能选」）。
// 必须放在模块顶部：app.js 在模块求值阶段就会跑 bootstrap → refreshAll → renderQueue，
// 常量若声明在 bootstrap 之后会被 TDZ 命中（Cannot access before initialization）。
// 哪些键算「未接线」只由服务端 /api/profiles 的 settingAvailability 决定，前端不猜。
const UNWIRED_SETTING_NOTICE = "尚未接线，暂不可选";

const MATERIAL_SHOP_REFRESH_MAX_COST_OPTIONS = [0, 1, 2, 4, 8, 12, 16];
const GAME_VERSION_COPY = {
  unknown: "尚未检查官方版本",
  same: "当前运行版本已是官方最新版本",
  newer: "发现官方新版本",
  older: "当前运行版本高于官方返回版本",
  different: "当前运行版本与官方版本不同",
};

function getMaterialShopRefreshMaxSpend(maxCostYuanbao) {
  return [1, 2, 4, 8, 12, 16]
    .filter((cost) => cost <= maxCostYuanbao)
    .reduce((total, cost) => total + cost, 0);
}

function normalizeCustomerOrderRewardReleaseMask(value) {
  return typeof value === "number"
    && Number.isSafeInteger(value)
    && value >= 0
    && value <= 7
    ? value
    : 4;
}

export {
  QUEUE_MODULE_GROUPS, QUEUE_TAB_KEYS, UNWIRED_SETTING_NOTICE, MATERIAL_SHOP_REFRESH_MAX_COST_OPTIONS, GAME_VERSION_COPY,
  getMaterialShopRefreshMaxSpend, normalizeCustomerOrderRewardReleaseMask,
};
