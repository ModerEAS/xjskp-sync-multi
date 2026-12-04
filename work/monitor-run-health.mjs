#!/usr/bin/env node
// 运行健康监测：从最新一轮日志里取证，逐项判定各子系统是否正常。
// 用法：
//   node work/monitor-run-health.mjs                     # 最新日志
//   node work/monitor-run-health.mjs --log <path>        # 指定日志
//   node work/monitor-run-health.mjs --profile 2088...   # 指定账号
//   node work/monitor-run-health.mjs --json              # 机器可读
// 退出码：0 全部通过或仅有提示；1 存在 FAIL。

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");

function arg(name, fallback = null) {
  const i = process.argv.indexOf(`--${name}`);
  if (i >= 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith("--")) return process.argv[i + 1];
  return fallback;
}
const wantJson = process.argv.includes("--json");

function newestLog(profile) {
  const dir = path.join(ROOT, "runtime", "logs", profile);
  if (!fs.existsSync(dir)) return null;
  const files = fs.readdirSync(dir)
    .filter((f) => f.endsWith(".log"))
    .map((f) => ({ f, p: path.join(dir, f), t: fs.statSync(path.join(dir, f)).mtimeMs }))
    .sort((a, b) => b.t - a.t);
  return files[0]?.p ?? null;
}

function newestProfile() {
  const dir = path.join(ROOT, "runtime", "accounts");
  if (!fs.existsSync(dir)) return null;
  const files = fs.readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => ({ f: path.basename(f, ".json"), t: fs.statSync(path.join(dir, f)).mtimeMs }))
    .sort((a, b) => b.t - a.t);
  return files[0]?.f ?? null;
}

const profile = arg("profile") || newestProfile();
const logPath = arg("log") || (profile ? newestLog(profile) : null);
if (!logPath || !fs.existsSync(logPath)) {
  console.error(`找不到日志：${logPath ?? "(无)"}`);
  process.exit(2);
}

const text = fs.readFileSync(logPath, "utf8");

