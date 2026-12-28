# 测试号七日登录受信时间只读结果（第78轮）

- 关联：`tree=tree-4d8edd577e4b1db5` / `tasks=sign-seven-trusted-time-read-r78`；共享任务 `task-228`（rev126）。
- 已读手册：`docs/guides/workflow.md`、`docs/guides/automation.md`、`docs/guides/safety.md`、`docs/guides/code-gates.md`。
- 写入范围：只新增本文件；不改旧报告、代码、默认值、设置、状态、账本或长期配置。
- 当前状态：**已完成一次只读运行；未取得受信时间，结果见第 2 节。**（第 1 节为请求前登记原文。）

## 1. 运行前登记

### 1.1 目标与硬边界

目标：仅对测试号做一次最小受控只读查询，取得受信时间，再用现有扫描器纯函数重新判读登录回包的 `lTime_seven` 与七日资格，看 `signedSevenToday` 能否从 `null` 变为确定的 `true`/`false`。

- 只使用测试号；主号（manual running）不登录、不停止、不启动、不读取凭据。
- 不调用 `sign_seven`，不领取，不做普通签到或其他写入；不打开 UI；不改文件代码/默认值/长期配置；不启动或停止 worker、控制台、常驻 loop，不扫码。
- 仅一次运行，不重试。若预检、登录、额外同步任一步失败，或请求/时间不满足条件，立即停止；未知仍记 `null`，不当 `false`/0。

### 1.2 最小受控只读通道（不改文件）

上一轮只读 sign-scan 在登录后立即返回，仅靠回包没有 `$timeAuthority`。本轮在**一个一次性 Node 进程**内仍调用现有导出 `runAutomationSession`，只把其已支持的 `options.wsFactory` 注入点用于保存 `GameWs` 实例：

1. 按运行前登记设置原有只读门（`AUTO_ONLY=sign-scan`、`ACTION=auto-loop`、`MAX_CYCLES=1`、`SUMMARY_ONLY=1`），测试号凭据只从现有 profile store 内存读取；清除可能触发现有程序日志/状态/inflight 写入的路径变量。
2. 上一次 sign-scan 正常返回后，暂不真正关闭该连接（仅在该一次性进程把这次 dispatch 的 `close` 记为 no-op，脚本 finally 仍调用原 `close`）。原登录回包仅留在内存，用于取得 `$other.token`、原签到账本；不保存、不输出原始回包。
3. 连接仍打开时，调用已导出且被业务只读回读复用的 `refreshLazySync(ws, gsToken, loginSync, ..., { log: false, returnDetails: true })` **恰好一次**。它只发一条 `gs.usr.lazySync`，后台由现有 `attachHardSyncState` 用该回包 `$other.ms` 和请求/应答时间构造 `$timeAuthority`，并合并最新同步。
4. 同一进程内只用现有纯函数 `getTimeAuthoritySnapshot` 检查 `trusted`，并用 `buildSignScanReport(sync, { nowMs, timeAuthority })` 重新生成白名单摘要；`signedSevenToday` 只接受 `true`/`false`/`null`，`candidateCount` 完全由扫描器按全部条件计算，不人为置 1。
5. 不调用其他业务接口；WS 请求包装只放行 `gs.index.login`（登录）和本次唯一一次 `gs.usr.lazySync`；其他 interface 会抛错而不发送。`main` 返回后已离开其请求队列作用域，额外 `refreshLazySync` 不在自动重试队列，`ws.request` 本身也不重试。

本轮不修改任何文件；只在内存做上述调用。若认为该临时注入不足以算“现有只读通道可直接执行”，本轮不追加任何请求并停报。

### 1.3 请求预算（运行前，先写再跑）

预计并按硬上限登记 **9** 个应用层网络操作：

