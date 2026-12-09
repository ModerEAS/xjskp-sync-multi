import fs from "node:fs";
import path from "node:path";

export const FLOWER_ART_FIRST_SHARE_IFACE = "gs.usr.share";

export const FLOWER_ART_FIRST_SHARE_ID = 6;

export const FLOWER_ART_FIRST_SHARE_SETTING_KEY = "claimFlowerArtFirstShareReward";

export const FLOWER_ART_FIRST_SHARE_DAILY_LIMIT = 5;

export const FLOWER_ART_FIRST_SHARE_MAX_PER_ROUND = 1;

export const FLOWER_ART_FIRST_SHARE_STATE_VERSION = 1;

export const MAX_KEPT_ATTEMPTS = 500;

export const PROFILE_ID_PATTERN = /^[A-Za-z0-9._-]+$/;

export const LEDGER_HOLDER_PATHS = [
  ["flowerArtTot", "flowerArt"],
  ["flowerArtTot"],
  ["flowerArt"],
];

/** 首次制作花艺品分享奖励的中文人话提醒（阶段三：控制台/日志提示） */
export function buildFlowerArtFirstShareRewardReminder(artName) {
  if (artName == null || artName === "") return null;
  return "刚做出新的花艺品「" + String(artName) + "」：游戏里会弹"
    + "「分享/看视频领 元宝5 + 水滴5 + 金币1000」，关掉就没了；"
    + "协议层只能按 artId 补一次，想拿请手动点一下。";
}

export function finiteArtId(value) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

export function localDayKey(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (!date || Number.isNaN(date.getTime())) return null;
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return date.getFullYear() + "-" + month + "-" + day;
}

/**
 * 状态文件路径：默认 runtime/system/flower-art-share/<profileId>.json
 * （与 level-up-share-rewards / experience-guards 同构）。
 */
export function resolveFlowerArtFirstShareRewardStatePath({ statePath, settingsPath, profileId } = {}) {
  if (statePath) return path.resolve(String(statePath));
  if (!settingsPath) return null;
  const normalizedProfileId = String(profileId || "default").trim();
  if (!normalizedProfileId || !PROFILE_ID_PATTERN.test(normalizedProfileId)) {
    throw new TypeError("Invalid flower art first share reward profile id");
  }
  const runtimeDir = path.dirname(path.dirname(path.resolve(String(settingsPath))));
  return path.join(runtimeDir, "system", "flower-art-share", normalizedProfileId + ".json");
}

export function createEmptyFlowerArtFirstShareRewardState(profileId = null) {
  return {
    version: FLOWER_ART_FIRST_SHARE_STATE_VERSION,
    profileId: profileId ? String(profileId) : null,
    // 崩溃恢复：发请求前写入，请求结束后清空。非 null 表示「这条 artId 结果未知」。
    pending: null,
    attempts: [],
    updatedAt: null,
  };
}

export function normalizeAttemptEntry(entry) {
  if (!entry || typeof entry !== "object") return null;
  const artId = finiteArtId(entry.artId);
  if (artId == null) return null;
  return {
    artId,
    at: typeof entry.at === "string" && entry.at ? entry.at : null,
    awarded: entry.awarded === true,
    error: typeof entry.error === "string" && entry.error ? entry.error : null,
  };
}

export function normalizePending(entry) {
  if (!entry || typeof entry !== "object") return null;
  const artId = finiteArtId(entry.artId);
  if (artId == null) return null;
  return { artId, at: typeof entry.at === "string" && entry.at ? entry.at : null };
}

export function normalizeFlowerArtFirstShareRewardState(raw, { profileId = null } = {}) {
  const state = createEmptyFlowerArtFirstShareRewardState(profileId);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return state;
  state.pending = normalizePending(raw.pending);
  if (Array.isArray(raw.attempts)) {
    state.attempts = raw.attempts.map(normalizeAttemptEntry).filter(Boolean).slice(-MAX_KEPT_ATTEMPTS);
  }
  state.updatedAt = typeof raw.updatedAt === "string" ? raw.updatedAt : null;
  return state;
}

export function loadFlowerArtFirstShareRewardState({ fileSystem = fs, statePath, profileId = null } = {}) {
  const empty = createEmptyFlowerArtFirstShareRewardState(profileId);
  if (!statePath) return { state: empty, corrupted: false };
  try {
    const raw = fileSystem.readFileSync(statePath, "utf8");
    return {
      state: normalizeFlowerArtFirstShareRewardState(JSON.parse(raw), { profileId }),
      corrupted: false,
    };
  } catch (error) {
    if (error?.code === "ENOENT") return { state: empty, corrupted: false };
    return { state: empty, corrupted: true };
  }
}

export function atomicWriteJsonSync(fileSystem, filePath, value) {
  const text = JSON.stringify(value, null, 2) + "\n";
  const temporaryPath = filePath + "." + process.pid + "." + Date.now() + "."
    + Math.random().toString(16).slice(2) + ".tmp";
  fileSystem.mkdirSync(path.dirname(filePath), { recursive: true });
  try {
    fileSystem.writeFileSync(temporaryPath, text, "utf8");
    fileSystem.renameSync(temporaryPath, filePath);
  } finally {
    try {
      fileSystem.rmSync(temporaryPath, { force: true });
    } catch {
      // 临时文件清理失败不影响主流程
    }
  }
}

export function saveFlowerArtFirstShareRewardState({ fileSystem = fs, statePath, state } = {}) {
  if (!statePath) return false;
  atomicWriteJsonSync(fileSystem, statePath, state);
  return true;
}

/** 落盘 + 失败只告警（不抛）：调用方需要自己判断「是否允许继续发请求」。 */
export function trySaveState({ fileSystem, statePath, state, warn }) {
  if (!statePath) return true;
  try {
    saveFlowerArtFirstShareRewardState({ fileSystem, statePath, state });
    return true;
  } catch (error) {
    warn({
      step: "flowerArtFirstShareRewardStateWriteFailed",
      statePath,
      message: String(error?.message || error),
    });
    return false;
  }
}
