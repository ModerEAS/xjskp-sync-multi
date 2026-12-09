import {
  setAttributeIfChanged,
  setBooleanPropertyIfChanged,
  setTextIfChanged,
  setValueIfChanged,
  toggleClassIfChanged,
} from "./dom-patch.js";
import { createCyclicStoryRenderer } from "./cyclic-story-view.js";

const QUEUE_STATES = ["pending", "idle", "blocked"];
const TAB_KEYS = ["common", "secondary", "activities", "cyclic-note", "team-orders"];

export function createQueueDashboardRenderer(getNode, options = {}) {
  const document = getNode("queueMatrix").ownerDocument;
  const tabs = new Map([
    ["common", getNode("queueTabCommon")],
    ["secondary", getNode("queueTabSecondary")],
    ["activities", getNode("queueTabActivities")],
    ["cyclic-note", getNode("queueTabCyclicNote")],
    ["team-orders", getNode("queueTabTeamOrders")],
  ]);
  const shell = {
    queueMatrix: getNode("queueMatrix"),
    teamOrderPanel: getNode("teamOrderPanel"),
    cycle: getNode("queueCycleValue"),
    step: getNode("queueStepValue"),
    stopBanner: getNode("automationStopBanner"),
    stopTitle: getNode("automationStopTitle"),
    stopMessage: getNode("automationStopMessage"),
  };
  setAttributeIfChanged(shell.cycle, "data-queue-field", "cycle");
  setAttributeIfChanged(shell.step, "data-queue-field", "step");

  const common = createCommonCards(document, options);
  const secondary = createSecondaryCards(document, options);
  const cyclicStory = createCyclicStoryRenderer(document, "queue-layout-activities-1");
  setAttributeIfChanged(cyclicStory.root, "data-queue-card", "cyclic-story");
  const cyclicNoteHost = createElement(document, "div", ["queue-dynamic-items"]);
  cyclicNoteHost.id = "cyclicNoteHost";
  const empty = createTextLeaf(
    document,
    "div",
    "暂无自动化监控数据。可先执行“只查订单”或等待当前循环写入状态。",
    "queue-empty",
    ["queue-empty"],
  );
  shell.queueMatrix.append(
    ...Object.values(common).map((record) => record.root),
    ...Object.values(secondary).map((record) => record.root),
    cyclicStory.root,
    cyclicNoteHost,
    empty,
  );
  const teamOrderSettings = createTeamOrderSettings(document, getNode("teamOrderProtectionControl"));

  return {
    render(view, renderOptions = {}) {
      const activeTab = TAB_KEYS.includes(view.activeTab) ? view.activeTab : "common";
      patchTabs(tabs, activeTab);
      setTextIfChanged(shell.cycle, view.cycle);
      setTextIfChanged(shell.step, view.step);
      patchStopBanner(shell, view.stopInfo);
      setBooleanPropertyIfChanged(shell.queueMatrix, "hidden", activeTab === "team-orders");
      setBooleanPropertyIfChanged(shell.teamOrderPanel, "hidden", activeTab !== "team-orders");
      setAttributeIfChanged(shell.queueMatrix, "class", `queue-matrix queue-matrix-${activeTab}`);
      patchVisibility(common, activeTab === "common");
      patchVisibility(secondary, activeTab === "secondary");
      setBooleanPropertyIfChanged(
        cyclicStory.root,
        "hidden",
        activeTab !== "activities",
      );
      setBooleanPropertyIfChanged(
        cyclicNoteHost,
        "hidden",
        activeTab !== "cyclic-note" || !view.statusOk || !view.secondary.cyclicNoteVisible,
      );
      setBooleanPropertyIfChanged(empty, "hidden", activeTab === "team-orders" || view.statusOk);

      patchCommon(common, view.common, document, renderOptions);
      patchSecondary(secondary, view.secondary, document, renderOptions);
      cyclicStory.render(view.cyclicStory);
      patchTeamOrderSettings(teamOrderSettings, view.teamOrderSettings, document, renderOptions);
    },
  };
}

function createCommonCards(document, options) {
  return {
    waterwheel: createWaterwheelCard(document, "queue-layout-common-1"),
    // 「看视频奖励」紧跟水车卡片（水车视频奖励开关在水车卡片里，其余 6 项在此卡片）。
    videoReward: createVideoRewardCard(document, "queue-layout-common-video-reward"),
    // 「到达型奖励领取」紧跟看视频奖励卡片（7 项开关默认关闭、待实机验证，和看视频奖励相反）。
    levelReward: createLevelRewardCard(document, "queue-layout-common-level-reward"),
    // 「邮件附件自动领取」紧跟等级奖励补领卡片（同样默认开启，且是白拿已发放的产出）。
    mailClaim: createMailClaimCard(document, "queue-layout-common-mail-claim"),
    freeWater: createGenericCard(document, "free-water", "挑水工水滴", "queue-layout-common-2"),
    ordinary: createOrdinaryCard(document, "queue-layout-common-3"),
    satin: createSatinMaterialCard(document, "queue-layout-common-4"),
    experienceGuard: createExperienceGuardCard(document, "queue-layout-common-5", options),
    land: createGenericCard(document, "land-replant", "土地补种", "queue-layout-common-6"),
    mainTask: createMainTaskCard(document, "queue-layout-common-7"),
    customer: createCustomerOrderCard(document, "queue-layout-common-8"),
  };
}

function createSecondaryCards(document, options) {
  return {
    flowerRack: createFlowerRackCard(document, "queue-layout-secondary-1"),
    palace: createGenericCard(document, "palace-order", "宫廷订单", "queue-layout-secondary-2"),
    guild: createGenericCard(document, "guild-land", "公会土地", "queue-layout-secondary-3"),
    pearl: createPearlCard(document, "queue-layout-secondary-4"),
    materialShop: createMaterialShopCard(
      document,
      "queue-layout-secondary-5",
      options.materialShopCostOptions || [],
    ),
  };
}

function patchCommon(records, view, document, options) {
  patchWaterwheelCard(records.waterwheel, view.waterwheel);
  patchVideoRewardCard(records.videoReward, view.videoReward);
  patchLevelRewardCard(records.levelReward, view.levelReward);
  patchMailClaimCard(records.mailClaim, view.mailClaim);
  patchGenericCard(records.freeWater, view.freeWater);
  patchOrdinaryCard(records.ordinary, view.ordinary, document, options);
  patchGenericCard(records.satin, view.satin);
  for (const [field, value] of [
    ["satin-value", view.satin.satin],
    ["material-value", view.satin.material],
    ["satin-completed", view.satin.satinCompleted],
    ["satin-limit", view.satin.satinLimit],
    ["satin-cooldown", view.satin.satinCooldown],
    ["satin-missing", view.satin.satinMissing],
    ["material-completed", view.satin.materialCompleted],
    ["material-limit", view.satin.materialLimit],
    ["material-cooldown", view.satin.materialCooldown],
    ["material-missing", view.satin.materialMissing],
  ]) patchMetric(records.satin.metrics, field, value);
  patchExperienceGuardCard(records.experienceGuard, view.experienceGuard, document, options);
  patchGenericCard(records.land, view.land);
  patchMainTaskCard(records.mainTask, view.mainTask);
  patchCustomerOrderCard(records.customer, view.customer);
}

function patchSecondary(records, view, document, options) {
  patchGenericCard(records.palace, view.palace);
  patchGenericCard(records.guild, view.guild);
  patchFlowerRackCard(records.flowerRack, view.flowerRack, document, options);
  patchPearlCard(records.pearl, view.pearl, document, options);
  patchMaterialShopCard(records.materialShop, view.materialShop, document, options);
}

function createGenericCard(document, key, title, layoutClass, metricDefinitions = []) {
  const record = createCardShell(document, key, title, layoutClass, { pending: true, status: true, rule: true });
  record.metrics = createMetrics(document, metricDefinitions);
  if (record.metrics.root) record.root.append(record.metrics.root);
  record.root.append(record.status, record.rule);
  return record;
}

