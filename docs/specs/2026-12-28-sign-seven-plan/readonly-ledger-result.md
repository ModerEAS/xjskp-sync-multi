# 测试号七日登录只读账本结果（第77轮）

- 关联：`tree=tree-4d8edd577e4b1db5` / `tasks=test9905-sign-ledger-snapshot-r77`。
- 已读手册：`docs/guides/workflow.md`、`docs/guides/automation.md`、`docs/guides/safety.md`、`docs/guides/code-gates.md`。
- 写入范围：只新增本文件；不改代码、默认值、设置、状态、账本或长期配置。
- 当前状态：**已完成一次只读运行；实际结果见第 2 节。**（第 1 节为请求前登记的原文。）

## 1. 运行前登记

### 1.1 目标与硬边界

目标：只对测试号做一次受控只读登录，从现有 sign-scan 白名单报告取七日登录真实账本字段。

- 只使用测试号；主号（当前 manual running）不登录、不停止、不启动、不读取其凭据。
- 不调用 `sign_seven`，不领取任何奖励，不做普通签到或其他业务写入；不打开游戏 UI。
- 不启动/停止 worker、控制台、扫码或常驻 loop；不改长期配置、默认值、sign-scan 代码。
- 不重试：本次仅一次调用；任何失败或异常即停止并记未知，不追加请求。
- 运行结果只落本文件，不落原始回包、原始日志、原始日期或状态文件。

### 1.2 一次性入口与安全边界

使用一次性 Node 进程，直接调用 `work/inspect-garden-dryrun.mjs` 已导出的现有 `runAutomationSession`（同一只读通道），不经过控制台、不调用 `work/run-auto-plant.ps1`。执行前用只读 `assertGameDataSyncStartAllowed` 检查启动互斥锁；若其拒绝则不发请求。

仅在该一次性进程内：从现有 profile store 只读解密测试号凭据并设置原有登录变量；设置 `AUTO_ONLY=sign-scan`、`ACTION=auto-loop`、`MAX_CYCLES=1`、`SUMMARY_ONLY=1`；清除停止/日志/状态/配置路径等写入相关变量，使 inflight、日志 tee 和状态写入均为 no-op。`resolveSignScanAutoLoop` 必须在登录前确认 sign-scan 单次门；`runSignScanAutoLoop` 只调用 `runSignOnlyScan`，随后关闭连接并返回。

脱敏命令（凭据只在进程内读取，不进入命令行或文档）：

```powershell
@'
import path from 'node:path';
import { pathToFileURL } from 'node:url';
// 清除可能触发现有程序的日志/状态/inflight 写入的环境变量
for (const k of ['AUTO_PLANT_LOG_PATH', 'TEAM_ORDER_STOP_PATH', 'PROFILE_ID', 'PROFILE_SETTINGS_PATH', 'STATUS_DOC_DIR']) delete process.env[k];
const { createProfileStore } = await import(pathToFileURL(path.resolve('work/system/profile-store.mjs')).href);
// 仅在进程内按测试号定位账号并加载凭据；此处不输出账号、文件或凭据
// store.loadProfileCredentialFields(testId, ['CTOKEN','PC_USER_ID','PC_TOKEN','BABI_TOKEN','OPEN_ID'])
// 将凭据和 ACTION/AUTO_ONLY/MAX_CYCLES/SUMMARY_ONLY 放入本进程环境
// 以只读门校验、一次性调用 runAutomationSession，并仅输出白名单字段
'@ | node --input-type=module
```

### 1.3 请求预算（运行前，先写再跑）

预计调用共 **8** 个，均为登录链，全部为本次一次性硬上限：

| 顺序 | 阶段 | 预计调用数 |
| --- | --- | ---: |
| 1 | `pcAuth`（Alipay webgw `queryPcGameAuthInfo`） | 1 |
| 2 | `packInit` | 1 |
| 3 | `yxtLogin` | 1 |
| 4 | `gameLogin` | 1 |
| 5 | `gw.index.login` | 1 |
| 6 | `gw.index.getGsInfoList` | 1 |
| 7 | `wsConnect`（WebSocket 握手） | 1 |
| 8 | `gs.index.login`（登录回包即账本快照） | 1 |
| 合计 | 仅登录链 | **8** |

预算口径：前 6 个是 HTTP 调用，后 2 个分别是 WebSocket 握手和一条登录请求。现有 sign-scan 报告中的 `loginRequestCount=1` 只计第 8 项，因此总预算按 8 个网络调用登记。

