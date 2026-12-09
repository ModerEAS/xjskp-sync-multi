// 队列看板卡片共用的 DOM 元素与指标补丁工具（无业务状态，纯构建）。
import { setAttributeIfChanged, setTextIfChanged } from "./dom-patch.js";

function createMetrics(document, definitions) {
  if (!definitions.length) return { root: null, nodes: new Map() };
  const root = createElement(document, "div", ["queue-stats"]);
  const nodes = new Map();
  // 每个指标格的「格子本体」（.queue-stat）：整格显示/隐藏时要用它，而不是内部的值叶子。
  const roots = new Map();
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
    for (const part of definition.parts) {
      if (part.field) roots.set(part.field, metricRoot);
    }
  }
  return {
    root,
    nodes,
    roots,
    get: (field) => nodes.get(field),
    getRoot: (field) => roots.get(field),
  };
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

export { createMetrics, patchMetric, metric, pairMetric, videoMetric, prefixedMetric, wrappedMetric, createLabeledValue, createControl, createElement, createTextLeaf, findField };