function createSatinMaterialCard(document, layoutClass) {
  const record = createGenericCard(document, "satin-material", "丝绸建材", layoutClass, [
    metric("丝绸", "satin-value"),
    metric("建材", "material-value"),
    pairMetric("丝绸完成", "satin-completed", "satin-limit"),
    metric("丝绸状态", "satin-cooldown"),
    metric("丝绸缺货", "satin-missing"),
    pairMetric("建材完成", "material-completed", "material-limit"),
    metric("建材状态", "material-cooldown"),
    metric("建材缺货", "material-missing"),
  ]);
  record.metrics.root.classList.add("satin-material-metrics");
  return record;
}

// 「看视频奖励」6 个开关（水车视频奖励单独放在水车卡片里）。
// 每个开关都配一行中文小字说明「每日次数 + 奖励」，用户不需要知道内部 env 名。
// 2026-12-08 用户决定：7 项默认全部开启，控制台逐项关闭。卡片上的 rule 会写明风险
// （绕过广告直发，账号可能被风控），关闭后下一轮自动化循环生效。
const VIDEO_REWARD_SWITCHES = [
  {
    id: "videoRewardShopGiftbagYuanbaoToggle",
    settingKey: "claimShopGiftbagYuanbaoVideo",
    title: "商城礼包看视频领元宝",
    description: "每日 4 次，元宝 ×5/6/7/8 递增；走礼包卡领取，不是丢弃礼包",
  },
  {
    id: "videoRewardShopGiftbagWaterToggle",
    settingKey: "claimShopGiftbagWaterVideo",
    title: "商城礼包看视频领水滴",
    description: "每日 10 次上限；当前版本商城无水滴礼包，通常没有可领目标",
  },
  {
    id: "videoRewardPearlToggle",
    settingKey: "claimPearlVideoReward",
    title: "观看视频领珍珠",
    description: "每日 2 次，珍珠 ×500；需要主线任务前置已解锁",
  },
  {
    id: "videoRewardDoubleGoldToggle",
    settingKey: "claimDoubleGoldVideo",
    title: "看视频双倍金币",
    description: "每日上限 999，只加 4 小时双倍金币 buff，不掉道具",
  },
  {
    id: "videoRewardWaterSupplementToggle",
    settingKey: "claimWaterSupplementVideo",
    title: "中午/晚上水滴补领",
    description: "每日 3 次，水滴 ×30；中午档与晚上档各领一次",
  },
  {
    id: "videoRewardGuildToggle",
    settingKey: "claimGuildVideoReward",
    title: "公会视频建设",
    description: "每日 1 次，元宝 ×10 + 公会币/公会财富 ×20",
  },
  {
    // 升级弹窗里那个「分享/看视频」按钮：元宝5 + 水滴5 + 金币1000。
    // 只在「等级真的上涨」时触发一次（每级 1 次、每天最多 3 次），绝不遍历历史等级；
    // 协议层错过就补不回来（9905 实机：历史等级 id 静默不发奖）。默认关闭。
    id: "videoRewardLevelUpShareToggle",
    settingKey: "claimLevelUpShareReward",
    title: "升级弹窗分享/看视频奖励",
    description: "每升 1 级 1 次、每天最多 3 次，元宝×5 + 水滴×5 + 金币×1000；绕过广告直发，有风控风险",
  },
  {
    // 首次制作某个花艺品时弹的那个「分享/看视频」按钮：元宝5 + 水滴5 + 金币1000。
    // 按 artId 一次性发放（服务端账本 c_share[6] + flowerArtTot.flowerArt.sRecvList），
    // 单轮最多 1 次、每天最多 5 次；协议层错过就补不回来。
    id: "videoRewardFlowerArtFirstShareToggle",
    settingKey: "claimFlowerArtFirstShareReward",
    title: "首次制作花艺品分享/看视频奖励",
    description: "每个花艺品首次制作时 1 次（每天最多 5 次），元宝×5 + 水滴×5 + 金币×1000；绕过广告直发，有风控风险",
  },
];

function createVideoRewardCard(document, layoutClass) {
  // 这张卡没有「待处理」概念（开关全是账号设置），所以不创建 pending 部件。
  const record = createCardShell(
    document,
    "video-reward",
    "看视频奖励",
    layoutClass,
    { status: true, rule: true },
  );
  // 水车视频奖励的开关放在水车卡片里，这里只放其余 6 个。
  const switches = VIDEO_REWARD_SWITCHES.map((definition) => {
    const label = createElement(document, "label", ["queue-switch", "video-reward-switch"]);
    setAttributeIfChanged(label, "for", definition.id);
    const toggle = createControl(document, "input", definition.id, { type: "checkbox" });
    const text = createElement(document, "span");
    const description = createTextLeaf(
      document,
      "small",
      definition.description,
      `${definition.id}-description`,
    );
    text.append(createTextLeaf(document, "strong", definition.title), description);
    label.append(toggle, text);
    return { ...definition, label, toggle, description };
  });
  record.root.append(
    ...switches.map((item) => item.label),
    record.status,
    record.rule,
  );
  return { ...record, switches };
}

function patchVideoRewardCard(record, view) {
  // 这张卡没有 pending 语义（开关都是账号设置），所以不复用 patchGenericCard。
  patchQueueState(record.root, view.state);
  setTextIfChanged(record.status, view.status || "-");
  setTextIfChanged(record.rule, view.rule || "");
  setBooleanPropertyIfChanged(record.rule, "hidden", !view.rule);
  for (const item of record.switches) {
    const name = `${item.settingKey}Enabled`;
    setBooleanPropertyIfChanged(item.toggle, "checked", view[name] === true);
    setBooleanPropertyIfChanged(item.toggle, "disabled", view.disabled === true);
  }
}

// 「到达型奖励领取」7 个开关：都是「已经到达、只是没点领取」的白拿奖励（不绕过广告、不产生新收益）。
// **全部默认关闭、标注「待实机验证」**：相关接口只有客户端与配置证据，返回体/幂等语义未在实机确认，
// 按「没验证完不进生产」的约束默认关。奖励道具按激活配置表发放，文案不写死元宝或金币。
const LEVEL_REWARD_SWITCHES = [
  {
    id: "levelRewardSysToggle",
    settingKey: "claimLevelSysReward",
    title: "任务等级奖励（⚠ 待实机验证）",
    description: "c_task_sys_lvl：补领已到达未领的 1/4/5/10 级档位，按当前表发元宝或金币；默认关闭（待实机验证）",
  },
  {
    id: "levelRewardRoadGrowToggle",
    settingKey: "claimRoadGrowReward",
    title: "成长之路等级节点（⚠ 待实机验证）",
    description: "c_task_roadGrow：补领已到达未领的 6/9/12/14/16/18/20 级节点，元宝或随机土壤；默认关闭（待实机验证）",
  },
  {
    // 花艺三线「达档即领」（c_flowerCollect type=11/12/13，gs.collectRwd.recv {type}）。
    id: "collectionTierRewardToggle",
    settingKey: "claimCollectionTierReward",
    title: "花艺三线达档（⚠ 待实机验证）",
    description: "花农/收藏/花艺创作三线各 52 档，按经验门槛领；累计 7110 元宝 + 加速卡/金币/水滴/称号；默认关闭（待实机验证）",
  },
  {
    // 每日签到（c_open.sys_sign，gs.sign.sign {patchDay:null}）：付费补签永远不会自动发。
    id: "dailySignRewardToggle",
    settingKey: "claimDailySignReward",
    title: "每日签到（⚠ 待实机验证）",
    description: "每天自动签到一次；60 天周期里 20 天给元宝 20；只签今天，不会花钱补签；默认关闭（待实机验证）",
  },
  {
    // 累计签到档（c_sign.$grade=[7,14,21,28]，gs.sign.recvGradeRwd {gradeIdx}）：跟随每日签到主开关。
    id: "signGradeRewardToggle",
    settingKey: "claimSignGradeReward",
    title: "累计签到 7/14/21/28 天档（⚠ 待实机验证）",
    description: "累计签到 7/14/21/28 天各一档（水滴/花坊币/加速卡/元宝 100）；主开关关时跟着关；默认关闭（待实机验证）",
  },
  {
    // 周活跃任务（c_task_week 5 档，gs.taskWeek.recv {id}）：必领先于成长之路宝箱。
    id: "taskWeekRewardToggle",
    settingKey: "claimTaskWeekReward",
    title: "周活跃任务档位（⚠ 待实机验证）",
    description: "每周 5 档（活跃度 100/200/350/500/650），元宝 70/周 + 水滴/雇佣书/加速卡/花坊币；默认关闭（待实机验证）",
  },
  {
    // 成长之路宝箱（c_task_roadGrow 4 档，gs.roadGrow.recvBox {idx}）：看成长积分，排在周活跃之后。
    id: "roadGrowBoxRewardToggle",
    settingKey: "claimRoadGrowBoxReward",
    title: "成长之路宝箱（⚠ 待实机验证）",
    description: "成长积分到档领 4 个宝箱（金币 1 万 + 2 张 VIP 特权卡 + 花种，0 元宝）；默认关闭（待实机验证）",
  },
];