预计业务请求 **0**、额外只读同步（`lazySync` 等）**0**、领取请求 **0**。若预检拒绝、登录失败或返回不完整，不重试；按实际发生记录，缺失字段写 `null`/未知，不当成 0 或 false。

## 2. 实际运行结果

**运行结论：只读扫描成功返回；真实七日账本进度字段 `recordIdxOfSeven=2` 已读到，但“今日七日是否已领”仍为未知（`signedSevenToday=null`），因此没有生成候选，也未发 `sign_seven`。**

- 实际命令：PowerShell 将附录 A 的一次性脚本原文经 stdin 交给 `node --input-type=module`（`$readonlySource | & node --input-type=module`）。未用启动器、控制台或扫码；未启动/停止任何进程；只调用一次，未重试。
- 实际退出：退出码 0；包装层输出 `phase:"returned"`、`stage:"signOnlyScan"`、`scanFound:true`、`fatal:null`；耗时 `elapsedMs:4146`（约 4.1 秒）。
- 请求计数（独立包装层实测，`fetch` 调用与 WebSocket 连接/发送均在内存计数）：`fetchAttempts=6`、`wsConnectAttempts=1`、`wsSendAttempts=1`，合计 **8**，与运行前预算相等；没有第 9 个网络调用。
  - 观测到的步骤次数：`pcAuth=1`、`packInit=1`、`yxtLogin=1`、`gameLogin=1`、`gwLogin=1`、`gsInfo=1`、`wsConnect=1`、`gsLogin=1`、`signOnlyScan=1`；没有其他业务步骤。
  - 扫描报告原值：`loginRequestCount=1`（仅 `gs.index.login`）、`readonlySyncRequestCount=0`、`businessRequestCount=0`、`claimRequestCount=0`、`requestAttempted=false`。后者的 `false` 表示未尝试业务动作，不表示没有登录；实际登录链合计 8 个网络调用。

### 2.1 扫描报告白名单原样摘要

```json
{
  "step": "signOnlyScan",
  "autoOnly": "sign-scan",
  "scanOnly": true,
  "phase": "scan-observed",
  "reasons": [],
  "syncValid": true,
  "requestAttempted": false,
  "loginRequestCount": 1,
  "readonlySyncRequestCount": 0,
  "businessRequestCount": 0,
  "claimRequestCount": 0,
  "signLedgerPresent": true,
  "ledgerSource": "$usrTot.sign",
  "exists": true,
  "known": true,
  "configAvailable": true,
  "signedToday": true,
  "doneCount": 12,
  "patchCount": 16,
  "signDay": 29,
  "totalSignDays": 28,
  "dailySignPending": false,
  "pendingActionCount": 0,
  "gradeThresholdCount": 4,
  "gradeClaimedCount": 4,
  "gradeUnclaimedCount": 0,
  "gradeClaimableCount": 0,
  "signLedgerKnown": true,
  "recordIdxPresent": true,
  "recordIdxValid": true,
  "recordIdxOfSeven": 2,
  "signedSevenToday": null,
  "sevenGateOpen": true,
  "mainTaskAbove260001": true,
  "expectedDay": null,
  "candidateCount": 0
}
```

### 2.2 七日登录字段逐项判读

| 字段 | 实测值 | 说明 |
| --- | --- | --- |
| `signLedgerKnown` | `true` | 扫描器确认签到账本可读；不是七日“已领”的布尔。 |
| `recordIdxPresent` | `true` | 回包账本含 `recordIdxOfSeven` 键。 |
| `recordIdxValid` | `true` | 该值为 0..7 的整数。 |
| `recordIdxOfSeven` | `2` | 真实账本进度值为 2；仅说明进度，不证明今天可领或已领。 |
| `signedSevenToday` | `null` | **未知，不是 `false`，不是未签。** 见下。 |
| `sevenGateOpen` | `true` | 扫描器判断七日入口未被静态/动态门槛关闭（取配置行或 `openMap` 覆盖）。 |
| `mainTaskAbove260001` | `true` | 当前主线任务高于 260001。 |
| `expectedDay` | `null` | 未满足全部候选条件，扫描器不生成下一档编号。 |
| `candidateCount` | `0` | 没有可交给下一阶段的七日登录候选。 |

