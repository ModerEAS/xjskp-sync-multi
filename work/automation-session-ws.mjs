// 会话与网络层（**无模块级可变状态**）：ws 长连接（GameWs）、登录/区服解析、心跳间隔、日志 tee。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（第三步第 3 批），逻辑零改动。
// ⚠️ 这里**故意不留** `runHistory` / `lastOnlineHeartTickAttemptAtMs` / `refreshOnlineState`：
//   它们是模块级可变状态。测试用「给 dryrun 加 ?cache-bust 查询串再动态 import」换取「全新状态」，
//   而 ESM 依赖是单例 —— 状态搬进来就会在用例之间泄漏（实测 11 个用例因此变红）。
//   状态必须留在 dryrun 本体，等以后 DI 化再搬。

import fs from "node:fs";
import { redactLogText } from "./system/privacy-redaction.mjs";
import {
  TRANSPORT_MARKS_REQUEST_START,
  TRANSPORT_REQUEST_STATE,
} from "./account-command-gateway-protocol.mjs";

import {
  createUserStoppedError,
  isExperienceGuardError,
  isSessionExpiredError,
  isUserStoppedError,
  isWsRequestTimeoutError,
  runAtAutomationRequestBoundary,
  throwIfAutomationStopped,
  wait,
} from "./automation-errors.mjs";
import { CYCLIC_NOTE_IFACES } from "./cyclic-note-state.mjs";
import { CYCLIC_STORY_IFACES } from "./cyclic-story-state.mjs";
import {
  beginInflight,
  clearInflight,
  inflightPath,
  inflightRuntimeDirFromStopPath,
  recoverInflight,
  settleInflight,
} from "./automation-inflight.mjs";
import { gameParam } from "./game-protocol-codec.mjs";
import { toFiniteNumber } from "./garden-item-utils.mjs";
import { formatDuration } from "./status-format.mjs";

export function formatConsoleArgForLog(arg) {
  if (typeof arg === "string") return arg;
  try {
    return JSON.stringify(arg);
  } catch {
    return String(arg);
  }
}

export function installDirectLogTee() {
  if (process.env.XJSKP_MANAGED_LOGGING === "1") return;
  const logPath = process.env.AUTO_PLANT_LOG_PATH;
  if (!logPath) return;

  const wrap = (method) => {
    const original = console[method].bind(console);
    console[method] = (...args) => {
      try {
        fs.appendFileSync(logPath, `${redactLogText(args.map(formatConsoleArgForLog).join(" "))}\n`, "utf8");
      } catch {
        // Keep automation running even if the log file is temporarily unavailable.
      }
      original(...args);
    };
  };

  wrap("log");
  wrap("warn");
  wrap("error");
}

export const GAME_ID = "xjskp";

export const APP_ID = "2021004163668677";

export const PACKAGE_NAME = "cn.hysj.zfb.minigame";

export const MDCL = 538;

export const MDGID = 163;

export const DEFAULT_SERVER_IDX = 730;

export const SPLIT = "$#|#$";

export const DEFAULT_ONLINE_HEART_TICK_INTERVAL_MS = 60 * 1000;

export const CYCLIC_NOTE_ENTER_IFACE = CYCLIC_NOTE_IFACES.enter;

export const CYCLIC_STORY_ENTER_IFACE = CYCLIC_STORY_IFACES.enter;

export function resolveGatewayServerIndex(gwLogin) {
  const serverIdx = toFiniteNumber(gwLogin?.acc?.lastGsIdx, null);
  if (serverIdx == null || serverIdx <= 0) {
    const err = new Error("账号信息缺少区服 lastGsIdx，请重新导入或验证账号。");
    err.code = "MISSING_ACCOUNT_SERVER";
    err.category = "login-state";
    throw err;
  }
  return serverIdx;
}

