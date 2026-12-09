// dryrun 调用点「实参个数」源码断言（DI-4 起）：类型门禁只管名字，不管参数个数。
//
// 为什么需要这个文件：
//   DI 化把函数搬出主文件、并给它多收一个 state 参数。漏补实参 JS 不会报错
//   （多余的参数被忽略、缺的参数变 undefined），而不少调用点包在 try/catch 里，
//   错误会被吞成「记一条日志、返回 null」—— 表现是「每周期静默空转」，比直接崩更难发现。
//   类型门禁（npm run typecheck）只守「找不到名字」，抓不到这种错，所以单独用源码断言兜住。
//
// 断言源码 = dryrun 主文件及其 import 闭包（搬家不会打碎本文件）。

import assert from "node:assert/strict";
import test from "node:test";

import { readDryrunSourceBundle } from "./fixtures/dryrun-source-bundle.mjs";

const SOURCE = readDryrunSourceBundle();

/** 从 openIndex（指向左括号）起找配对右括号。 */
function matchParen(text, openIndex) {
  let depth = 0;
  let quote = null;
  for (let i = openIndex; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === "\\") { i += 1; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") { quote = ch; continue; }
    if (ch === "(" || ch === "[" || ch === "{") depth += 1;
    if (ch === ")" || ch === "]" || ch === "}") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  throw new Error("括号没配对");
}

/** 按顶层逗号切分；空串 = 0 段。 */
function splitTopLevel(text) {
  const parts = [];
  let depth = 0;
  let quote = null;
  let buf = "";
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      buf += ch;
      if (ch === "\\") { buf += text[i + 1] ?? ""; i += 1; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") { quote = ch; buf += ch; continue; }
    if (ch === "(" || ch === "[" || ch === "{") depth += 1;
    if (ch === ")" || ch === "]" || ch === "}") depth -= 1;
    if (ch === "," && depth === 0) { parts.push(buf.trim()); buf = ""; continue; }
    buf += ch;
  }
  parts.push(buf.trim());
  return parts.filter((part) => part.length > 0);
}

/** 收集全部调用点（排除声明本身与属性访问）。 */
function callSites(source, name) {
  const sites = [];
  const needle = name + "(";
  let from = 0;
  for (;;) {
    const at = source.indexOf(needle, from);
    if (at < 0) break;
    from = at + needle.length;
    const before = source.slice(Math.max(0, at - 24), at);
    if (/(?:function|async|const|let|var)\s+$/.test(before)) continue;
    if (/[\w$]\.$/.test(before.replace(/\s+$/, ""))) continue;
    const open = at + needle.length - 1;
    const close = matchParen(source, open);
    sites.push({ args: splitTopLevel(source.slice(open + 1, close)) });
  }
  return sites;
}

/** 取函数声明的形参列表（找不到返回 null）。 */
function declaredParams(source, name) {
  const re = new RegExp("(?:^|\\n)\\s*(?:export\\s+)?(?:async\\s+)?function\\s+" + name + "\\s*\\(");
  const match = re.exec(source);
  if (!match) return null;
  const open = match.index + match[0].length - 1;
  const close = matchParen(source, open);
  return splitTopLevel(source.slice(open + 1, close));
}

test("logOrderStatusParsed: every call site passes exactly three arguments (syncValue, context, state)", () => {
  const sites = callSites(SOURCE, "logOrderStatusParsed");
  assert.equal(sites.length, 12, `调用点应当是 12 个，实际 ${sites.length} 个；正则或调用点结构变了，先核对`);
  const wrong = sites
    .map((site, index) => ({ index, count: site.args.length }))
    .filter((item) => item.count !== 3);
  assert.deepEqual(wrong, [], `有 ${wrong.length} 个调用点实参个数不是 3（多为漏补 state）：${JSON.stringify(wrong)}`);
});

test("any function that takes a trailing state parameter must receive it at every call site", () => {
  // 自维护口径：不看写死的名字，而是扫全量源码里「最后一个形参正好是 state 且没有默认值」的函数，
  // 要求它的每个调用点实参个数 == 形参个数。这样 DI-4b、DI-4c 搬函数时自动纳入检查。
  const stateful = [];
  const declRe = /(?:^|\n)\s*(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/g;
  for (const match of SOURCE.matchAll(declRe)) {
    const name = match[1];
    const params = declaredParams(SOURCE, name);
    if (!params || params.length === 0) continue;
    const last = params[params.length - 1].replace(/\s+/g, " ");
    if (last !== "state") continue;
    stateful.push({ name, arity: params.length });
  }
  assert.ok(stateful.length >= 1, "一个带尾参 state 的函数都没找到，口径失效");
  const wrong = [];
  for (const { name, arity } of stateful) {
    for (const site of callSites(SOURCE, name)) {
      if (site.args.length !== arity) wrong.push({ name, expected: arity, actual: site.args.length });
    }
  }
  assert.deepEqual(wrong, [], `这些调用点漏传或多传了参数（含 state）：${JSON.stringify(wrong)}`);
});

test("runHistory: only one binding exists, and it points at automationState.runHistory", () => {
  const creators = callSites(SOURCE, "createRunHistory");
  assert.equal(creators.length, 1, `闭包里 createRunHistory 必须恰好调用 1 次（在 automation-state 工厂里），实际 ${creators.length} 次`);
  assert.deepEqual(creators[0].args, [], "createRunHistory 不接受任何参数");
  const bindings = [...SOURCE.matchAll(/^(?:const|let|var)\s+runHistory\s*=\s*([^;]+);/gm)].map((m) => m[1].trim());
  assert.equal(bindings.length, 1, `runHistory 的绑定必须恰好 1 处，实际 ${bindings.length} 处：${JSON.stringify(bindings)}`);
  assert.equal(bindings[0], "automationState.runHistory", "runHistory 必须绑定到 automationState.runHistory，不能另造一份");
});

test("runHistory: the transition alias carries the marker that DI-6 must delete", () => {
  const markerHits = SOURCE.split("DI-4 过渡").length - 1;
  assert.equal(markerHits, 1, `过渡标记必须恰好 1 处，实际 ${markerHits} 处`);
  const aliasIndex = SOURCE.indexOf("const runHistory = automationState.runHistory;");
  assert.ok(aliasIndex > 0, "找不到过渡别名那一行");
  const nearby = SOURCE.slice(Math.max(0, aliasIndex - 200), aliasIndex + 60);
  assert.ok(nearby.includes("DI-4 过渡"), "过渡标记必须紧挨着别名那一行");
});

test("customerOrderProcessor: 间接调用点也必须带 state（自维护口径盖不住函数引用）", () => {
  // waitWithOnlineHeartTick 里是 `options.customerOrderProcessor || autoSubmitCustomerOrders` 取引用再调用，
  // 扫描器看到的是 customerOrderProcessor(，不是 autoSubmitCustomerOrders(，所以自维护口径盖不住这一处。
  const sites = callSites(SOURCE, "customerOrderProcessor");
  assert.equal(sites.length, 1, `顾客订单处理器的调用点应当恰好 1 个，实际 ${sites.length} 个`);
  assert.equal(sites[0].args.length, 7, `间接调用点必须传 7 个实参（最后一个是 state），实际 ${sites[0].args.length} 个`);
});