function createLevelRewardCard(document, layoutClass) {
  // 这张卡没有「待处理」语义（全是账号设置），所以不创建 pending 部件。
  const record = createCardShell(
    document,
    "level-reward",
    "到达型奖励领取（默认关闭，待实机验证）",
    layoutClass,
    { status: true, rule: true },
  );
  const switches = LEVEL_REWARD_SWITCHES.map((definition) => {
    const label = createElement(document, "label", ["queue-switch", "level-reward-switch"]);
    setAttributeIfChanged(label, "for", definition.id);
    const toggle = createControl(document, "input", definition.id, { type: "checkbox" });
    const text = createElement(document, "span");
    const description = createTextLeaf(
      document,
      "small",
      definition.description,
      `${definition.id}-description`,
    );
    // 「尚未接线，暂不可选」提示：文案由 app.js 依据服务端 settingAvailability 事实填入，
    // 默认 hidden；已接线的开关永远不会显示它（不给用户看技术细节）。
    const unwiredNotice = createTextLeaf(
      document,
      "small",
      "",
      `${definition.id}-unwired`,
    );
    unwiredNotice.hidden = true;
    text.append(
      createTextLeaf(document, "strong", definition.title),
      description,
      unwiredNotice,
    );
    label.append(toggle, text);
    return { ...definition, label, toggle, description, unwiredNotice };
  });
  record.root.append(
    ...switches.map((item) => item.label),
    record.status,
    record.rule,
  );
  return { ...record, switches };
}

function patchLevelRewardCard(record, view) {
  // 与「看视频奖励」卡片一致：没有 pending 语义，所以不复用 patchGenericCard。
  patchQueueState(record.root, view.state);
  setTextIfChanged(record.status, view.status || "-");
  setTextIfChanged(record.rule, view.rule || "");
  setBooleanPropertyIfChanged(record.rule, "hidden", !view.rule);
  for (const item of record.switches) {
    const name = `${item.settingKey}Enabled`;
    // 未接线（服务端 settingAvailability 判定）：灰显不可选 + 强制显示为关闭 + 写明原因。
    // 已接线的开关按账号设置原样显示，行为与旧版本完全一致。
    const unwiredNotice = view.unwired?.[item.settingKey] || "";
    setBooleanPropertyIfChanged(item.toggle, "checked", !unwiredNotice && view[name] === true);
    setBooleanPropertyIfChanged(
      item.toggle,
      "disabled",
      view.disabled === true || Boolean(unwiredNotice),
    );
    setTextIfChanged(item.unwiredNotice, unwiredNotice);
    setBooleanPropertyIfChanged(item.unwiredNotice, "hidden", !unwiredNotice);
  }
}

// 「邮件附件自动领取」2 个开关。
// 收益依据（runtime/tmp/module-patch/impl-mail.md §5）：邮件附件是已经发给玩家的产出，
// 过期（IMail.eTime 或 c_mail.hours，主流 168h=7 天）会被服务端连邮件一起删除、永久找不回；
// 领取只发 gs.mail.pick（收附件），不涉及广告/分享/支付。
// 但该接口尚未实机验证，按用户指令「没测试完的功能不要进入生产环境」：
//   · claimMailRewards 默认关闭（只有显式 true 才开）；
//   · mailClaimRespectExperienceGuard 是保护性开关，默认开启（显式 false 才关）。
const MAIL_CLAIM_SWITCHES = [
  {
    id: "mailClaimRewardsToggle",
    settingKey: "claimMailRewards",
    title: "邮件附件自动领取",
    description: "默认关闭（尚未实机验证）；开启后系统/补偿/活动结算邮件的附件自动领取，每轮最多 8 封、临期优先",
  },
  {
    id: "mailClaimRespectExperienceGuardToggle",
    settingKey: "mailClaimRespectExperienceGuard",
    title: "领取前检查经验保护",
    description: "默认开启；领前会估算附件经验，超过经验保护线的邮件延后到下一轮，临期邮件仍优先领",
  },
];

function createMailClaimCard(document, layoutClass) {
  // 这张卡没有「待处理」语义（全是账号设置），所以不创建 pending 部件。
  const record = createCardShell(
    document,
    "mail-claim",
    "邮件附件自动领取",
    layoutClass,
    { status: true, rule: true },
  );
  const switches = MAIL_CLAIM_SWITCHES.map((definition) => {
    const label = createElement(document, "label", ["queue-switch", "mail-claim-switch"]);
    setAttributeIfChanged(label, "for", definition.id);
    const toggle = createControl(document, "input", definition.id, { type: "checkbox" });
    const text = createElement(document, "span");
    const description = createTextLeaf(
      document,
      "small",
      definition.description,
      `${definition.id}-description`,
    );
    text.append(createTextLeaf(document, "strong", definition.title), description);
    label.append(toggle, text);
    return { ...definition, label, toggle, description };
  });
  record.root.append(
    ...switches.map((item) => item.label),
    record.status,
    record.rule,
  );
  return { ...record, switches };
}

function patchMailClaimCard(record, view) {
  // 与「等级奖励补领 / 看视频奖励」卡片一致：没有 pending 语义，不复用 patchGenericCard。
  patchQueueState(record.root, view.state);
  setTextIfChanged(record.status, view.status || "-");
  setTextIfChanged(record.rule, view.rule || "");
  setBooleanPropertyIfChanged(record.rule, "hidden", !view.rule);
  for (const item of record.switches) {
    const name = `${item.settingKey}Enabled`;
    setBooleanPropertyIfChanged(item.toggle, "checked", view[name] === true);
    setBooleanPropertyIfChanged(item.toggle, "disabled", view.disabled === true);
  }
}