// /game/login 需要客户端会话标识 session1（形如 s1 + 17 位随机串 + 毫秒时间戳），
// 以及 pack/init 下发并回显的 uuid，否则服务端返回 bizCode 902054。
export function createClientSession1() {
  const alphabet = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
  let suffix = "";
  for (let index = 0; index < 17; index += 1) {
    suffix += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return `s1${suffix}${Date.now()}`;
}

export function readPackUuid(pack) {
  const candidate = pack?.url || pack?.data?.url;
  if (!candidate) return "";
  try {
    return new URL(candidate).searchParams.get("uuid") || "";
  } catch {
    return "";
  }
}

export function readLoginQueryParam(gameLogin, name) {
  const candidate = gameLogin?.url || gameLogin?.data?.url;
  if (!candidate) return "";
  try {
    return new URL(candidate).searchParams.get(name) || "";
  } catch {
    return "";
  }
}

export async function waitForAutomationDelay(milliseconds, options = {}) {
  const waitFn = options.waitFn || wait;
  const nowFn = options.delayNowFn || Date.now;
  const stopPath = options.stopPath || process.env.TEAM_ORDER_STOP_PATH;
  const deadline = nowFn() + Math.max(0, Number(milliseconds) || 0);
  while (true) {
    await throwIfAutomationStopped(options);
    const remainingMs = Math.max(0, deadline - nowFn());
    if (remainingMs <= 0) return;
    const waitMs = stopPath ? Math.min(50, remainingMs) : remainingMs;
    let onAbort = null;
    const aborted = options.signal
      ? new Promise((_, reject) => {
        onAbort = () => reject(createUserStoppedError(options.signal.reason || "user-stop"));
        options.signal.addEventListener("abort", onAbort, { once: true });
        if (options.signal.aborted) onAbort();
      })
      : null;
    try {
      if (aborted) {
        await Promise.race([Promise.resolve().then(() => waitFn(waitMs)), aborted]);
      } else {
        await waitFn(waitMs);
      }
    } finally {
      if (onAbort) options.signal.removeEventListener("abort", onAbort);
    }
  }
}

// 在途请求记录（docs/specs/2026-12-09-graceful-stop/）：
// 从环境反推记录文件位置：TEAM_ORDER_STOP_PATH = <runtime>/status/<profileId>/team-order-stop.json，
// 所以 runtimeDir = 该路径的「上上上级」，profileId 取 PROFILE_ID。
export function resolveInflightFilePath(options = {}) {
  const stopPath = options.stopPath || process.env.TEAM_ORDER_STOP_PATH;
  const runtimeDir = inflightRuntimeDirFromStopPath(stopPath);
  const profileId = options.profileId || process.env.PROFILE_ID || null;
  if (!runtimeDir || !profileId) return null;
  return inflightPath(runtimeDir, profileId);
}

// 记录只是兜底证据：写失败必须放行请求（打 warn 便于排查），不能因为写文件而卡住游戏动作。
async function beginInflightSafe(filePath, { profileId, iface, arg }) {
  try {
    await beginInflight(filePath, { profileId, iface, arg, pid: process.pid });
  } catch (error) {
    console.warn(JSON.stringify({
      step: "inflightWriteError",
      iface,
      message: error?.message || String(error),
    }));
  }
}

async function settleInflightSafe(filePath, { ok }) {
  try {
    await settleInflight(filePath, { ok });
  } catch (error) {
    console.warn(JSON.stringify({
      step: "inflightSettleError",
      message: error?.message || String(error),
    }));
  }
}

export function createStopGuardedWs(ws, options = {}) {
  const inflightFile = resolveInflightFilePath(options);
  const profileId = options.profileId || process.env.PROFILE_ID || null;
  return {
    ...ws,
    // 本包装在真正调用底层 ws.request 前才置 requestContext 的 started；网关 privateTransport
    // 不得在调用本包装前提前置位（否则发前停止检查失败会被误判成“已发、未知”）。
    [TRANSPORT_MARKS_REQUEST_START]: true,
    async request(...args) {
      const [iface, arg] = args;
      const requestContext = args[3];
      const transportRequestState = requestContext?.[TRANSPORT_REQUEST_STATE] ?? null;
      // 停止已经生效：既不写记录也不发请求（边界函数内部还会再查一次，双保险）。
      await throwIfAutomationStopped(options);
      // 两阶段：先落盘「已发出、结果未知」的意图，再真正发请求。
      if (inflightFile) await beginInflightSafe(inflightFile, { profileId, iface, arg });
      try {
        const value = await runAtAutomationRequestBoundary(
          options,
          () => {
            // 所有发前停止预检通过、真正调底层发送的这一临界点才算 started。
            // 此前任何停止检查抛错都必须保持 started=false → not-sent（取消保护意图）。
            if (transportRequestState) transportRequestState.started = true;
            return ws.request(...args);
          },
          () => ws.close?.(),
        );
        // 回包已到：更新为 settled。此时调用方还没写账本，记录故意保留到会话结束才删。
        if (inflightFile) await settleInflightSafe(inflightFile, { ok: true });
        return value;
      } catch (error) {
        if (inflightFile) await settleInflightSafe(inflightFile, { ok: false });
        throw error;
      }
    },
    close() {
      return ws.close?.();
    },
  };
}

// 会话开始前调用：上次残留的「请求已发出、结果未知」记录 → 归档 + 日志，绝不自动重发。
export async function recoverInflightOnStartup(options = {}) {
  const runtimeDir = inflightRuntimeDirFromStopPath(
    options.stopPath || process.env.TEAM_ORDER_STOP_PATH,
  );
  const profileId = options.profileId || process.env.PROFILE_ID || null;
  if (!runtimeDir || !profileId) return null;
  try {
    const recovered = await recoverInflight({ runtimeDir, profileId });
    if (!recovered) return null;
    console.log(JSON.stringify({
      step: "inflightRecovered",
      profileId,
      iface: recovered.iface || null,
      startedAt: recovered.startedAt || null,
      ageMs: recovered.ageMs ?? null,
      phase: recovered.phase || null,
      invalid: recovered.invalid === true,
      archivedTo: recovered.archivedTo || null,
      note: "上次请求结果未知，按已尝试处理，绝不自动重发",
    }));
    return recovered;
  } catch (error) {
    console.warn(JSON.stringify({
      step: "inflightRecoverFailed",
      profileId,
      message: error?.message || String(error),
    }));
    return null;
  }
}

// 会话结束（正常 / 用户停止 / 异常）调用：清掉在途记录。
// 只有崩溃 / 强杀才可能把它留给下一次启动 —— 那正是我们要检测的情况。
export async function clearInflightForSession(options = {}) {
  const filePath = resolveInflightFilePath(options);
  if (!filePath) return false;
  try {
    await clearInflight(filePath);
    return true;
  } catch (error) {
    console.warn(JSON.stringify({
      step: "inflightClearFailed",
      message: error?.message || String(error),
    }));
    return false;
  }
}

export function rethrowGlobalAutomationError(err) {
  if (
    isSessionExpiredError(err)
    || isWsRequestTimeoutError(err)
    || isExperienceGuardError(err)
    || isUserStoppedError(err)
  ) {
    throw err;
  }
}

export function sampleObjectMap(map, limit = 5) {
  if (!map || typeof map !== "object") return null;
  return Object.fromEntries(Object.entries(map).slice(0, limit));
}

export function getOnlineHeartTickIntervalMs(env = process.env) {
  const seconds = Number(env.ONLINE_HEART_TICK_INTERVAL_SECONDS);
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.max(10, Math.floor(seconds)) * 1000;
  }
  return DEFAULT_ONLINE_HEART_TICK_INTERVAL_MS;
}

