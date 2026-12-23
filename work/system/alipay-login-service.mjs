// 管理「支付宝扫码登录」会话：拉起 ego lite 桥接脚本，汇总二维码帧与登录结果，
// 并在抓到凭据后交给上层写入账号档案。
import { spawn } from "node:child_process";
import { createReadStream, createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { StringDecoder } from "node:string_decoder";
import { pathToFileURL } from "node:url";
import { createLogTextRedactor, redactLogText } from "./privacy-redaction.mjs";

const DEFAULT_EGO_PATH = "C:\\Program Files\\Citro Labs\\ego lite\\Application\\Current\\ego-browser.exe";
const DEFAULT_TIMEOUT_MS = 5 * 60 * 1000;
const TERMINAL_PHASES = new Set(["success", "failed", "expired", "canceled"]);
const SESSION_DIR_PATTERN = /^login-\d+-[a-z0-9]+$/;
const STALE_SESSION_MS = 24 * 60 * 60 * 1000;

export function resolveEgoBrowserPath(env = process.env) {
  const fromEnv = String(env.EGO_BROWSER_PATH || "").trim();
  return fromEnv || DEFAULT_EGO_PATH;
}

export function createAlipayLoginService(options = {}) {
  const rootDir = options.rootDir;
  const runtimeDir = options.runtimeDir;
  const egoPath = options.egoPath || resolveEgoBrowserPath(options.env || process.env);
  const bridgePath = options.bridgePath || path.join(rootDir, "work", "alipay-login-bridge.mjs");
  const baseDir = options.baseDir || path.join(runtimeDir, "tmp", "alipay-login");
  const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : DEFAULT_TIMEOUT_MS;
  const spawnFn = options.spawn || spawn;
  const fsImpl = options.fs || fs;
  const now = options.now || (() => Date.now());
  const applyCredentials = options.applyCredentials;

  let session = null;

  function isActive() {
    return Boolean(session && session.active && !TERMINAL_PHASES.has(session.phase));
  }

  async function pruneStaleSessions() {
    let entries = [];
    try {
      entries = await fsImpl.readdir(baseDir);
    } catch {
      return;
    }
    for (const name of entries) {
      if (!SESSION_DIR_PATTERN.test(name)) continue;
      const target = path.join(baseDir, name);
      try {
        const info = await fsImpl.stat(target);
        if (now() - info.mtimeMs > STALE_SESSION_MS) {
          await fsImpl.rm(target, { recursive: true, force: true });
        }
      } catch {
        // 清理失败不影响当前会话
      }
    }
  }

  async function readSessionState(target = session) {
    if (!target) return null;
    try {
      const raw = await fsImpl.readFile(path.join(target.dir, "state.json"), "utf8");
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  async function readQrVersion(target = session) {
    if (!target) return null;
    try {
      const info = await fsImpl.stat(path.join(target.dir, "qr.png"));
      return Math.round(info.mtimeMs);
    } catch {
      return null;
    }
  }

  async function readLogTail(target = session, limit = 600) {
    if (!target) return "";
    try {
      const raw = await fsImpl.readFile(path.join(target.dir, "bridge.log"), "utf8");
      return raw.trim().slice(-limit);
    } catch {
      return "";
    }
  }

  // 凭据写回失败时，把原因补进会话 state.json，控制台刷新/排查时能直接看到。
  // 只做尽力而为的合并写，失败不影响会话本身的结果。
  async function recordApplyFailure(error, message) {
    if (!session) return;
    const statePath = path.join(session.dir, "state.json");
    try {
      let state = {};
      try {
        state = JSON.parse(await fsImpl.readFile(statePath, "utf8")) || {};
      } catch {
        state = {};
      }
      const next = {
        ...state,
        phase: "failed",
        message,
        applyError: {
          code: error?.code || null,
          message: String(error?.message || error).slice(0, 300),
          missingFields: Array.isArray(error?.missingFields) ? error.missingFields : undefined,
          at: new Date(now()).toISOString(),
        },
      };
      const tmp = `${statePath}.tmp`;
      await fsImpl.writeFile(tmp, JSON.stringify(next, null, 2), "utf8");
      await fsImpl.rename(tmp, statePath);
    } catch {
      // 状态文件写入失败不影响会话结果
    }
  }

  async function start({ profileId = null, force = true } = {}) {
    if (isActive()) {
      const error = new Error("已有扫码登录会话在进行中，请稍候或先取消");
      error.code = "ALIPAY_LOGIN_BUSY";
      error.statusCode = 409;
      throw error;
    }
    await pruneStaleSessions();

    const id = `login-${now()}-${Math.random().toString(36).slice(2, 8)}`;
    const dir = path.join(baseDir, id);
    await fsImpl.mkdir(dir, { recursive: true });

    const requestPath = path.join(dir, "request.json");
    const bootstrapPath = path.join(dir, "bootstrap.mjs");
    const logPath = path.join(dir, "bridge.log");

    await fsImpl.writeFile(requestPath, JSON.stringify({
      sessionId: id,
      sessionDir: dir,
      rootDir,
      force: force === true,
      timeoutMs,
      createdAt: new Date(now()).toISOString(),
    }, null, 2), "utf8");

    const bridgeUrl = pathToFileURL(bridgePath).href;
    await fsImpl.writeFile(bootstrapPath, [
      `const { runAlipayLogin } = await import(${JSON.stringify(bridgeUrl)});`,
      `await runAlipayLogin(${JSON.stringify(requestPath)});`,
      "",
    ].join("\n"), "utf8");

    const logStream = createWriteStream(logPath, { flags: "a" });
    const logDecoder = new StringDecoder("utf8");
    const logRedactor = createLogTextRedactor();
    const stdinStream = createReadStream(bootstrapPath);

    let child;
    try {
      child = spawnFn(egoPath, ["nodejs"], {
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true,
      });
    } catch (error) {
      await fsImpl.appendFile(logPath, redactLogText(`spawn failed: ${error?.message || error}\n`), "utf8").catch(() => {});
      const failure = new Error(`无法启动 ego lite：${error?.message || error}`);
      failure.code = "ALIPAY_LOGIN_SPAWN_FAILED";
      failure.statusCode = 500;
      throw failure;
    }

    const record = {
      id,
      dir,
      profileId,
      force: force === true,
      startedAt: now(),
      phase: "opening",
      message: "正在打开支付宝游戏中心…",
      active: true,
      exited: false,
      exitCode: null,
      applied: false,
      profile: null,
      child,
    };
    session = record;

    stdinStream.on("error", () => {});
    child.stdin?.on("error", () => {});
    stdinStream.pipe(child.stdin);

    const writeLogText = (text) => {
      try {
        if (text) logStream.write(text);
      } catch {
        // 日志不是关键路径
      }
    };
    const writeLog = (chunk) => {
      try {
        const text = Buffer.isBuffer(chunk) || chunk instanceof Uint8Array
          ? logDecoder.write(Buffer.from(chunk))
          : logDecoder.end() + String(chunk);
        writeLogText(logRedactor.push(text));
      } catch {
        // 日志不是关键路径
      }
    };
    child.stdout?.on("data", writeLog);
    child.stderr?.on("data", writeLog);
    child.on("error", (error) => {
      writeLog(`child error: ${error?.message || error}\n`);
      record.exited = true;
      record.active = false;
      record.exitCode = record.exitCode ?? -1;
      record.spawnError = String(error?.message || error);
    });
    child.on("close", (code) => {
      writeLog(`child exit: ${code}\n`);
      writeLogText(logRedactor.flush());
      logStream.end();
      record.exited = true;
      record.active = false;
      record.exitCode = code;
      if (session === record) {
        // 脚本异常退出时，状态文件可能停在中间态
        if (!TERMINAL_PHASES.has(record.phase) && record.phase !== "success") {
          record.phase = code === 0 ? "failed" : "failed";
        }
      }
    });

    return await status({ sessionId: id });
  }

  async function status({ sessionId = null } = {}) {
    if (!session) {
      return { sessionId: null, phase: "idle", message: "没有进行中的扫码登录" };
    }
    if (sessionId && sessionId !== session.id) {
      return { sessionId: null, phase: "idle", message: "扫码登录会话已结束" };
    }

    const state = await readSessionState();
    const qrVersion = await readQrVersion();
    const statePhase = typeof state?.phase === "string" ? state.phase : null;
    // 凭据写入后就以内存态为准，避免状态文件里残留的 captured 覆盖 success/failed
    let phase = session.applied ? session.phase : (statePhase || session.phase);
    let message = session.applied ? session.message : (state?.message || session.message);

    if (phase === "captured" && !session.applied) {
      try {
        const capturedRaw = await fsImpl.readFile(path.join(session.dir, "captured.json"), "utf8");
        const captured = JSON.parse(capturedRaw);
        const applied = typeof applyCredentials === "function"
          ? await applyCredentials(captured, {
            sessionId: session.id,
            profileId: session.profileId,
          })
          : null;
        session.applied = true;
        session.phase = "success";
        session.profile = applied?.profile || null;
        session.profileId = applied?.profile?.id || session.profileId;
        session.credentialSummary = applied?.credentialSummary || null;
        phase = "success";
        const base = applied?.profile
          ? `凭据已更新（${applied.profile.label || applied.profile.id}）`
          : "凭据已更新";
        // 扫码只读到部分字段时如实提示，避免用户以为账号已经可以启动
        const missingFields = session.credentialSummary?.missingFields || [];
        message = missingFields.length
          ? `${base}，但缺少 ${missingFields.join(" / ")}，请先补齐凭据再启动`
          : base;
      } catch (error) {
        session.applied = true;
        session.phase = "failed";
        phase = "failed";
        message = `凭据写入失败：${String(error?.message || error).slice(0, 200)}`;
        await recordApplyFailure(error, message);
      }
    }

    if (session.exited && !TERMINAL_PHASES.has(phase)) {
      phase = "failed";
      message = message || "ego lite 已退出，扫码登录未完成";
    }

    if (session.canceled && phase !== "success") {
      phase = "canceled";
      message = "已取消扫码登录";
    }

    session.phase = phase;
    session.message = message;

    return {
      sessionId: session.id,
      phase,
      message,
      profileId: session.profileId,
      profile: session.profile,
      credentialSummary: session.credentialSummary || null,
      force: session.force,
      qrVersion,
      hasQr: Boolean(qrVersion),
      clip: state?.clip || null,
      viewport: state?.viewport || null,
      pageUrl: state?.pageUrl || null,
      startedAt: session.startedAt,
      elapsedMs: now() - session.startedAt,
      exitCode: session.exitCode,
      logTail: TERMINAL_PHASES.has(phase) && phase !== "success" ? await readLogTail() : "",
    };
  }

  async function readQr({ sessionId = null } = {}) {
    if (!session) return null;
    if (sessionId && sessionId !== session.id) return null;
    try {
      return await fsImpl.readFile(path.join(session.dir, "qr.png"));
    } catch {
      return null;
    }
  }

  async function cancel({ sessionId = null } = {}) {
    if (!session) {
      return { sessionId: null, phase: "idle", message: "没有进行中的扫码登录" };
    }
    if (sessionId && sessionId !== session.id) {
      return { sessionId: null, phase: "idle", message: "扫码登录会话已结束" };
    }
    await fsImpl.writeFile(path.join(session.dir, "cancel"), String(now()), "utf8").catch(() => {});
    session.phase = "canceled";
    session.message = "已取消扫码登录";
    session.canceled = true;
    session.active = false;
    try {
      session.child?.kill();
    } catch {
      // 进程可能已经退出
    }
    return await status({ sessionId: session.id }).catch(() => ({
      sessionId: session.id,
      phase: "canceled",
      message: "已取消扫码登录",
    }));
  }

  async function dispose() {
    if (!session) return;
    try {
      session.child?.kill();
    } catch {
      // 忽略
    }
    session.active = false;
  }

  return {
    start,
    status,
    readQr,
    cancel,
    dispose,
    get egoPath() {
      return egoPath;
    },
    get sessionId() {
      return session?.id || null;
    },
    get sessionDir() {
      return session?.dir || null;
    },
  };
}