// 日志是多行 pretty-print JSON，逐行 parse 会漏；统一用「行首 { 切块」再按需取字段。
const blocks = text.split(/\n(?=\{)/);
const fieldOf = (seg, key) => {
  const m = seg.match(new RegExp(`"${key}":("(?:[^"\\\\]|\\\\.)*"|true|false|null|-?[0-9.]+(?:[eE][-+]?[0-9]+)?)`));
  if (!m) return undefined;
  const raw = m[1];
  if (raw === "true") return true;
  if (raw === "false") return false;
  if (raw === "null") return null;
  if (raw.startsWith('"')) return raw.slice(1, -1);
  return Number(raw);
};
const blocksOf = (step) => blocks.filter((b) => b.includes(`"step":"${step}"`));
const countOf = (step) => (text.match(new RegExp(`"step":"${step}"`, "g")) || []).length;
const valuesOf = (re) => [...text.matchAll(re)].map((m) => m[1]);

// ---- 采集 ----
const cycles = blocksOf("cycleSummary").map((b) => ({
  cycle: fieldOf(b, "cycle"),
  errCount: fieldOf(b, "cycleErrorCount") ?? 0,
  planted: fieldOf(b, "plantedCount") ?? 0,
  watered: fieldOf(b, "wateredCount") ?? 0,
  harvested: fieldOf(b, "harvestedCount") ?? 0,
  special: fieldOf(b, "specialOrderSubmittedCount") ?? 0,
  ordinary: fieldOf(b, "ordinaryResidentOrderSubmittedCount") ?? 0,
  customer: fieldOf(b, "customerOrderActionCount") ?? 0,
  pearl: fieldOf(b, "pearlReceivedCount") ?? 0,
  fml: fieldOf(b, "fmlLandHarvestedCount") ?? 0,
  rack: fieldOf(b, "flowerRackActionCount") ?? 0,
  waterwheel: fieldOf(b, "waterwheelActionCount") ?? 0,
  drop: Number((b.match(/"waterDropCount":(-?[0-9.]+)/) || [])[1] ?? NaN),
}));

// 提交明细。日志不带 isVideoAction，视频单只能按 iface === "gs.usr.share" 识别。
const submits = blocksOf("specialOrderSubmitted").concat(blocksOf("ordinaryOrderSubmitted"))
  .map((b) => ({ cycle: fieldOf(b, "cycle"), kind: fieldOf(b, "kind"), iface: fieldOf(b, "iface"), err: fieldOf(b, "err") }));
const videoSubmits = submits.filter((s) => s.iface === "gs.usr.share");

// 经验保护跳过：按 接口|原因 归类
const guardSkips = {};
for (const b of blocksOf("experienceGuardActionSkip")) {
  const key = `${fieldOf(b, "iface") ?? "?"} | ${fieldOf(b, "reason") ?? "?"}`;
  guardSkips[key] = (guardSkips[key] || 0) + 1;
}

// 所有 error / err 非 null 值
const errValues = valuesOf(/"err":("(?:[^"\\]|\\.)*"|null)/g)
  .concat(valuesOf(/"error":("(?:[^"\\]|\\.)*"|null)/g))
  .filter((v) => v !== "null");
const errSample = [...new Set(errValues)].slice(0, 5);

// ---- 判定 ----
const checks = [];
const add = (id, label, status, detail) => checks.push({ id, label, status, detail });

add("boot.auth", "启动鉴权 pcAuth",
  /\{"step":"pcAuth"[^}]*"success":true/.test(text.replace(/\n/g, "")) ? "PASS" : "FAIL",
  countOf("pcAuth") ? "已执行" : "未找到 pcAuth");

const packOk = blocksOf("packInit").some((b) => fieldOf(b, "status") === "success");
add("boot.pack", "游戏包加载", packOk ? "PASS" : "FAIL",
  fieldOf(blocksOf("packInit")[0] ?? "", "appVersion") ?? "未找到");

const loginChain = ["yxtLogin", "gameLogin", "gsLogin", "wsConnect"].filter((s) => countOf(s) > 0);
add("boot.login", "登录链路", loginChain.length === 4 ? "PASS" : loginChain.length ? "WARN" : "FAIL",
  loginChain.join(" → ") || "无");

add("loop.cycles", "循环轮次", cycles.length ? "PASS" : "FAIL", `${cycles.length} 轮`);

const badCycles = cycles.filter((c) => Number(c.errCount) > 0);
add("loop.errors", "每轮错误计数", badCycles.length ? "FAIL" : "PASS",
  badCycles.length ? badCycles.map((c) => `cycle${c.cycle}=${c.errCount}`).join(", ") : "全部为 0");

add("loop.sleep", "循环休眠（非崩溃退出）", countOf("loopSleep") > 0 ? "PASS" : "WARN", `${countOf("loopSleep")} 次`);

add("orders.parse", "订单状态解析", countOf("orderStatusParsed") > 0 ? "PASS" : "FAIL", `${countOf("orderStatusParsed")} 次`);

// 视频单：按 iface=gs.usr.share 识别；有则必须 err=null，没有则视为服务端本次未下发
if (videoSubmits.length === 0) {
  add("orders.video", "视频单提交", "INFO", "本轮未下发视频单（正常）");
} else {
  const failed = videoSubmits.filter((v) => v.err !== null && v.err !== undefined);
  add("orders.video", "视频单提交", failed.length ? "FAIL" : "PASS",
    videoSubmits.map((v) => `${v.kind}:${v.err === null ? "ok" : v.err}`).join(", "));
}

// 视频链路不得被经验保护拦截
const guardVideoHits = Object.keys(guardSkips).filter((k) => k.includes("gs.usr.share"));
add("guard.video", "视频链路未被经验保护拦截", guardVideoHits.length ? "FAIL" : "PASS",
  guardVideoHits.length ? guardVideoHits.join("; ") : "无 gs.usr.share 跳过");

add("guard.other", "其他接口经验保护跳过", Object.keys(guardSkips).length ? "INFO" : "PASS",
  Object.entries(guardSkips).map(([k, v]) => `${v}× ${k}`).join(" | ") || "无");

add("errors.none", "无未处理错误值", errValues.length ? "FAIL" : "PASS",
  errValues.length ? `${errValues.length} 处：${errSample.join(", ")}` : "全部 null");

// 作物链路
const harvestErr = blocksOf("harvestMature").filter((b) => fieldOf(b, "error") || fieldOf(b, "err"));
add("crop.harvest", "收获链路", harvestErr.length ? "FAIL" : "PASS",
  countOf("harvestMature")
    ? `调用 ${countOf("harvestMature")} 次，最近一轮都成功，本日志累计收获 ${cycles.reduce((s, c) => s + Number(c.harvested || 0), 0)}`
    : "本轮无成熟作物");

const plantEvidence = countOf("plantFillSelection") + countOf("plantEmptySkip");
add("crop.plant", "种植链路", plantEvidence ? "PASS" : "WARN",
  `选择 ${countOf("plantFillSelection")} 次，无空地跳过 ${countOf("plantEmptySkip")} 次`);

// 顾客单
const custDone = countOf("customerOrderActionStepDone") + countOf("customerOrderGenerationToAction");
add("order.customer", "顾客单链路", custDone ? "PASS" : "INFO",
  `动作完成 ${countOf("customerOrderActionStepDone")} 次，生成 ${countOf("customerOrderGenerationToAction")} 次`);

// 珍珠 / 水车 / 花架
add("sys.pearl", "珍珠一键收获", countOf("pearlRecvOneKey") ? "PASS" : "INFO",
  `调用 ${countOf("pearlRecvOneKey")} 次，累计收获 ${cycles.reduce((s, c) => s + Number(c.pearl || 0), 0)} 颗，雇佣跳过 ${countOf("pearlHireSkip")} 次`);
add("sys.waterwheel", "水车", countOf("waterwheelStatusRefresh") ? "PASS" : "INFO", `刷新 ${countOf("waterwheelStatusRefresh")} 次`);
add("sys.rack", "花架", countOf("flowerRackActionStepDone") || countOf("flowerRackActionStepSkipped") ? "PASS" : "INFO",
  `完成 ${countOf("flowerRackActionStepDone")}，跳过 ${countOf("flowerRackActionStepSkipped")}`);

const fails = checks.filter((c) => c.status === "FAIL");
const warns = checks.filter((c) => c.status === "WARN");

if (wantJson) {
  console.log(JSON.stringify({ log: logPath, profile, cycles, checks, guardSkips, videoSubmits, ok: fails.length === 0 }, null, 2));
} else {
  const icon = { PASS: "PASS", FAIL: "FAIL", WARN: "WARN", INFO: "...." };
  console.log(`日志: ${path.relative(ROOT, logPath)}`);
  console.log(`账号: ${profile ?? "-"}   轮次: ${cycles.length}\n`);
  for (const c of checks) console.log(`[${icon[c.status]}] ${c.label} — ${c.detail}`);
  if (cycles.length) {
    console.log("\n轮次明细:");
    for (const c of cycles) {
      console.log(`  cycle ${c.cycle}: plant=${c.planted} water=${c.watered} harvest=${c.harvested} special=${c.special} ordinary=${c.ordinary} customer=${c.customer} pearl=${c.pearl} fml=${c.fml} rack=${c.rack} ww=${c.waterwheel} err=${c.errCount}`);
    }
  }
  console.log(`\n结论: ${fails.length ? `${fails.length} 项 FAIL` : "全部通过"}${warns.length ? `，${warns.length} 项 WARN` : ""}`);
}

process.exit(fails.length ? 1 : 0);