export function getStatusRefreshIntervalMs(env = process.env) {
  const seconds = Number(env.STATUS_REFRESH_INTERVAL_SECONDS);
  if (Number.isFinite(seconds)) {
    if (seconds <= 0) return 0;
    return Math.max(1, Math.floor(seconds)) * 1000;
  }
  return 5000;
}

export function getAccountSnapshotIntervalMs(env = process.env) {
  const seconds = Number(env.ACCOUNT_SNAPSHOT_INTERVAL_SECONDS);
  if (Number.isFinite(seconds)) {
    if (seconds <= 0) return 0;
    return Math.max(10, Math.floor(seconds)) * 1000;
  }
  return 30 * 1000;
}

export function getAssetSyncIntervalMs(env = process.env) {
  const seconds = Number(env.ASSET_SYNC_INTERVAL_SECONDS);
  if (Number.isFinite(seconds)) {
    if (seconds <= 0) return 0;
    return Math.max(10, Math.floor(seconds)) * 1000;
  }
  return 0;
}

export function getWsRequestTimeoutMs(env = process.env) {
  const milliseconds = Number(env.WS_REQUEST_TIMEOUT_MS);
  if (!Number.isFinite(milliseconds)) return 20_000;
  return Math.max(1_000, Math.floor(milliseconds));
}