function createWaterwheelCard(document, layoutClass) {
  const record = createCardShell(
    document,
    "waterwheel",
    "水车水滴",
    layoutClass,
    { pending: true, status: true, rule: true },
  );
  const bucketReceiveLabel = createElement(document, "label", ["queue-switch"]);
  setAttributeIfChanged(bucketReceiveLabel, "for", "waterwheelBucketReceiveToggle");
  const bucketReceiveToggle = createControl(
    document,
    "input",
    "waterwheelBucketReceiveToggle",
    { type: "checkbox" },
  );
  const bucketReceiveEnabledText = createTextLeaf(
    document,
    "b",
    "",
    "waterwheel-bucket-receive-enabled",
  );
  bucketReceiveLabel.append(
    bucketReceiveToggle,
    createTextLeaf(document, "span", "领取水车水桶"),
    bucketReceiveEnabledText,
  );

  const videoBucketSkipLabel = createElement(
    document,
    "label",
    ["queue-switch", "waterwheel-video-bucket-skip-switch"],
  );
  setAttributeIfChanged(videoBucketSkipLabel, "for", "waterwheelVideoBucketSkipToggle");
  const videoBucketSkipToggle = createControl(
    document,
    "input",
    "waterwheelVideoBucketSkipToggle",
    { type: "checkbox" },
  );
  const videoBucketSkipText = createElement(document, "span");
  const videoBucketSkipDescription = createTextLeaf(
    document,
    "small",
    "跳过视频观看，领取当前桶基础 3–7 水滴；不是丢弃该桶",
    "waterwheel-video-bucket-skip-description",
  );
  videoBucketSkipText.append(
    createTextLeaf(document, "strong", "跳过视频桶"),
    videoBucketSkipDescription,
  );
  videoBucketSkipLabel.append(videoBucketSkipToggle, videoBucketSkipText);

  // 水车视频奖励（水滴×30，每日 6 次）：与「跳过视频桶」是两件事——
  // 「跳过视频桶」决定视频桶要不要保留，「领取水车视频奖励」决定要不要把该桶的视频奖励领掉。
  const videoRewardLabel = createElement(
    document,
    "label",
    ["queue-switch", "waterwheel-video-reward-switch"],
  );
  setAttributeIfChanged(videoRewardLabel, "for", "waterwheelVideoRewardToggle");
  const videoRewardToggle = createControl(
    document,
    "input",
    "waterwheelVideoRewardToggle",
    { type: "checkbox" },
  );
  const videoRewardText = createElement(document, "span");
  const videoRewardDescription = createTextLeaf(
    document,
    "small",
    "每日 6 次，水滴 ×30；默认开启，可在此关闭",
    "waterwheel-video-reward-description",
  );
  videoRewardText.append(
    createTextLeaf(document, "strong", "领取水车视频奖励"),
    videoRewardDescription,
  );
  videoRewardLabel.append(videoRewardToggle, videoRewardText);

  const metrics = createMetrics(document, [
    metric("水滴", "waterwheel-water-drop"),
    metric("下一滴", "waterwheel-next-drop"),
    pairMetric("已储存水桶", "waterwheel-bucket-current", "waterwheel-bucket-max"),
    pairMetric("今日已领取", "waterwheel-claimed-today", "waterwheel-daily-max"),
    metric("今日剩余", "waterwheel-daily-remaining"),
    metric("下一桶生成", "waterwheel-next-generation"),
    videoMetric("下一桶", "waterwheel-next-bucket", "waterwheel-next-video"),
  ]);
  record.root.append(
    bucketReceiveLabel,
    videoBucketSkipLabel,
    videoRewardLabel,
    metrics.root,
    record.status,
    record.rule,
  );
  return {
    ...record,
    bucketReceiveLabel,
    bucketReceiveToggle,
    bucketReceiveEnabledText,
    videoBucketSkipLabel,
    videoBucketSkipToggle,
    videoBucketSkipDescription,
    videoRewardLabel,
    videoRewardToggle,
    videoRewardDescription,
    metrics,
  };
}

function patchWaterwheelCard(record, view) {
  patchGenericCard(record, view);
  setBooleanPropertyIfChanged(record.bucketReceiveToggle, "checked", view.bucketReceiveEnabled);
  setBooleanPropertyIfChanged(record.bucketReceiveToggle, "disabled", view.bucketReceiveDisabled);
  setTextIfChanged(record.bucketReceiveEnabledText, view.bucketReceiveEnabledText);
  setBooleanPropertyIfChanged(record.videoBucketSkipToggle, "checked", view.videoBucketSkipEnabled);
  setBooleanPropertyIfChanged(record.videoBucketSkipToggle, "disabled", view.videoBucketSkipDisabled);
  setBooleanPropertyIfChanged(record.videoRewardToggle, "checked", view.videoRewardEnabled);
  setBooleanPropertyIfChanged(record.videoRewardToggle, "disabled", view.videoRewardDisabled);
  patchMetric(record.metrics, "waterwheel-water-drop", view.waterDrop);
  patchMetric(record.metrics, "waterwheel-next-drop", view.nextDrop);
  patchMetric(record.metrics, "waterwheel-bucket-current", view.bucketCurrent);
  patchMetric(record.metrics, "waterwheel-bucket-max", view.bucketMax);
  patchMetric(record.metrics, "waterwheel-claimed-today", view.claimedToday);
  patchMetric(record.metrics, "waterwheel-daily-max", view.dailyMax);
  patchMetric(record.metrics, "waterwheel-daily-remaining", view.dailyRemaining);
  patchMetric(record.metrics, "waterwheel-next-generation", view.nextGeneration);
  patchMetric(record.metrics, "waterwheel-next-bucket", view.nextBucket);
  patchMetric(record.metrics, "waterwheel-next-video", "视频");
  setBooleanPropertyIfChanged(
    record.metrics.get("waterwheel-next-video"),
    "hidden",
    !view.nextBucketVideo,
  );
}

function patchGenericCard(record, view) {
  patchQueueState(record.root, view.state);
  patchPending(record, view.hasData, view.pending);
  setTextIfChanged(record.status, view.status || "-");
  setTextIfChanged(record.rule, view.rule || "");
  setBooleanPropertyIfChanged(record.rule, "hidden", !view.rule);
}

function createCardShell(document, key, title, layoutClass, parts = {}) {
  const root = createElement(document, "div", ["queue-card", layoutClass]);
  setAttributeIfChanged(root, "data-queue-card", key);
  const heading = createTextLeaf(document, "strong", title);
  root.append(heading);
  const record = { root, heading };
  if (parts.pending) {
    const pending = createElement(document, "span");
    const pendingData = createElement(document, "span");
    const pendingValue = createTextLeaf(document, "span", "", `${key}-pending`);
    pendingData.append(pendingValue, createTextLeaf(document, "span", " 项待处理"));
    const noData = createTextLeaf(document, "span", "暂无数据");
    pending.append(pendingData, noData);
    root.append(pending);
    Object.assign(record, { pending, pendingData, pendingValue, noData });
  }
  if (parts.status) record.status = createTextLeaf(document, "small", "", `${key}-status`);
  if (parts.rule) {
    const noteStyle = parts.rule === "note";
    record.rule = createTextLeaf(
      document,
      noteStyle ? "p" : "em",
      "",
      `${key}-rule`,
      noteStyle ? ["queue-note"] : [],
    );
  }
  return record;
}

function patchPending(record, hasData, pending) {
  setBooleanPropertyIfChanged(record.pendingData, "hidden", !hasData);
  setBooleanPropertyIfChanged(record.noData, "hidden", hasData);
  setTextIfChanged(record.pendingValue, pending);
}

function createOrdinaryCard(document, layoutClass) {
  const record = createCardShell(document, "ordinary-resident", "普通居民订单", layoutClass);
  const control = createElement(document, "label", ["queue-switch"]);
  setAttributeIfChanged(control, "for", "ordinaryAutoSubmitToggle");
  const input = createControl(document, "input", "ordinaryAutoSubmitToggle", { type: "checkbox" });
  const label = createTextLeaf(document, "span", "自动提交普通居民订单");
  const enabledText = createTextLeaf(document, "b", "", "ordinary-enabled");
  control.append(input, label, enabledText);
  const dailyTargetLabel = createElement(document, "label", ["queue-switch"]);
  setAttributeIfChanged(dailyTargetLabel, "for", "residentOrderDailyTargetInput");
  const dailyTargetInput = createControl(document, "input", "residentOrderDailyTargetInput", {
    type: "number",
    min: "0",
    max: "1000",
    step: "1",
  });
  dailyTargetLabel.append(
    createTextLeaf(document, "span", "每日完成上限"),
    dailyTargetInput,
    createTextLeaf(document, "b", "填 0 表示不限制，默认 200 单"),
  );
  const metrics = createMetrics(document, [
    metric("今日完成", "ordinary-completed"),
    pairMetric("可完成", "ordinary-ready", "ordinary-total"),
    metric("放行原因", "ordinary-gate"),
  ]);
  const slotsHost = createElement(document, "div");
  slotsHost.id = "ordinaryResidentSlotsHost";
  record.root.append(control, dailyTargetLabel, metrics.root, slotsHost);
  return { ...record, input, enabledText, metrics, slotsHost, dailyTargetInput };
}

