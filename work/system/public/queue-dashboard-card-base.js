// 队列看板卡片外壳、通用状态机、标签/停用横幅与输入草稿补丁（各卡片模块共用）。
import {
  setAttributeIfChanged,
  setBooleanPropertyIfChanged,
  setTextIfChanged,
  setValueIfChanged,
  toggleClassIfChanged,
} from "./dom-patch.js";
import { createElement, createMetrics, createTextLeaf } from "./queue-dashboard-dom.js";

const QUEUE_STATES = ["pending", "idle", "blocked"];

function patchGenericCard(record, view) {
  patchQueueState(record.root, view.state);
  patchPending(record, view.hasData, view.pending);
  setTextIfChanged(record.status, view.status || "-");
  setTextIfChanged(record.rule, view.rule || "");
  setBooleanPropertyIfChanged(record.rule, "hidden", !view.rule);
}

// 卡片外壳：头（标题 + 待处理数）/ 身（指标、开关等内容，卡片自己往 record.body 里放）/ 尾（状态 + 规则）。
// key、标题、尺寸都来自注册表登记（见 queue-card-registry.js），外壳自己不关心布局。
function createCardShell(document, card, parts = {}) {
  const root = createElement(document, "div", ["queue-card"]);
  setAttributeIfChanged(root, "data-queue-card", card.key);
  setAttributeIfChanged(root, "data-card-size", card.size);
  const header = createElement(document, "header", ["queue-card-head"]);
  setAttributeIfChanged(header, "data-card-part", "head");
  const heading = createTextLeaf(document, "strong", card.title);
  header.append(heading);
  const record = { root, header, heading };
  if (parts.pending) {
    const pending = createElement(document, "span", ["queue-card-pending"]);
    const pendingData = createElement(document, "span");
    const pendingValue = createTextLeaf(document, "span", "", `${card.key}-pending`);
    pendingData.append(pendingValue, createTextLeaf(document, "span", " 项待处理"));
    const noData = createTextLeaf(document, "span", "暂无数据");
    pending.append(pendingData, noData);
    header.append(pending);
    Object.assign(record, { pending, pendingData, pendingValue, noData });
  }
  const body = createElement(document, "div", ["queue-card-body"]);
  setAttributeIfChanged(body, "data-card-part", "body");
  root.append(header, body);
  record.body = body;
  const footer = createElement(document, "footer", ["queue-card-foot"]);
  setAttributeIfChanged(footer, "data-card-part", "foot");
  if (parts.status) {
    record.status = createTextLeaf(document, "small", "", `${card.key}-status`);
    footer.append(record.status);
  }
  if (parts.rule) {
    const noteStyle = parts.rule === "note";
    record.rule = createTextLeaf(
      document,
      noteStyle ? "p" : "em",
      "",
      `${card.key}-rule`,
      noteStyle ? ["queue-note"] : [],
    );
    footer.append(record.rule);
  }
  if (footer.children.length) {
    root.append(footer);
    record.footer = footer;
  }
  return record;
}

function patchPending(record, hasData, pending) {
  setBooleanPropertyIfChanged(record.pendingData, "hidden", !hasData);
  setBooleanPropertyIfChanged(record.noData, "hidden", hasData);
  setTextIfChanged(record.pendingValue, pending);
}

function createGenericCard(document, card, metricDefinitions = []) {
  const record = createCardShell(document, card, { pending: true, status: true, rule: true });
  record.metrics = createMetrics(document, metricDefinitions);
  if (record.metrics.root) record.body.append(record.metrics.root);
  return record;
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

export { createCardShell, patchPending, createGenericCard, patchGenericCard, patchTabs, patchStopBanner, patchVisibility, patchQueueState, patchDraftValue, shouldPreserveDraft };