export class GameWs {
  constructor(url, options = {}) {
    this.url = url;
    this.seq = 1;
    this.pending = new Map();
    this.requestTimeoutMs = Number.isFinite(Number(options.requestTimeoutMs))
      ? Math.max(1, Math.floor(Number(options.requestTimeoutMs)))
      : getWsRequestTimeoutMs(options.env || process.env);
  }
  settlePending(key, outcome, value) {
    const pending = this.pending.get(key);
    if (!pending) return false;
    this.pending.delete(key);
    clearTimeout(pending.timer);
    pending[outcome](value);
    return true;
  }
  rejectPending(kind) {
    for (const [key, pending] of Array.from(this.pending.entries())) {
      this.settlePending(
        key,
        "reject",
        new Error(`WS ${kind} while waiting for ${pending.iface}`),
      );
    }
  }
  async connect() {
    this.ws = new WebSocket(this.url);
    this.ws.addEventListener("message", (event) => {
      this.onMessage(event.data).catch((err) => console.error(JSON.stringify({ step: "wsMessage", warn: err.message })));
    });
    this.ws.addEventListener("close", () => {
      this.rejectPending("closed");
    });
    this.ws.addEventListener("error", () => {
      this.rejectPending("error");
    });
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`WS connect timeout ${this.url}`)), 15000);
      this.ws.addEventListener("open", () => {
        clearTimeout(timer);
        resolve();
      }, { once: true });
      this.ws.addEventListener("error", (event) => {
        clearTimeout(timer);
        reject(new Error(`WS error ${this.url}: ${event.message || "unknown"}`));
      }, { once: true });
    });
  }
  async onMessage(data) {
    let text;
    if (typeof data === "string") text = data;
    else if (data instanceof Blob) text = await data.text();
    else if (data instanceof ArrayBuffer) text = Buffer.from(data).toString("utf8");
    else text = Buffer.from(data).toString("utf8");
    const chunks = text.startsWith(SPLIT) ? text.slice(SPLIT.length).split(SPLIT) : text.split(SPLIT);
    for (const chunk of chunks) {
      if (!chunk) continue;
      let msg;
      try {
        msg = JSON.parse(chunk);
      } catch {
        continue;
      }
      if (msg.e === "response" && msg.d && this.pending.has(msg.d.k)) {
        this.settlePending(msg.d.k, "resolve", msg.d);
      }
    }
  }
  request(iface, arg, token = null) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error(`WebSocket is not open: ${iface}`));
    }
    const k = String(this.seq++);
    const d = {
      r: iface.slice(0, iface.indexOf(".")),
      p: gameParam(iface, arg, token),
      k,
    };
    const payload = SPLIT + JSON.stringify({ e: "request", d });
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.settlePending(
          k,
          "reject",
          new Error(`WS request timeout ${iface}`),
        );
      }, this.requestTimeoutMs);
      this.pending.set(k, { iface, resolve, reject, timer });
      try {
        this.ws.send(payload);
      } catch (error) {
        this.settlePending(k, "reject", error);
      }
    });
  }
  close() {
    this.rejectPending("closed");
    this.ws?.close();
  }
}

export function isSummaryOnlyLog() {
  return process.env.SUMMARY_ONLY === "1";
}

export function logStructured(fullEntry, compactEntry = fullEntry) {
  const entry = isSummaryOnlyLog() ? compactEntry : fullEntry;
  console.log(JSON.stringify(entry, null, isSummaryOnlyLog() ? 0 : 2));
}

export function durationTextOrNull(ms) {
  return ms == null ? null : formatDuration(ms);
}

export function isDeterministicStructuredRejection(error) {
  return Boolean(error && typeof error === "object" && error.code != null);
}

export function formatAutomationModuleError(error) {
  if (error && typeof error === "object") {
    return error.message || (error.code != null ? `server-rejected:${error.code}` : "server-rejected");
  }
  return String(error?.message || error || "unknown-error");
}

export function fmtDuration(ms) {
  return formatDuration(ms);
}

export function remainingMs(row) {
  if (row.empty) return null;
  if (row.mature) return 0;
  if (!row.nextTime) return null;
  return Date.parse(row.nextTime) - Date.now();
}

export const CLIENT_GAME_WS_RECONNECT_DELAYS_MS = Object.freeze([0, 2_000, 5_000, 10_000, 30_000]);

export function getWsReconnectDelayMs(attempt, options = {}) {
  const schedule = Array.isArray(options.reconnectDelaysMs) && options.reconnectDelaysMs.length
    ? options.reconnectDelaysMs
    : CLIENT_GAME_WS_RECONNECT_DELAYS_MS;
  const baseDelayMs = Math.max(
    0,
    Number(schedule[Math.min(attempt, schedule.length - 1)]) || 0,
  );
  const jitterRatio = Number.isFinite(Number(options.reconnectJitterRatio))
    ? Math.max(0, Number(options.reconnectJitterRatio))
    : 0.15;
  if (!baseDelayMs || !jitterRatio) return baseDelayMs;
  const randomFn = options.randomFn || Math.random;
  const jitter = Math.round(baseDelayMs * jitterRatio * ((randomFn() * 2) - 1));
  return Math.max(0, baseDelayMs + jitter);
}