function patchOrdinaryCard(record, view, document, options) {
  patchQueueState(record.root, view.state);
  setBooleanPropertyIfChanged(record.input, "checked", view.enabled);
  setBooleanPropertyIfChanged(record.input, "disabled", view.disabled);
  setTextIfChanged(record.enabledText, view.enabledText);
  patchDraftValue(document, record.dailyTargetInput, view.dailyTarget, options);
  setBooleanPropertyIfChanged(
    record.dailyTargetInput,
    "disabled",
    view.dailyTargetDisabled ?? view.disabled,
  );
  patchMetric(record.metrics, "ordinary-completed", view.completed);
  patchMetric(record.metrics, "ordinary-ready", view.ready);
  patchMetric(record.metrics, "ordinary-total", view.total);
  patchMetric(record.metrics, "ordinary-gate", view.gateReason);
}

function createCustomerOrderCard(document, layoutClass) {
  const record = createCardShell(
    document,
    "customer-order",
    "顾客订单",
    layoutClass,
    { pending: true, status: true, rule: true },
  );
  const metrics = createMetrics(document, [
    pairMetric("今日完成", "customer-order-daily-completed", "customer-order-daily-limit"),
  ]);
  metrics.root.classList.add("customer-order-daily-metrics");
  const releasePanel = createElement(document, "div", ["customer-order-reward-switches"]);
  releasePanel.append(createTextLeaf(document, "strong", "花坊币收益放行"));
  const controls = {};
  for (const reward of [1, 2, 3]) {
    const id = `customerOrderReward${reward}Toggle`;
    const label = createElement(document, "label", ["queue-switch"]);
    setAttributeIfChanged(label, "for", id);
    const input = createControl(document, "input", id, { type: "checkbox" });
    label.append(input, createTextLeaf(document, "span", `收益 ${reward}`));
    releasePanel.append(label);
    controls[reward] = { label, input };
  }
  const releaseSummary = createTextLeaf(document, "small", "", "customer-order-release-summary");
  const settingsStatus = createTextLeaf(document, "small", "", "customer-order-settings-status");
  record.root.append(metrics.root, releasePanel, releaseSummary, settingsStatus, record.status, record.rule);
  return { ...record, metrics, releasePanel, controls, releaseSummary, settingsStatus };
}

function patchCustomerOrderCard(record, view) {
  patchQueueState(record.root, view.state);
  patchPending(record, view.hasData, view.pending);
  patchMetric(record.metrics, "customer-order-daily-completed", view.dailyCompleted);
  patchMetric(record.metrics, "customer-order-daily-limit", view.dailyLimit);
  for (const reward of [1, 2, 3]) {
    const control = record.controls[reward];
    const enabled = view[`reward${reward}`] ?? view[`reward${reward}Enabled`];
    setBooleanPropertyIfChanged(control.input, "checked", enabled === true);
    setBooleanPropertyIfChanged(control.input, "disabled", view.rewardControlsDisabled === true);
    setAttributeIfChanged(control.input, "aria-busy", view.rewardSettingsBusy ? "true" : "false");
    setAttributeIfChanged(
      control.input,
      "data-settings-transaction-state",
      view.rewardSettingsState || "idle",
    );
  }
  setTextIfChanged(record.releaseSummary, view.releaseSummary || view.rewardReleaseSummary || "");
  setTextIfChanged(record.settingsStatus, view.settingsStatus || "");
  setTextIfChanged(record.status, view.status || "-");
  setTextIfChanged(record.rule, view.rule || "");
  setBooleanPropertyIfChanged(record.rule, "hidden", !view.rule);
}

function createExperienceGuardCard(document, layoutClass, options = {}) {
  const record = createCardShell(
    document,
    "experience-guard",
    "经验保护",
    layoutClass,
    { pending: true, rule: true },
  );
  record.root.classList.add("experience-guard-queue-card");
  const panel = createElement(document, "section", ["experience-guard-panel"]);
  setAttributeIfChanged(panel, "aria-label", "经验保护设置与状态");
  // 等级布防模式（单选）：默认 protect，用户 2026-12-09 选定「选项 C」= follow。
  // 两个选项必须写清代价：follow 放宽的是"升级前不拦"，安全阀（异常跳跃熔断）仍然保留。
  const modeControl = createElement(document, "fieldset", ["experience-guard-mode-control"]);
  const modeProtectInput = createControl(
    document,
    "input",
    "experienceGuardModeProtectInput",
    { type: "radio", name: "experienceGuardMode", value: "protect" },
  );
  const modeProtectLabel = createElement(document, "label", ["experience-guard-mode-option"]);
  setAttributeIfChanged(modeProtectLabel, "for", "experienceGuardModeProtectInput");
  const modeProtectText = createElement(document, "span");
  modeProtectText.append(
    createTextLeaf(document, "strong", "保护模式（默认）"),
    createTextLeaf(
      document,
      "small",
      "0.5% 经验阈值 + 等级上限双保险；等级越过上限立即熔断，所有有经验动作暂停，需人工「重新布防」",
      "experience-guard-mode-protect-description",
    ),
  );
  modeProtectLabel.append(modeProtectInput, modeProtectText);
  const modeFollowInput = createControl(
    document,
    "input",
    "experienceGuardModeFollowInput",
    { type: "radio", name: "experienceGuardMode", value: "follow" },
  );
  const modeFollowLabel = createElement(document, "label", ["experience-guard-mode-option"]);
  setAttributeIfChanged(modeFollowLabel, "for", "experienceGuardModeFollowInput");
  const modeFollowText = createElement(document, "span");
  modeFollowText.append(
    createTextLeaf(document, "strong", "自动跟进模式（选项 C）"),
    createTextLeaf(
      document,
      "small",
      "阈值按 0 处理、升级前不拦；等级正常上涨自动跟进上限（= 自动重新布防）。安全阀保留：单次同步跳 2 级及以上或经验与等级矛盾时仍熔断，需人工重新布防",
      "experience-guard-mode-follow-description",
    ),
  );
  modeFollowLabel.append(modeFollowInput, modeFollowText);
  const modeNote = createTextLeaf(
    document,
    "small",
    "",
    "experience-guard-mode-note",
  );
  modeNote.classList.add("queue-note");
  modeControl.append(
    createTextLeaf(document, "legend", "等级布防模式"),
    modeProtectLabel,
    modeFollowLabel,
    modeNote,
  );
  const control = createElement(document, "label", ["experience-guard-percent-control"]);
  const inputWrap = createElement(document, "span", ["experience-guard-input-wrap"]);
  const input = createControl(document, "input", "experienceGuardThresholdInput", {
    type: "number",
    min: "0",
    step: "0.01",
    inputmode: "decimal",
  });
  inputWrap.append(input, createTextLeaf(document, "span", "%"));
  control.append(createTextLeaf(document, "span", "经验保护百分比"), inputWrap);
  const status = createLabeledValue(document, "经验保护状态：", "experience-status");
  const threshold = createLabeledValue(document, "经验保护线：", "experience-threshold");
  const remaining = createLabeledValue(document, "距离经验保护线：", "experience-remaining");
  // 阶段三提醒：升级弹窗里的分享/看视频奖励错过就没了（协议层补不回来）。
  const levelUpShareTip = createTextLeaf(
    document,
    "small",
    "升级弹窗提醒：刚升级时游戏里的升级弹窗有「分享/看视频领 元宝5 + 水滴5 + 金币1000」，关掉就没了（后台补不回来），想拿请手动点一下。",
    "experience-levelup-share-tip",
  );
  levelUpShareTip.classList.add("queue-note");
  const rearm = createElement(document, "div", ["experience-guard-rearm"]);
  const rearmButton = createControl(document, "button", "experienceGuardRearmButton", {
    type: "button",
  });
  const rearmStatus = createTextLeaf(
    document,
    "small",
    "",
    "experience-rearm-status",
  );
  rearmButton.addEventListener("click", () => options.onExperienceGuardRearm?.());
  rearm.append(rearmButton, rearmStatus);
  panel.append(
    modeControl,
    control,
    status.root,
    threshold.root,
    remaining.root,
    levelUpShareTip,
    rearm,
  );
  record.root.append(panel, record.rule);
  return {
    ...record,
    panel,
    modeControl,
    modeProtectInput,
    modeFollowInput,
    modeNote,
    input,
    status: status.value,
    threshold: threshold.value,
    remaining: remaining.value,
    rearm,
    rearmButton,
    rearmStatus,
    levelUpShareTip,
  };
}