`signedSevenToday` 的判读：扫描器只在受信时间成立且账本有 `lTime_seven` 键时才回布尔；值为空且可信是 `false`，不可解析是 `null`。本轮只读登录链未附带独立 `timeAuthority`（也没有做心跳或业务同步来获得它），因此该字段按 fail-closed 记为 `null`；白名单没有输出时间不可信原因码，也不能从摘要区分 `lTime_seven` 的具体情况。本轮没有读取或输出原始日期；不能把 `null` 当作“今日未领”，也不能据此发领取请求。

既有普通签到字段（与七日登录分开）：`signedToday=true`、`dailySignPending=false`、`doneCount=12`、`patchCount=16`、`signDay=29`、`totalSignDays=28`、`pendingActionCount=0`；`gradeThresholdCount=4`、`gradeClaimedCount=4`、`gradeUnclaimedCount=0`、`gradeClaimableCount=0`。其中 `signedToday` 是普通每日签到，不是 `signedSevenToday`；这些旧字段不能证明七日领取资格。

### 2.3 写入与安全核对

- 只运行了一次 sign-scan 只读路由；未调用 `sign_seven`、普通签到写入、领取、额外 `lazySync`、UI 或其他业务接口；未改默认值、长期配置、sign-scan 代码或测试，未启停 worker/控制台/主号。
- 运行后按本文件首次写入时间核对 `runtime`：此后的变动仅在 `runtime/online-game-resources/`（并发的资源更新，非本脚本调用路径）；`runtime/status`、`runtime/logs`、`runtime/accounts`、`runtime/settings` 无新增或变更。只写入了本结果文档。
- 实机结果只保留以上白名单标量；没有保存原始回包、原始日志、账号标识、凭据、原始日期或本机绝对路径。

### 2.4 下一步边界

本轮确认了账本存在、进度值合法、主线门槛与入口门槛为真；但 `signedSevenToday=null` 使全部候选条件不成立，`candidateCount=0`。**不得据此调用 `sign_seven`。** 若负责人要消除这个未知，需另行授权带受信时间的只读查询（并重新登记请求预算）；本轮不追加请求，也不把本轮结果说成“今日未签”或“七日登录可领”。


## 附录 A：本次实际执行的一次性只读包装脚本

以下为经 PowerShell here-string 送入 `node --input-type=module` 的脚本原文。脚本不含凭据、令牌、账号原始标识或本机绝对路径；测试号凭据只在进程内通过既有 profile store 解密，并只写入当前一次性进程的环境。

