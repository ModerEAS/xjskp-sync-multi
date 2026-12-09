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

function createGenericCard(document, key, title, layoutClass, metricDefinitions = []) {
  const record = createCardShell(document, key, title, layoutClass, { pending: true, status: true, rule: true });
  record.metrics = createMetrics(document, metricDefinitions);
  if (record.metrics.root) record.root.append(record.metrics.root);
  record.root.append(record.status, record.rule);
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