function patchExperienceGuardCard(record, view, document, options) {
  patchQueueState(record.root, view.state);
  patchPending(record, view.hasData, view.pending);
  // 等级布防模式单选（protect / follow）：checked 来自账号设置，禁用与「下一轮生效」由 app.js 决定。
  for (const [input, modeValue] of [
    [record.modeProtectInput, "protect"],
    [record.modeFollowInput, "follow"],
  ]) {
    setBooleanPropertyIfChanged(input, "checked", view.mode === modeValue);
    setBooleanPropertyIfChanged(input, "disabled", view.modeDisabled === true);
    setAttributeIfChanged(input, "aria-busy", view.modeBusy ? "true" : "false");
  }
  toggleClassIfChanged(record.modeControl, "follow", view.mode === "follow");
  setTextIfChanged(record.modeNote, view.modeNote || "");
  setBooleanPropertyIfChanged(record.modeNote, "hidden", !view.modeNote);
  patchDraftValue(document, record.input, view.inputValue, options);
  // follow 模式阈值为 0（已忽略），输入框直接禁用，避免用户误以为还能调。
  setBooleanPropertyIfChanged(
    record.input,
    "disabled",
    view.inputDisabled || view.thresholdIgnored === true,
  );
  setAttributeIfChanged(record.input, "aria-busy", view.inputBusy ? "true" : "false");
  toggleClassIfChanged(record.panel, "blocked", view.panelBlocked);
  toggleClassIfChanged(record.panel, "pending", view.panelPending);
  setTextIfChanged(record.status, view.status);
  setTextIfChanged(record.threshold, view.threshold);
  setTextIfChanged(record.remaining, view.remaining);
  setBooleanPropertyIfChanged(record.rearm, "hidden", !view.rearmVisible);
  setBooleanPropertyIfChanged(record.rearmButton, "hidden", !view.rearmVisible);
  setBooleanPropertyIfChanged(record.rearmButton, "disabled", view.rearmDisabled);
  setAttributeIfChanged(record.rearmButton, "aria-busy", view.rearmPending ? "true" : "false");
  setTextIfChanged(
    record.rearmButton,
    view.settlementUncertain
      ? view.settlementRecoveryPending
        ? view.settlementRecoveryLegacy
          ? "等待历史锁解除生效"
          : "等待未决结算核对"
        : view.legacySettlementRecoveryAvailable
          ? "人工解除历史锁"
          : view.rearmDisabled
            ? "待核对未决请求"
          : "确认恢复未决收益"
      : view.rearmPending ? "等待权威确认" : "重新布防当前等级",
  );
  setTextIfChanged(record.rearmStatus, view.rearmStatus || "");
  setTextIfChanged(record.rule, view.rule || "");
  setBooleanPropertyIfChanged(record.rule, "hidden", !view.rule);
}

function createMainTaskCard(document, layoutClass) {
  const record = createCardShell(document, "main-task", "主线任务", layoutClass, { rule: true });
  const metrics = createMetrics(document, [
    metric("任务", "main-task-id"),
    prefixedMetric("类型", "type=", "main-task-type"),
    metric("进度", "main-task-progress"),
    wrappedMetric("剩余", "还差", "main-task-remaining", "次"),
  ]);
  const status = createTextLeaf(document, "small", "", "main-task-status");
  const detail = createElement(document, "p", ["queue-note"]);
  const detailTask = createElement(document, "span");
  const detailEmpty = createTextLeaf(document, "span", "暂无任务");
  detailTask.append(
    createTextLeaf(document, "span", "任务 "),
    createTextLeaf(document, "span", "", "main-task-detail-id"),
  );
  detail.append(
    createTextLeaf(document, "span", "任务详情："),
    detailTask,
    detailEmpty,
    createTextLeaf(document, "span", "；"),
    createTextLeaf(document, "span", "", "main-task-description"),
    createTextLeaf(document, "span", "；"),
    createTextLeaf(document, "span", "", "main-task-receive-state"),
  );
  record.root.append(metrics.root, status, detail, record.rule);
  return { ...record, metrics, status, detail, detailTask, detailEmpty };
}

function patchMainTaskCard(record, view) {
  patchQueueState(record.root, view.state);
  for (const [field, value] of [
    ["main-task-id", view.taskId],
    ["main-task-type", view.taskType],
    ["main-task-progress", view.progress],
    ["main-task-remaining", view.remaining],
    ["main-task-detail-id", view.detailTaskId],
    ["main-task-description", view.description],
    ["main-task-receive-state", view.receiveState],
  ]) setTextIfChanged(findField(record.root, field), value);
  setBooleanPropertyIfChanged(record.detailTask, "hidden", !view.hasTask);
  setBooleanPropertyIfChanged(record.detailEmpty, "hidden", view.hasTask);
  setTextIfChanged(record.status, view.status);
  setTextIfChanged(record.rule, view.rule || "");
  setBooleanPropertyIfChanged(record.rule, "hidden", !view.rule);
}

function createFlowerRackCard(document, layoutClass) {
  const record = createCardShell(document, "flower-rack", "花架金币", layoutClass, { pending: true, status: true, rule: "note" });
  const control = createElement(document, "label", ["queue-switch", "flower-rack-target-switch"]);
  setAttributeIfChanged(control, "for", "flowerRackTargetSelect");
  const select = createControl(document, "select", "flowerRackTargetSelect");
  const description = createTextLeaf(document, "b", "", "flower-rack-description");
  control.append(createTextLeaf(document, "span", "上架花艺"), select, description);
  // 「未设置时自动挑一个」开关：默认开启，和上面的下拉同一张卡片。
  const autoControl = createElement(document, "label", ["queue-switch", "flower-rack-auto-select-switch"]);
  setAttributeIfChanged(autoControl, "for", "flowerRackAutoSelectToggle");
  const autoToggle = createControl(document, "input", "flowerRackAutoSelectToggle", { type: "checkbox" });
  const autoDescription = createTextLeaf(
    document,
    "b",
    "",
    "flower-rack-auto-select-description",
  );
  autoControl.append(
    autoToggle,
    createTextLeaf(
      document,
      "span",
      "未选择时自动挑一个净收益最高的花艺上架（默认开启；显式选择的花艺优先级更高）",
    ),
    autoDescription,
  );
  const metrics = createMetrics(document, [
    metric("待处理", "flower-rack-metric-pending"),
    metric("当前选择", "flower-rack-selected-label"),
  ]);
  record.root.append(control, autoControl, record.pending, metrics.root, record.status, record.rule);
  return { ...record, select, description, autoControl, autoToggle, autoDescription, metrics };
}

function patchFlowerRackCard(record, view, document, options) {
  patchQueueState(record.root, view.state);
  if (!shouldPreserveDraft(document, record.select, options)) {
    patchFlowerRackOptions(record.select, view.options, document);
  }
  patchDraftValue(document, record.select, view.selectedArtId, options);
  setBooleanPropertyIfChanged(record.select, "disabled", view.disabled);
  setBooleanPropertyIfChanged(record.autoToggle, "disabled", view.disabled);
  setBooleanPropertyIfChanged(record.autoToggle, "checked", view.autoSelectEnabled === true);
  setTextIfChanged(
    record.autoDescription,
    view.targetArtSource === "auto"
      ? `自动选择中：${view.autoSelectReason || "按净收益自动挑选"}`
      : (view.autoSelectEnabled === true
        ? "未自动选择（已手动指定，或当前花材做不出一组）"
        : "已关闭自动选择（默认关闭，未实机验证）"),
  );
  setTextIfChanged(record.description, view.description);
  patchPending(record, view.hasData, view.pending);
  patchMetric(record.metrics, "flower-rack-metric-pending", view.pending);
  patchMetric(record.metrics, "flower-rack-selected-label", view.selectedLabel);
  setTextIfChanged(record.status, view.status || "-");
  setTextIfChanged(record.rule, view.rule || "");
  setBooleanPropertyIfChanged(record.rule, "hidden", !view.rule);
}

