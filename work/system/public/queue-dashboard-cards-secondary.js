// 队列看板「次要」页卡片：花架金币、珍珠采集、材料商城，以及第二页团队订单保护设置。
import {
  setAttributeIfChanged,
  setBooleanPropertyIfChanged,
  setTextIfChanged,
  toggleClassIfChanged,
} from "./dom-patch.js";
import {
  createCardShell,
  createGenericCard,
  patchDraftValue,
  patchGenericCard,
  patchPending,
  patchQueueState,
  shouldPreserveDraft,
} from "./queue-dashboard-card-base.js";
import {
  createControl,
  createElement,
  createMetrics,
  createTextLeaf,
  findField,
  metric,
  patchMetric,
} from "./queue-dashboard-dom.js";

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

function patchSecondary(records, view, document, options) {
  patchGenericCard(records.palace, view.palace);
  patchGenericCard(records.guild, view.guild);
  patchFlowerRackCard(records.flowerRack, view.flowerRack, document, options);
  patchPearlCard(records.pearl, view.pearl, document, options);
  patchMaterialShopCard(records.materialShop, view.materialShop, document, options);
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
    // 「本批待收金币 / 已挂多久」：纯展示，数据来自后端已落盘的花架行；0 时整格隐藏。
    metric("本批待收", "flower-rack-pending-gold"),
    metric("挂售时长", "flower-rack-elapsed"),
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
  // 本批待收金币 / 这批已挂多久：拿不到就整格隐藏（不显示「-」占位）。
  patchMetric(
    record.metrics,
    "flower-rack-pending-gold",
    view.pendingGoldVisible ? view.pendingGoldText : "",
  );
  patchMetric(
    record.metrics,
    "flower-rack-elapsed",
    view.elapsedVisible ? view.elapsedText : "",
  );
  setBooleanPropertyIfChanged(
    record.metrics.getRoot("flower-rack-pending-gold"),
    "hidden",
    !view.pendingGoldVisible,
  );
  setBooleanPropertyIfChanged(
    record.metrics.getRoot("flower-rack-elapsed"),
    "hidden",
    !view.elapsedVisible,
  );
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

export { createSecondaryCards, patchSecondary, createTeamOrderSettings, patchTeamOrderSettings };