| 顺序 | 阶段 | 调用数 | 性质 |
| --- | --- | ---: | --- |
| 1 | `pcAuth`（Alipay webgw `queryPcGameAuthInfo`） | 1 | 登录前置 HTTP |
| 2 | `packInit` | 1 | 登录前置 HTTP |
| 3 | `yxtLogin` | 1 | 登录前置 HTTP |
| 4 | `gameLogin` | 1 | 登录前置 HTTP |
| 5 | `gw.index.login` | 1 | 登录前置 HTTP |
| 6 | `gw.index.getGsInfoList` | 1 | 登录前置 HTTP |
| 7 | `wsConnect` | 1 | WebSocket 握手 |
| 8 | `gs.index.login` | 1 | 账本登录回包；sign-scan 的唯一登录请求 |
| 9 | `gs.usr.lazySync` | 1 | **新增的唯一只读同步**；取得服务端时间并合并最新账本，不写任何状态 |
| 合计 | 仅登录链 + 1 次只读同步 | **9** | `fetch` 6、WebSocket 握手 1、WebSocket 发送 2 |

预计写入型业务请求 **0**、领取请求 **0**、`sign_seven=0`、普通签到写入 **0**。预算上限 9，不重试；第一段正常 read-only sign-scan 后若实测 `fetch != 6` 或 `wsConnect != 1` 或 `wsSend != 1`，在发第 9 个前停下。额外同步后实测总调用应恰为上述 9，否则如实记异常，不再请求。

判读规则：`signedSevenToday` 仍只取扫描器输出；只有 `timeTrusted=true` 且账本字段完整、`signedSevenToday=false`、主线条件与 `sevenGateOpen=true` 全成立时 `candidateCount` 才可能为 1。若可信时间为假/过期或原时间解析不可得，则如实记 `false`/`null`、`candidateCount=0`，不得把未知当未签，也不得发 `sign_seven`。

## 2. 实际运行结果

**运行结论：一次受控只读查询按预算完成（退出码 0、`fatal:null`），但额外 `lazySync` 的应答没有通过现有受信时间门槛：`timeCheck.trusted=false`、`rejectionReason="invalid-server-time"`。因此本轮没有取得可信时间，`signedSevenToday` 仍为 `null`（未知），`candidateCount=0`，未发 `sign_seven`。**

### 2.1 运行与请求计数

- 实际命令：PowerShell 将附录 A 的一次性脚本原文经 stdin 交给 `node --input-type=module`（`$trustedReadonlySource | & node --input-type=module`）。未启停 worker/控制台，未扫码，未改文件代码或长期配置；一次性调用，未重试。
- 退出与耗时：退出码 0；`phase:"returned"`、`stage:"trustedTimeScan"`、`fatal:null`、`elapsedMs:4752`（约 4.8 秒）。
- 请求实测：`fetchAttempts=6`、`wsConnectAttempts=1`、`wsSendAttempts=2`，合计 **9**，与运行前登记一致；`wsRequestCalls=2`、`loginRequestCalls=1`、`lazySyncRequestCalls=1`。没有第 10 个应用层调用。
- 登录阶段：`observedSteps` 为 `pcAuth=1`、`packInit=1`、`yxtLogin=1`、`gameLogin=1`、`gwLogin=1`、`gsInfo=1`、`wsConnect=1`、`gsLogin=1`、`signOnlyScan=1`。额外 `refreshLazySync` 以 `log:false` 调用，因此控制台步骤不记它，但 WS 包装层实测见 `lazySyncRequestCalls=1`、`wsSendAttempts` 从 1 增到 2。
- 内存包装层：`wsFactoryCalls=1`、`wsRequestCalls=2`、`closeSuppressedCalls=1`、`originalCloseCalled=true`。只读 sign-scan 返回时暂缓了该次 `ws.close`，随后调用唯一一次只读 `gs.usr.lazySync`，最后调用原 `close`。

```json
{
  "fetchAttempts": 6,
  "wsConnectAttempts": 1,
  "wsSendAttempts": 2,
  "wsFactoryCalls": 1,
  "wsRequestCalls": 2,
  "loginRequestCalls": 1,
  "lazySyncRequestCalls": 1,
  "closeSuppressedCalls": 1,
  "originalCloseCalled": true,
  "totalNetworkActions": 9
}
```

### 2.2 受信时间检查（实际）

```json
{
  "authorityPresent": false,
  "trusted": false,
  "clockSource": "local-fallback",
  "rejectionReason": "invalid-server-time",
  "sampleAgeMs": null,
  "sampleMaxAgeMs": 120000,
  "rttMs": null,
  "serverOffsetMs": null,
  "hasAcceptedSample": false
}
```