function patchFlowerRackOptions(select, options, document) {
  const desired = (Array.isArray(options) ? options : []).map((option) => ({
    value: option?.artId == null ? "" : String(option.artId),
    label: String(option?.label || ""),
  }));
  const current = Array.from(select.children || []);
  if (
    current.length === desired.length
    && current.every((node, index) => (
      node.getAttribute("value") === desired[index].value
      && node.textContent === desired[index].label
    ))
  ) return;

  const available = new Map(current.map((node) => [node.getAttribute("value") || "", node]));
  const nextNodes = desired.map((option) => {
    const node = available.get(option.value) || createElement(document, "option");
    setAttributeIfChanged(node, "value", option.value);
    setTextIfChanged(node, option.label);
    available.delete(option.value);
    return node;
  });
  for (const node of available.values()) select.removeChild(node);
  for (const node of nextNodes) select.append(node);
}

function createPearlCard(document, layoutClass) {
  const record = createCardShell(document, "pearl", "珍珠采集", layoutClass, { pending: true, status: true });
  const control = createElement(document, "label", ["queue-switch"]);
  setAttributeIfChanged(control, "for", "pearlHireItemReserveInput");
  const input = createControl(document, "input", "pearlHireItemReserveInput", {
    type: "number",
    min: "0",
    step: "1",
  });
  control.append(
    createTextLeaf(document, "span", "珍珠雇佣卡保留量"),
    input,
    createTextLeaf(document, "b", "默认保留 100 张，按账号独立保存"),
  );
  const rule = createElement(document, "p", ["queue-note"]);
  const serverRule = createTextLeaf(document, "span", "", "pearl-server-rule");
  const fallbackRule = createElement(document, "span");
  const fallbackReserve = createTextLeaf(document, "span", "", "pearl-rule-reserve");
  fallbackRule.append(
    createTextLeaf(document, "span", "始终保留 "),
    fallbackReserve,
    createTextLeaf(document, "span", " 张珍珠雇佣卡"),
  );
  rule.append(serverRule, fallbackRule);
  record.root.append(control, record.pending, record.status, rule);
  return { ...record, input, rule, serverRule, fallbackRule, fallbackReserve };
}

function patchPearlCard(record, view, document, options) {
  patchQueueState(record.root, view.state);
  patchDraftValue(document, record.input, view.reserve, options);
  setBooleanPropertyIfChanged(record.input, "disabled", view.disabled);
  patchPending(record, view.hasData, view.pending);
  setTextIfChanged(record.status, view.status || "-");
  setTextIfChanged(record.serverRule, view.rule || "");
  setBooleanPropertyIfChanged(record.serverRule, "hidden", !view.rule);
  setBooleanPropertyIfChanged(record.fallbackRule, "hidden", Boolean(view.rule));
  setTextIfChanged(record.fallbackReserve, view.reserve);
}

function createMaterialShopCard(document, layoutClass, costOptions) {
  const record = createCardShell(document, "material-shop", "材料商城", layoutClass, { pending: true, status: true });
  const enabledLabel = createElement(document, "label", ["queue-switch"]);
  setAttributeIfChanged(enabledLabel, "for", "materialShopMidnightRefreshToggle");
  const enabled = createControl(document, "input", "materialShopMidnightRefreshToggle", { type: "checkbox" });
  const enabledText = createTextLeaf(document, "b", "", "material-enabled-text");
  enabledLabel.append(enabled, createTextLeaf(document, "span", "午夜前主动刷新"), enabledText);
  const timeLabel = createElement(document, "label", ["queue-switch"]);
  setAttributeIfChanged(timeLabel, "for", "materialShopRefreshWindowStartInput");
  const time = createControl(document, "input", "materialShopRefreshWindowStartInput", { type: "time", step: "60" });
  timeLabel.append(createTextLeaf(document, "span", "开始时间"), time, createTextLeaf(document, "b", "至 24:00"));
  const costLabel = createElement(document, "label", ["queue-switch"]);
  setAttributeIfChanged(costLabel, "for", "materialShopRefreshMaxCostSelect");
  const cost = createControl(document, "select", "materialShopRefreshMaxCostSelect");
  for (const value of costOptions) {
    const option = createTextLeaf(document, "option", value === 0 ? "仅免费（0）" : `≤ ${value} 元宝`);
    setAttributeIfChanged(option, "value", value);
    cost.append(option);
  }
  costLabel.append(createTextLeaf(document, "span", "单次元宝价格上限"), cost, createTextLeaf(document, "b", "包含所选值"));
  const rule = createElement(document, "p", ["queue-note"]);
  const serverRule = createTextLeaf(document, "span", "", "material-server-rule");
  const fallbackRule = createElement(document, "span");
  fallbackRule.append(
    createTextLeaf(document, "span", "先用基础免费次数；付费单次价格 ≤ "),
    createTextLeaf(document, "span", "", "material-rule-max-cost"),
    createTextLeaf(document, "span", " 元宝（包含所选值），当前公式下最多累计 "),
    createTextLeaf(document, "span", "", "material-rule-max-spend"),
    createTextLeaf(document, "span", " 元宝"),
  );
  rule.append(serverRule, fallbackRule);
  record.root.append(enabledLabel, timeLabel, costLabel, record.pending, record.status, rule);
  return { ...record, enabled, enabledText, time, cost, rule, serverRule, fallbackRule };
}

function patchMaterialShopCard(record, view, document, options) {
  patchQueueState(record.root, view.state);
  setBooleanPropertyIfChanged(record.enabled, "checked", view.enabled);
  setBooleanPropertyIfChanged(record.enabled, "disabled", view.disabled);
  setTextIfChanged(record.enabledText, view.enabledText);
  patchDraftValue(document, record.time, view.windowStart, options);
  patchDraftValue(document, record.cost, view.maxCost, options);
  setBooleanPropertyIfChanged(record.time, "disabled", view.disabled);
  setBooleanPropertyIfChanged(record.cost, "disabled", view.disabled);
  patchPending(record, view.hasData, view.pending);
  setTextIfChanged(record.status, view.status || "-");
  setTextIfChanged(record.serverRule, view.rule || "");
  setBooleanPropertyIfChanged(record.serverRule, "hidden", !view.rule);
  setBooleanPropertyIfChanged(record.fallbackRule, "hidden", Boolean(view.rule));
  setTextIfChanged(findField(record.fallbackRule, "material-rule-max-cost"), view.maxCost);
  setTextIfChanged(findField(record.fallbackRule, "material-rule-max-spend"), view.maxSpend);
}