```js
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const startedAt = Date.now();
const out = {
  version: 1,
  phase: "init",
  stage: "init",
  scanFound: false,
  scan: null,
  counters: { fetchAttempts: 0, wsConnectAttempts: 0, wsSendAttempts: 0 },
  observedSteps: {},
  elapsedMs: null,
  fatal: null,
};
const realWrite = process.stdout.write.bind(process.stdout);
process.stdout.write = () => true;
process.stderr.write = () => true;
for (const k of ["AUTO_PLANT_LOG_PATH", "TEAM_ORDER_STOP_PATH", "PROFILE_ID", "PROFILE_SETTINGS_PATH", "STATUS_DOC_DIR", "XJSKP_MANAGED_LOGGING", "DEBUG_SYNC"]) delete process.env[k];

let captured = null;
let lastStep = "init";
const knownSteps = new Set(["schemas", "pcAuth", "packInit", "yxtLogin", "gameLogin", "gwLogin", "gsInfo", "wsConnect", "gsLogin", "signOnlyScan"]);
console.log = (...args) => {
  try {
    if (args.length !== 1 || typeof args[0] !== "string") return;
    const obj = JSON.parse(args[0]);
    if (!obj || typeof obj !== "object") return;
    if (knownSteps.has(obj.step)) {
      out.observedSteps[obj.step] = (out.observedSteps[obj.step] || 0) + 1;
      if (obj.step !== "schemas") lastStep = obj.step;
    }
    if (obj.step === "signOnlyScan") captured = obj;
  } catch {}
};
for (const method of ["debug", "info", "warn", "error", "trace"]) console[method] = () => {};

function safeToken(value) {
  return typeof value === "string" && /^[A-Za-z0-9_.:-]{1,100}$/.test(value) ? value : null;
}
function summarizeError(error) {
  const info = { name: safeToken(error && error.name) || "Error", code: safeToken(error && error.code) };
  const causeCode = safeToken(error && error.cause && error.cause.code);
  if (causeCode) info.causeCode = causeCode;
  const category = safeToken(error && error.category);
  if (category) info.category = category;
  const reason = safeToken(error && error.reason);
  if (reason) info.reason = reason;
  return info;
}
const SAFE_SCAN_FIELDS = [
  "step", "autoOnly", "scanOnly", "phase", "reasons", "syncValid",
  "requestAttempted", "loginRequestCount", "readonlySyncRequestCount",
  "businessRequestCount", "claimRequestCount", "signLedgerPresent",
  "ledgerSource", "exists", "known", "configAvailable", "signedToday",
  "doneCount", "patchCount", "signDay", "totalSignDays", "dailySignPending",
  "pendingActionCount", "gradeThresholdCount", "gradeClaimedCount",
  "gradeUnclaimedCount", "gradeClaimableCount", "signLedgerKnown",
  "recordIdxPresent", "recordIdxValid", "recordIdxOfSeven",
  "signedSevenToday", "sevenGateOpen", "mainTaskAbove260001", "expectedDay",
  "candidateCount",
];
function pickSafeScan(report) {
  if (!report || typeof report !== "object") return null;
  const copy = {};
  for (const key of SAFE_SCAN_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(report, key)) copy[key] = report[key];
  }
  return copy;
}

async function runOnce() {
  out.phase = "preflight";
  const { assertGameDataSyncStartAllowed } = await import(pathToFileURL(path.resolve("work/system/game-data-sync-lock.mjs")).href);
  assertGameDataSyncStartAllowed({ runtimeDir: path.resolve("runtime") });
  const { createProfileStore } = await import(pathToFileURL(path.resolve("work/system/profile-store.mjs")).href);
  const accountsDir = path.resolve("runtime", "accounts");
  const names = fs.readdirSync(accountsDir).filter((n) => n.endsWith(".json") && n.includes("9905"));
  if (names.length !== 1) {
    out.phase = "blocked";
    out.fatal = { name: "PreflightError", code: "TEST_ACCOUNT_MATCH_COUNT", count: names.length };
    return;
  }
  const testId = names[0].slice(0, -5);
  const store = createProfileStore({ accountsDir });
  const fields = ["CTOKEN", "PC_USER_ID", "PC_TOKEN", "BABI_TOKEN", "OPEN_ID"];
  const creds = await store.loadProfileCredentialFields(testId, fields);
  for (const field of fields) {
    if (typeof creds[field] !== "string" || creds[field].length === 0) {
      out.phase = "blocked";
      out.fatal = { name: "PreflightError", code: "TEST_CREDENTIAL_MISSING:" + field };
      return;
    }
    process.env[field] = creds[field];
  }
  process.env.ACTION = "auto-loop";
  process.env.AUTO_ONLY = "sign-scan";
  process.env.MAX_CYCLES = "1";
  process.env.SUMMARY_ONLY = "1";

  const realFetch = globalThis.fetch;
  globalThis.fetch = function (...args) { out.counters.fetchAttempts += 1; return realFetch.apply(globalThis, args); };
  const NativeWs = globalThis.WebSocket;
  const nativeSend = NativeWs.prototype.send;
  NativeWs.prototype.send = function (...args) { out.counters.wsSendAttempts += 1; return nativeSend.apply(this, args); };
  globalThis.WebSocket = new Proxy(NativeWs, {
    construct(target, args) { out.counters.wsConnectAttempts += 1; return Reflect.construct(target, args, target); },
  });

  out.stage = "importing";
  const mod = await import(pathToFileURL(path.resolve("work/inspect-garden-dryrun.mjs")).href);
  if (typeof mod.runAutomationSession !== "function") {
    out.phase = "blocked";
    out.fatal = { name: "PreflightError", code: "RUN_AUTOMATION_SESSION_EXPORT_MISSING" };
    return;
  }
  out.stage = "calling";
  await mod.runAutomationSession();
  out.stage = lastStep;
  out.phase = "returned";
}

try {
  await runOnce();
} catch (error) {
  out.phase = "error";
  out.stage = lastStep;
  out.fatal = summarizeError(error);
}
out.scanFound = captured !== null;
out.scan = pickSafeScan(captured);
out.elapsedMs = Date.now() - startedAt;
realWrite(JSON.stringify(out) + "\n");
```