`refreshLazySync` 的 `hardSyncedValue` 与合并后 `syncValue` 都没有 `$timeAuthority`，所以 `authorityPresent=false`。用同一次应答的 `requestStartedAtMs`、`responseAtMs` 和 `authoritativePayload.$other.ms` 调现有纯函数 `createTimeAuthority().hardSync` 复算，得到 `rejectionReason:"invalid-server-time"`；未产生 `lastAcceptedSample`（`hasAcceptedSample=false`），因此没有可信的校正时间，`sampleAgeMs`/`rttMs`/`serverOffsetMs` 均为 `null`。按现有校验即服务端时间字段缺失或非法，原始值未输出、未保存；本轮不重试、不换接口。

### 2.3 最终扫描报告白名单（额外只读同步合并后，原样）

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
  "signedToday": false,
  "doneCount": 12,
  "patchCount": 16,
  "signDay": 29,
  "totalSignDays": 28,
  "dailySignPending": true,
  "pendingActionCount": 1,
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

要点：`signLedgerKnown=true`、`recordIdxPresent=true`、`recordIdxValid=true`、`recordIdxOfSeven=2`、`signedSevenToday=null`、`sevenGateOpen=true`、`mainTaskAbove260001=true`、`expectedDay=null`、`candidateCount=0`、`phase:"scan-observed"`。`signedSevenToday` 仍是未知，不是 `false`，也不是已签。

说明：`scan` 内 `loginRequestCount=1`、`readonlySyncRequestCount=0`、`businessRequestCount=0`、`claimRequestCount=0` 是 `buildSignScanReport` 为单纯 sign-scan 路由生成的内建摘要字段，不包含随后那次 `lazySync`；本轮总请求以 2.1 的独立包装层实测 9 为准。`requestAttempted=false` 仍表示未尝试任何业务动作。

本轮普通签到字段快照为 `signedToday=false`、`dailySignPending=true`、`pendingActionCount=1`、`doneCount=12`、`patchCount=16`、`signDay=29`、`totalSignDays=28`，以及 `gradeThresholdCount=4`、`gradeClaimedCount=4`、`gradeUnclaimedCount=0`、`gradeClaimableCount=0`。这些是登录并合并只读同步后的普通签到字段，不是七日领取结果；本轮没有普通签到写入请求，不把字段与前次不同归因为任何写入。

### 2.4 判读与限制

本轮额外只读同步虽成功返回并合并，但**没有取得受信时间**：现有 `attachHardSyncState` 未接受该样本，复算原因为 `invalid-server-time`。所以当前证据仍只有「账本可读、进度字段为 2、入口与主线门槛为真」；无法确定今日七日签到是否已做，`signedSevenToday` 保持 `null`，全部候选条件不成立，`candidateCount=0`。不得据此调用 `sign_seven`，也不能宣称今日未签或七日可领。

要消除这个未知，需要在不扩大只读授权的前提下另查可产生受信服务端时间的现有只读来源（或按团队流程另行评审受控来源）；本轮不追加请求。运行当时工作区另有其他任务的并发改动，本轮脚本未修改或回退它们。

### 2.5 写入与安全核对

- 全程仅做登录、一次 sign-scan 白名单扫描和一次只读 `gs.usr.lazySync`；未发 `sign_seven`、领取、普通签到写入或其他业务请求，未打开 UI，未改默认值、配置、代码或测试，未启停 worker/控制台/主号。
- 只新增本结果文档；旧 `readonly-ledger-result.md` 未改。运行后核对 `runtime`：晚于本文件首次写入的变更都属于其他并发运行（路径不含测试号标识），未发现测试号的日志/状态/账号/设置写入；没有保存原始回包、原始日期、账号标识、凭据或本机绝对路径。


## 附录 A：本次实际执行的一次性只读包装脚本

以下为经 PowerShell here-string 送入 `node --input-type=module` 的脚本原文。脚本不含凭据、令牌、账号原始标识或本机绝对路径；测试号凭据只在进程内通过既有 profile store 读取，并只写入当前一次性进程的环境。