function createTeamOrderSettings(document, container) {
  const empty = createTextLeaf(
    document,
    "span",
    "选择账号后可查看和修改 49/99 组团触发放行与元宝续次数放行。",
    null,
    ["muted"],
  );
  const triggerLabel = createElement(document, "label", ["queue-switch", "team-order-protection-switch"]);
  setAttributeIfChanged(triggerLabel, "for", "teamOrderProtectionToggle");
  const trigger = createControl(document, "input", "teamOrderProtectionToggle", { type: "checkbox" });
  const triggerText = createElement(document, "span");
  const triggerProtected = createTextLeaf(document, "small", "未放行：在第 49/99 单停止，避免自动触发组团。");
  const triggerReleased = createTextLeaf(document, "small", "已放行：仅在双倍金币剩余超过3分钟时，才允许跨过 49/99 触发免费组团；是否付费续开由元宝续次数放行独立控制。");
  const triggerForced = createElement(document, "small");
  const doubleGold = createTextLeaf(document, "span", "", "team-trigger-double-gold");
  triggerForced.append(
    createTextLeaf(document, "span", "已放行（当前仍强制保护）：双倍金币剩余 "),
    doubleGold,
    createTextLeaf(document, "span", "，必须超过3分钟才允许跨过 49/99。"),
  );
  triggerText.append(
    createTextLeaf(document, "strong", "49/99 组团触发放行"),
    triggerProtected,
    triggerReleased,
    triggerForced,
  );
  triggerLabel.append(trigger, triggerText);
  const paidLabel = createElement(document, "label", ["queue-switch", "team-order-protection-switch", "team-order-paid-renew-switch"]);
  setAttributeIfChanged(paidLabel, "for", "teamOrderPaidRenewProtectionToggle");
  const paid = createControl(document, "input", "teamOrderPaidRenewProtectionToggle", { type: "checkbox" });
  const paidText = createElement(document, "span");
  const paidProtected = createTextLeaf(document, "small", "未放行：不会自动消费元宝续次数。");
  const paidReleased = createTextLeaf(document, "small", "已放行；当前每个自然触发的组团最多消费 60 元宝续开 1 次，并自动继续组团。");
  paidText.append(createTextLeaf(document, "strong", "元宝续次数放行"), paidProtected, paidReleased);
  paidLabel.append(paid, paidText);
  const guardLabel = createElement(document, "label", ["queue-switch", "team-order-guard-control"]);
  setAttributeIfChanged(guardLabel, "for", "teamOrderGuardMultiplierInput");
  const guardInputWrap = createElement(document, "span", ["team-order-guard-input-wrap"]);
  const guardInput = createControl(document, "input", "teamOrderGuardMultiplierInput", {
    type: "number",
    min: "0",
    max: "10",
    step: "0.01",
    inputmode: "decimal",
  });
  guardInputWrap.append(guardInput, createTextLeaf(document, "span", "倍"));
  const guardText = createElement(document, "span");
  const guardFormula = createTextLeaf(document, "small", "", "team-order-guard-formula");
  guardText.append(
    createTextLeaf(document, "strong", "组团经验守卫倍数"),
    createTextLeaf(document, "small", "按 账号历史最高单次组团经验 × 倍数 预留经验空间；0 表示不设守卫空间。"),
    guardFormula,
  );
  guardLabel.append(guardInputWrap, guardText);
  container.append(empty, triggerLabel, paidLabel, guardLabel);
  return {
    empty,
    triggerLabel,
    trigger,
    triggerProtected,
    triggerReleased,
    triggerForced,
    doubleGold,
    paidLabel,
    paid,
    paidProtected,
    paidReleased,
    guardLabel,
    guardInput,
    guardFormula,
  };
}

function patchTeamOrderSettings(record, view, document, options) {
  setBooleanPropertyIfChanged(record.empty, "hidden", view.hasProfile);
  setBooleanPropertyIfChanged(record.triggerLabel, "hidden", !view.hasProfile);
  setBooleanPropertyIfChanged(record.paidLabel, "hidden", !view.hasProfile);
  setBooleanPropertyIfChanged(record.trigger, "disabled", !view.hasProfile);
  setBooleanPropertyIfChanged(record.paid, "disabled", !view.hasProfile);
  setBooleanPropertyIfChanged(record.trigger, "checked", view.triggerReleaseEnabled);
  setBooleanPropertyIfChanged(record.paid, "checked", view.paidRenewReleaseEnabled);
  setBooleanPropertyIfChanged(record.triggerProtected, "hidden", view.triggerMode !== "protected");
  setBooleanPropertyIfChanged(record.triggerReleased, "hidden", view.triggerMode !== "released");
  setBooleanPropertyIfChanged(record.triggerForced, "hidden", view.triggerMode !== "forced");
  setTextIfChanged(record.doubleGold, view.doubleGoldRemaining);
  setBooleanPropertyIfChanged(record.paidProtected, "hidden", view.paidRenewReleaseEnabled);
  setBooleanPropertyIfChanged(record.paidReleased, "hidden", !view.paidRenewReleaseEnabled);
  toggleClassIfChanged(record.paidLabel, "protected", !view.paidRenewReleaseEnabled);
  toggleClassIfChanged(record.paidLabel, "unprotected", view.paidRenewReleaseEnabled);
  setBooleanPropertyIfChanged(record.guardLabel, "hidden", !view.hasProfile);
  setBooleanPropertyIfChanged(record.guardInput, "disabled", !view.hasProfile);
  patchDraftValue(document, record.guardInput, view.guardMultiplier, options);
  setAttributeIfChanged(record.guardInput, "aria-busy", view.guardMultiplierBusy ? "true" : "false");
  setTextIfChanged(record.guardFormula, view.guardFormulaText);
}

function patchTabs(tabs, activeTab) {
  for (const [key, button] of tabs) {
    const active = key === activeTab;
    toggleClassIfChanged(button, "active", active);
    setAttributeIfChanged(button, "aria-selected", active ? "true" : "false");
  }
}

function patchStopBanner(shell, stopInfo) {
  const visible = Boolean(stopInfo);
  setBooleanPropertyIfChanged(shell.stopBanner, "hidden", !visible);
  toggleClassIfChanged(shell.stopBanner, "visible", visible);
  setAttributeIfChanged(shell.stopBanner, "data-stop-kind", stopInfo?.kind || null);
  setTextIfChanged(shell.stopTitle, stopInfo?.title || "");
  setTextIfChanged(shell.stopMessage, stopInfo?.message || "");
}

function patchVisibility(records, active) {
  for (const record of Object.values(records)) {
    setBooleanPropertyIfChanged(record.root, "hidden", !active);
  }
}

function patchQueueState(root, state) {
  const activeState = QUEUE_STATES.includes(state) ? state : "idle";
  for (const name of QUEUE_STATES) toggleClassIfChanged(root, name, name === activeState);
}

function patchDraftValue(document, control, value, options) {
  if (shouldPreserveDraft(document, control, options)) return false;
  return setValueIfChanged(control, value);
}

function shouldPreserveDraft(document, control, options) {
  const dirty = options.dirtyControlIds?.has(control.id) === true;
  const force = options.forceControlIds?.has(control.id) === true;
  return dirty && document.activeElement === control && !force;
}

function createMetrics(document, definitions) {
  if (!definitions.length) return { root: null, nodes: new Map() };
  const root = createElement(document, "div", ["queue-stats"]);
  const nodes = new Map();
  for (const definition of definitions) {
    const metricRoot = createElement(document, "span", ["queue-stat"]);
    metricRoot.append(createTextLeaf(document, "span", definition.label));
    const valueWrap = createElement(document, "strong");
    for (const part of definition.parts) {
      if (part.field) {
        const node = createTextLeaf(document, "span", "", part.field);
        nodes.set(part.field, node);
        valueWrap.append(node);
      } else {
        valueWrap.append(createTextLeaf(document, "span", part.text));
      }
    }
    metricRoot.append(valueWrap);
    root.append(metricRoot);
  }
  return { root, nodes, get: (field) => nodes.get(field) };
}

function patchMetric(metrics, field, value) {
  setTextIfChanged(metrics.get(field), value);
}

function metric(label, field) {
  return { label, parts: [{ field }] };
}

function pairMetric(label, currentField, totalField) {
  return { label, parts: [{ field: currentField }, { text: "/" }, { field: totalField }] };
}

function videoMetric(label, valueField, videoField) {
  return { label, parts: [{ field: valueField }, { text: " " }, { field: videoField }] };
}

function prefixedMetric(label, prefix, field) {
  return { label, parts: [{ text: prefix }, { field }] };
}

function wrappedMetric(label, prefix, field, suffix) {
  return { label, parts: [{ text: prefix }, { field }, { text: suffix }] };
}

function createLabeledValue(document, label, field) {
  const root = createElement(document, "span", ["experience-guard-field"]);
  const value = createTextLeaf(document, "strong", "", field);
  root.append(createTextLeaf(document, "span", label), value);
  return { root, value };
}

function createControl(document, tagName, id, attributes = {}) {
  const control = createElement(document, tagName);
  control.id = id;
  for (const [name, value] of Object.entries(attributes)) setAttributeIfChanged(control, name, value);
  return control;
}

function createElement(document, tagName, classNames = []) {
  const node = document.createElement(tagName);
  if (classNames.length) node.classList.add(...classNames);
  return node;
}

function createTextLeaf(document, tagName, text, field = null, classNames = []) {
  const node = createElement(document, tagName, classNames);
  if (field) setAttributeIfChanged(node, "data-queue-field", field);
  setTextIfChanged(node, text);
  return node;
}

function findField(root, field) {
  if (root.getAttribute?.("data-queue-field") === field) return root;
  for (const child of root.children || []) {
    const match = findField(child, field);
    if (match) return match;
  }
  return null;
}
