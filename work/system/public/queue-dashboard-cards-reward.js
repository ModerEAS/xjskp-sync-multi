// 队列看板的「看视频奖励 / 到达型等级奖励补领 / 邮件附件自动领取」三张开关卡片。
import {
  setAttributeIfChanged,
  setBooleanPropertyIfChanged,
  setTextIfChanged,
} from "./dom-patch.js";
import { createCardShell, patchQueueState } from "./queue-dashboard-card-base.js";
import { createControl, createElement, createTextLeaf } from "./queue-dashboard-dom.js";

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

// 「为紫打call 每日免费道具」1 个开关。
// 依据 docs/specs/2026-12-09-gameplay-handbook/activities.md §4.3：每天白拿荧光棒 ×3（道具 1034），
// 当天不领作废；只发 gs.actYzCall.dailyRecv（纯领取，面板进界面就自动调）。
// 接口尚未实机验证 ⇒ 默认关闭（只有显式 true 才开）；同一天最多发一次请求（本地账本）。
const YZ_CALL_SWITCHES = [
  {
    id: "yzCallDailyRewardsToggle",
    settingKey: "claimYzCallDailyRewards",
    title: "为紫打call 每日免费道具",
    description: "默认关闭（尚未实机验证）；开启后每天领一次免费荧光棒 ×3，当天不领作废；每天最多发一次请求",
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

function createYzCallCard(document, layoutClass) {
  const record = createCardShell(
    document,
    "yz-call",
    "为紫打call 每日免费道具",
    layoutClass,
    { status: true, rule: true },
  );
  const switches = YZ_CALL_SWITCHES.map((definition) => {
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

function patchYzCallCard(record, view = {}) {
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

export { createVideoRewardCard, patchVideoRewardCard, createLevelRewardCard, patchLevelRewardCard, createMailClaimCard, patchMailClaimCard };
export { createYzCallCard, patchYzCallCard };