```js
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const startedAt = Date.now();
const out = {
  version: 1,
  phase: "init",
  stage: "init",
  fatal: null,
  mainScanCaptured: false,
  mainScanCore: null,
  counters: {
    fetchAttempts: 0,
    wsConnectAttempts: 0,
    wsSendAttempts: 0,
    wsFactoryCalls: 0,
    wsRequestCalls: 0,
    loginRequestCalls: 0,
    lazySyncRequestCalls: 0,
    closeSuppressedCalls: 0,
    originalCloseCalled: false,
  },
  observedSteps: {},
  timeCheck: null,
  scan: null,
  elapsedMs: null,
};
const realWrite = process.stdout.write.bind(process.stdout);
process.stdout.write = () => true;
process.stderr.write = () => true;
for (const k of [
  "AUTO_PLANT_LOG_PATH", "TEAM_ORDER_STOP_PATH", "PROFILE_ID", "PROFILE_SETTINGS_PATH",
  "STATUS_DOC_DIR", "XJSKP_MANAGED_LOGGING", "DEBUG_SYNC", "AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS",
  "AUTO_REQUEST_QUEUE_MAX_PER_CYCLE",
]) delete process.env[k];

class SafeStop extends Error {
  constructor(code) { super(code); this.name = "SafeStop"; this.code = code; }
}
function safeToken(value) {
  return typeof value === "string" && /^[A-Za-z0-9_.:-]{1,120}$/.test(value) ? value : null;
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
let capturedMainScan = null;
let captured = null;
let realClose = null;
let lazyArmed = false;
let lastStep = "init";
const knownSteps = new Set([
  "schemas", "pcAuth", "packInit", "yxtLogin", "gameLogin", "gwLogin", "gsInfo",
  "wsConnect", "gsLogin", "signOnlyScan", "lazySync", "trustedTimeReadOnlyLazySync",
]);
console.log = (...args) => {
  try {
    if (args.length !== 1 || typeof args[0] !== "string") return;
    const obj = JSON.parse(args[0]);
    if (!obj || typeof obj !== "object") return;
    if (knownSteps.has(obj.step)) {
      out.observedSteps[obj.step] = (out.observedSteps[obj.step] || 0) + 1;
      if (obj.step !== "schemas") lastStep = obj.step;
    }
    if (obj.step === "signOnlyScan" && capturedMainScan === null) capturedMainScan = obj;
  } catch {}
};
for (const method of ["debug", "info", "warn", "error", "trace"]) console[method] = () => {};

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
function roundedOrNull(value) {
  return Number.isFinite(value) ? Math.round(value) : null;
}

async function runOnce() {
  out.phase = "preflight";
  const { assertGameDataSyncStartAllowed } = await import(pathToFileURL(path.resolve("work/system/game-data-sync-lock.mjs")).href);
  assertGameDataSyncStartAllowed({ runtimeDir: path.resolve("runtime") });
  const { createProfileStore } = await import(pathToFileURL(path.resolve("work/system/profile-store.mjs")).href);
  const accountsDir = path.resolve("runtime", "accounts");
  const names = fs.readdirSync(accountsDir).filter((n) => n.endsWith(".json") && n.includes("9905"));
  if (names.length !== 1) throw new SafeStop("TEST_ACCOUNT_MATCH_COUNT:" + names.length);
  const testId = names[0].slice(0, -5);
  const store = createProfileStore({ accountsDir });
  const fields = ["CTOKEN", "PC_USER_ID", "PC_TOKEN", "BABI_TOKEN", "OPEN_ID"];
  const creds = await store.loadProfileCredentialFields(testId, fields);
  for (const field of fields) {
    if (typeof creds[field] !== "string" || creds[field].length === 0) throw new SafeStop("TEST_CREDENTIAL_MISSING:" + field);
    process.env[field] = creds[field];
  }
  process.env.ACTION = "auto-loop";
  process.env.AUTO_ONLY = "sign-scan";
  process.env.MAX_CYCLES = "1";
  process.env.SUMMARY_ONLY = "1";

  out.stage = "imports";
  const wsMod = await import(pathToFileURL(path.resolve("work/automation-session-ws.mjs")).href);
  const codec = await import(pathToFileURL(path.resolve("work/game-protocol-codec.mjs")).href);
  const refreshMod = await import(pathToFileURL(path.resolve("work/automation-sync-refresh.mjs")).href);
  const signScan = await import(pathToFileURL(path.resolve("work/sign-scan.mjs")).href);
  const timeMod = await import(pathToFileURL(path.resolve("work/time-authority.mjs")).href);
  const waterMod = await import(pathToFileURL(path.resolve("work/garden-waterdrop-authority.mjs")).href);
  const expMod = await import(pathToFileURL(path.resolve("work/experience-settlement.mjs")).href);

  const realFetch = globalThis.fetch;
  globalThis.fetch = function (...args) {
    out.counters.fetchAttempts += 1;
    return realFetch.apply(globalThis, args);
  };
  const NativeWs = globalThis.WebSocket;
  const nativeSend = NativeWs.prototype.send;
  NativeWs.prototype.send = function (...args) {
    out.counters.wsSendAttempts += 1;
    return nativeSend.apply(this, args);
  };
  globalThis.WebSocket = new Proxy(NativeWs, {
    construct(target, args) {
      out.counters.wsConnectAttempts += 1;
      return Reflect.construct(target, args, target);
    },
  });

  function wsFactory(url) {
    out.counters.wsFactoryCalls += 1;
    if (captured !== null || out.counters.wsFactoryCalls !== 1) throw new SafeStop("WS_FACTORY_CALLED_TWICE");
    const ws = new wsMod.GameWs(url);
    realClose = ws.close.bind(ws);
    const origRequest = ws.request.bind(ws);
    ws.request = async function (iface, arg, token, ...rest) {
      if (iface !== "gs.index.login" && iface !== "gs.usr.lazySync") throw new SafeStop("UNEXPECTED_INTERFACE_BLOCKED");
      if (iface === "gs.usr.lazySync" && !lazyArmed) throw new SafeStop("LAZY_SYNC_NOT_ARMED");
      out.counters.wsRequestCalls += 1;
      if (iface === "gs.index.login") out.counters.loginRequestCalls += 1;
      else out.counters.lazySyncRequestCalls += 1;
      const raw = await origRequest(iface, arg, token, ...rest);
      if (iface === "gs.index.login") captured.loginRaw = raw;
      else captured.lazyRaw = raw;
      return raw;
    };
    ws.close = function () { out.counters.closeSuppressedCalls += 1; };
    captured = { ws };
    return ws;
  }

  out.stage = "import-main";
  const mainMod = await import(pathToFileURL(path.resolve("work/inspect-garden-dryrun.mjs")).href);
  out.stage = "signScan";
  await mainMod.runAutomationSession({ wsFactory });
  out.mainScanCaptured = capturedMainScan !== null;
  if (capturedMainScan) {
    out.mainScanCore = {
      phase: capturedMainScan.phase,
      recordIdxOfSeven: capturedMainScan.recordIdxOfSeven,
      signedSevenToday: capturedMainScan.signedSevenToday,
      candidateCount: capturedMainScan.candidateCount,
    };
  }
  out.stage = "after-signScan";
  if (!captured || !captured.loginRaw) throw new SafeStop("LOGIN_RAW_NOT_CAPTURED");
  if (out.counters.fetchAttempts !== 6 || out.counters.wsConnectAttempts !== 1 || out.counters.wsSendAttempts !== 1
    || out.counters.wsRequestCalls !== 1 || out.counters.loginRequestCalls !== 1 || out.counters.lazySyncRequestCalls !== 0
    || out.counters.wsFactoryCalls !== 1) {
    throw new SafeStop("BUDGET_PRECHECK_FAILED_BEFORE_LAZY_SYNC");
  }
  if (!captured.ws || !captured.ws.ws || captured.ws.ws.readyState !== 1) throw new SafeStop("WS_NOT_OPEN_BEFORE_REFRESH");
  const loginD = codec.washResponse(captured.loginRaw);
  const loginValue = loginD && loginD.value;
  const gsToken = loginValue && loginValue.$other && loginValue.$other.token;
  if (typeof gsToken !== "string" || gsToken.length === 0) throw new SafeStop("GS_TOKEN_MISSING");
  if (typeof expMod.markNobleSessionState !== "function" || typeof expMod.NOBLE_SESSION_STATE_FIELD !== "string") {
    throw new SafeStop("NOBLE_SESSION_HELPER_MISSING");
  }
  const loginWithNoble = expMod.markNobleSessionState(loginValue, { authoritativeComplete: true });
  const loginSync = loginWithNoble ? {
    ...waterMod.mergeAuthoritativeWaterDropSync(null, loginWithNoble, "trustedTimeReadOnlyLogin", {
      rawSourcePrefix: "gsLogin",
      mergedSourcePrefix: "merged",
    }),
    [expMod.NOBLE_SESSION_STATE_FIELD]: loginWithNoble[expMod.NOBLE_SESSION_STATE_FIELD],
  } : loginValue;

  lazyArmed = true;
  out.stage = "lazySync";
  let details;
  try {
    details = await refreshMod.refreshLazySync(captured.ws, gsToken, loginSync, "trustedTimeReadOnlyLazySync", {
      log: false,
      returnDetails: true,
    });
  } finally {
    lazyArmed = false;
  }
  if (!details || typeof details !== "object") throw new SafeStop("LAZY_SYNC_DETAILS_MISSING");
  const timeState = (details.hardSyncedValue && details.hardSyncedValue.$timeAuthority)
    || (details.syncValue && details.syncValue.$timeAuthority) || null;
  const parseNow = Date.now();
  let timeSnapshot = timeMod.getTimeAuthoritySnapshot(timeState || undefined, { nowMs: parseNow });
  if (!timeState && details.authoritativePayload && typeof timeMod.createTimeAuthority === "function") {
    try {
      const checker = timeMod.createTimeAuthority({});
      timeSnapshot = checker.hardSync({
        serverMs: details.authoritativePayload.$other && details.authoritativePayload.$other.ms,
        requestStartedAtMs: details.requestStartedAtMs,
        responseAtMs: details.responseAtMs,
      });
    } catch {}
  }
  out.timeCheck = {
    authorityPresent: Boolean(timeState),
    trusted: Boolean(timeState) && timeSnapshot.trusted === true,
    clockSource: safeToken(timeSnapshot.clockSource),
    rejectionReason: safeToken(timeSnapshot.rejectionReason),
    sampleAgeMs: roundedOrNull(timeSnapshot.sampleAgeMs),
    sampleMaxAgeMs: roundedOrNull(timeSnapshot.sampleMaxAgeMs),
    rttMs: roundedOrNull(timeSnapshot.rttMs),
    serverOffsetMs: roundedOrNull(timeSnapshot.serverOffsetMs),
    hasAcceptedSample: Boolean(timeSnapshot.lastAcceptedSample),
  };
  out.stage = "report";
  const report = signScan.buildSignScanReport(details.syncValue, {
    nowMs: parseNow,
    timeAuthority: timeState || undefined,
  });
  out.scan = pickSafeScan(report);
  out.stage = "trustedTimeScan";
  out.phase = "returned";
}

try {
  await runOnce();
} catch (error) {
  out.phase = "error";
  out.stage = lastStep === "init" ? out.stage : lastStep;
  out.fatal = summarizeError(error);
} finally {
  if (captured && captured.ws && captured.ws.ws && realClose) {
    try {
      const sock = captured.ws.ws;
      if (sock.readyState !== 3) {
        await new Promise((resolve) => {
          let settled = false;
          const finish = () => { if (!settled) { settled = true; resolve(); } };
          sock.addEventListener("close", finish, { once: true });
          setTimeout(finish, 2000);
          try { realClose(); } catch {}
        });
      } else {
        realClose();
      }
      out.counters.originalCloseCalled = true;
    } catch {
      out.counters.originalCloseCalled = false;
    }
  }
}
out.counters.totalNetworkActions = out.counters.fetchAttempts + out.counters.wsConnectAttempts + out.counters.wsSendAttempts;
out.elapsedMs = Date.now() - startedAt;
realWrite(JSON.stringify(out) + "\n");
```
