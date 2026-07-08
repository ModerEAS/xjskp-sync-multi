import fs from "node:fs";
import {
  decodeConfigRows,
  findConfigTable,
} from "./flower-level-config.mjs";
import { getDefaultStaticConfigPath } from "./static-config-path.mjs";

export const CYCLIC_NOTE_IFACES = {
  enter: "gs.actCyclicNote.enter",
  recvTaskRwd: "gs.actCyclicNote.recvTaskRwd",
};
export const CYCLIC_NOTE_ACTIVITY_TYPE = 4002;
export const CYCLIC_NOTE_SCORE_ITEM_ID = 1107;
export const CYCLIC_NOTE_MAX_TASK_SLOTS = 3;

const DEFAULT_STATIC_CONFIG_PATH = getDefaultStaticConfigPath();
const CYCLIC_NOTE_CONFIG_CACHE = new Map();
const CYCLIC_NOTE_PHASE_ACTIVE = 2;

function toNumber(value, fallback = 0) {
  if (value == null || value === "") return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function toFiniteNumberOrNull(value) {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function getMapValue(map, key) {
  if (map instanceof Map) return map.get(key) ?? map.get(String(key)) ?? null;
  return map?.[key] ?? map?.[String(key)] ?? null;
}

function readOwnedPath(root, path) {
  let current = root;
  for (const segment of path) {
    if (!current || typeof current !== "object" || !Object.hasOwn(current, segment)) {
      return { exists: false, value: null };
    }
    current = current[segment];
  }
  return { exists: true, value: current };
}

function itemName(itemId, itemNameMap = {}) {
  if (!itemId) return `物品-${itemId}`;
  return itemNameMap[itemId] || itemNameMap[String(itemId)] || `物品-${itemId}`;
}

function normalizeRowMap(value) {
  if (value instanceof Map) {
    return new Map(
      [...value.entries()]
        .map(([key, row]) => {
          const normalizedKey = toFiniteNumberOrNull(key) ?? key;
          return [normalizedKey, row];
        }),
    );
  }

  if (Array.isArray(value)) {
    return new Map(
      value
        .map((row) => {
          const rowId = toFiniteNumberOrNull(row?.id);
          return rowId != null ? [rowId, row] : null;
        })
        .filter(Boolean),
    );
  }

  if (value && typeof value === "object") {
    return new Map(
      Object.entries(value).map(([key, row]) => {
        const rowId = toFiniteNumberOrNull(row?.id) ?? toFiniteNumberOrNull(key) ?? key;
        return [rowId, row];
      }),
    );
  }

  return new Map();
}

function normalizeItemNames(value) {
  if (value instanceof Map) {
    return Object.fromEntries([...value.entries()].map(([key, name]) => [String(key), name]));
  }
  if (Array.isArray(value)) {
    return Object.fromEntries(
      value
        .map((row) => {
          const itemId = toFiniteNumberOrNull(row?.id);
          return itemId != null && row?.name ? [String(itemId), row.name] : null;
        })
        .filter(Boolean),
    );
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, rowOrName]) => {
        if (rowOrName && typeof rowOrName === "object") {
          const itemId = toFiniteNumberOrNull(rowOrName.id) ?? toFiniteNumberOrNull(key) ?? key;
          return [String(itemId), rowOrName.name || `物品-${itemId}`];
        }
        return [String(key), rowOrName];
      }),
    );
  }
  return {};
}

function normalizeCyclicNoteConfig(config) {
  if (!config) {
    return {
      actCyclicNote: new Map(),
      taskType: new Map(),
      itemNames: {},
      sourcePath: null,
    };
  }

  if (config.actCyclicNote instanceof Map && config.taskType instanceof Map) {
    return {
      actCyclicNote: config.actCyclicNote,
      taskType: config.taskType,
      itemNames: normalizeItemNames(config.itemNames),
      sourcePath: config.sourcePath || null,
    };
  }

  return {
    actCyclicNote: normalizeRowMap(config.actCyclicNote || config.tasks || config.rows),
    taskType: normalizeRowMap(config.taskType || config.taskTypes),
    itemNames: normalizeItemNames(config.itemNames || config.items || config.cItem),
    sourcePath: config.sourcePath || null,
  };
}

export function loadCyclicNoteConfig(configPath = DEFAULT_STATIC_CONFIG_PATH) {
  const cacheKey = configPath;
  if (CYCLIC_NOTE_CONFIG_CACHE.has(cacheKey)) return CYCLIC_NOTE_CONFIG_CACHE.get(cacheKey);

  if (!fs.existsSync(configPath)) {
    const empty = normalizeCyclicNoteConfig({ sourcePath: configPath });
    CYCLIC_NOTE_CONFIG_CACHE.set(cacheKey, empty);
    return empty;
  }

  const raw = JSON.parse(fs.readFileSync(configPath, "utf8"));
  const actRows = decodeConfigRows(findConfigTable(raw, "c_actCyclicNote"), "c_actCyclicNote");
  const taskTypeRows = decodeConfigRows(findConfigTable(raw, "c_task_type"), "c_task_type");
  const itemRows = decodeConfigRows(findConfigTable(raw, "c_item"), "c_item");
  const loaded = normalizeCyclicNoteConfig({
    actCyclicNote: actRows,
    taskType: taskTypeRows,
    itemNames: itemRows,
    sourcePath: configPath,
  });
  CYCLIC_NOTE_CONFIG_CACHE.set(cacheKey, loaded);
  return loaded;
}

function safeLoadCyclicNoteConfig(options = {}) {
  if (Object.hasOwn(options, "cyclicNoteConfig")) {
    return normalizeCyclicNoteConfig(options.cyclicNoteConfig);
  }
  try {
    return loadCyclicNoteConfig(options.configPath || DEFAULT_STATIC_CONFIG_PATH);
  } catch {
    return normalizeCyclicNoteConfig();
  }
}

function safeLoadItemNameMap(options = {}, cyclicNoteConfig = normalizeCyclicNoteConfig()) {
  if (Object.hasOwn(options, "itemNameMap")) return normalizeItemNames(options.itemNameMap);
  return cyclicNoteConfig.itemNames || {};
}

function normalizePhase(act) {
  for (const value of [act?.phase, act?.d?.phase, act?.status, act?.d?.status]) {
    const normalized = toFiniteNumberOrNull(value);
    if (normalized != null) return normalized;
  }
  return "unknown";
}

function activityTypeValue(act) {
  return toFiniteNumberOrNull(act?.tmpType)
    ?? toFiniteNumberOrNull(act?.tmpId)
    ?? toFiniteNumberOrNull(act?.d?.tmpType)
    ?? toFiniteNumberOrNull(act?.d?.tmpId);
}

function activityBatchId(act) {
  return toFiniteNumberOrNull(act?.batchId) ?? toFiniteNumberOrNull(act?.d?.batchId);
}

function activityTmpId(act) {
  return toFiniteNumberOrNull(act?.tmpId)
    ?? toFiniteNumberOrNull(act?.tmpType)
    ?? toFiniteNumberOrNull(act?.d?.tmpId)
    ?? toFiniteNumberOrNull(act?.d?.tmpType);
}

function getActivities(syncValue) {
  const map = syncValue?.actTot?.map;
  if (!map || typeof map !== "object") return [];
  return Object.values(map)
    .filter((act) => act && typeof act === "object")
    .filter((act) => activityTypeValue(act) === CYCLIC_NOTE_ACTIVITY_TYPE);
}

function selectCurrentActivity(syncValue) {
  const activities = getActivities(syncValue);
  if (!activities.length) return { act: null, phase: "unknown", candidates: [] };
  const candidates = activities.map((act) => ({ act, phase: normalizePhase(act) }));
  const selected = candidates.find((candidate) => candidate.phase === CYCLIC_NOTE_PHASE_ACTIVE) || candidates[0];
  return {
    act: selected.act,
    phase: selected.phase,
    candidates,
  };
}

function getTaskList(act) {
  const direct = readOwnedPath(act, ["ext", "cyclicNote", "taskList"]);
  if (direct.exists && Array.isArray(direct.value)) {
    return {
      value: direct.value.slice(0, CYCLIC_NOTE_MAX_TASK_SLOTS),
      sourcePath: "ext.cyclicNote.taskList",
    };
  }
  const nested = readOwnedPath(act, ["d", "ext", "cyclicNote", "taskList"]);
  if (nested.exists && Array.isArray(nested.value)) {
    return {
      value: nested.value.slice(0, CYCLIC_NOTE_MAX_TASK_SLOTS),
      sourcePath: "d.ext.cyclicNote.taskList",
    };
  }
  return { value: [], sourcePath: null };
}

function getProgressMap(act) {
  for (const [path, sourcePath] of [
    [["ext", "cyclicNote", "progress"], "ext.cyclicNote.progress"],
    [["d", "ext", "cyclicNote", "progress"], "d.ext.cyclicNote.progress"],
    [["taskRcd", "progress"], "taskRcd.progress"],
    [["d", "taskRcd", "progress"], "d.taskRcd.progress"],
  ]) {
    const found = readOwnedPath(act, path);
    if (found.exists && found.value && typeof found.value === "object") {
      return { value: found.value, sourcePath };
    }
  }
  return { value: null, sourcePath: null };
}

function getRecvMap(act) {
  for (const [path, sourcePath] of [
    [["ext", "cyclicNote", "recvMap"], "ext.cyclicNote.recvMap"],
    [["d", "ext", "cyclicNote", "recvMap"], "d.ext.cyclicNote.recvMap"],
    [["taskRcd", "recvMap"], "taskRcd.recvMap"],
    [["d", "taskRcd", "recvMap"], "d.taskRcd.recvMap"],
  ]) {
    const found = readOwnedPath(act, path);
    if (found.exists && found.value && typeof found.value === "object") {
      return { value: found.value, sourcePath };
    }
  }
  return { value: null, sourcePath: null };
}

function renderTaskDesc(template, value) {
  if (!template) return "";
  return String(template).replaceAll("${value}", String(value ?? ""));
}

function normalizeRewardPairs(value) {
  if (!Array.isArray(value)) return [];
  if (Array.isArray(value[0])) return value;
  return [value];
}

function buildRewards(rewardValue, itemNameMap) {
  const rewards = normalizeRewardPairs(rewardValue)
    .map((entry) => {
      const itemId = toFiniteNumberOrNull(entry?.[0]);
      const count = toNumber(entry?.[1], 0);
      if (itemId == null) return null;
      return {
        itemId,
        name: itemName(itemId, itemNameMap),
        count,
      };
    })
    .filter(Boolean);
  return {
    rewards,
    rewardText: rewards.map((reward) => `${reward.name}x${reward.count}`).join("、"),
  };
}

function statusTextFor(status) {
  if (status === "canReceive") return "可领取";
  if (status === "received") return "已领取";
  if (status === "inProgress") return "进行中";
  if (status === "empty") return "空槽";
  return "状态未知";
}

function qualityFromTaskConfig(taskCfg) {
  const quality = toFiniteNumberOrNull(taskCfg?.color) ?? toFiniteNumberOrNull(taskCfg?.group);
  return {
    quality,
    qualityText: quality != null ? `${quality}星` : "",
  };
}

function buildTaskSlot(taskIdRaw, slotIndex, progressMap, recvMap, config, itemNameMap) {
  const taskId = toFiniteNumberOrNull(taskIdRaw);
  const taskCfg = taskId != null ? getMapValue(config.actCyclicNote, taskId) : null;
  if (!taskCfg) {
    return {
      slotIndex,
      taskId,
      status: "unknown",
      statusText: statusTextFor("unknown"),
      desc: "",
      quality: null,
      qualityText: "",
      type: null,
      current: taskId != null && progressMap ? toFiniteNumberOrNull(getMapValue(progressMap, taskId)) : null,
      target: null,
      displayProgress: null,
      progressText: "-",
      received: false,
      canReceive: false,
      rewards: [],
      rewardText: "",
    };
  }

  const current = progressMap ? toFiniteNumberOrNull(getMapValue(progressMap, taskId)) : null;
  const target = toFiniteNumberOrNull(taskCfg.value);
  const displayProgress = current != null && target != null ? Math.min(current, target) : current;
  const received = Boolean(recvMap && getMapValue(recvMap, taskId));
  const canReceive = !received && current != null && target != null && current >= target;
  let status = "inProgress";
  if (received) status = "received";
  else if (canReceive) status = "canReceive";
  const { rewards, rewardText } = buildRewards(taskCfg.reward, itemNameMap);
  const { quality, qualityText } = qualityFromTaskConfig(taskCfg);

  return {
    slotIndex,
    taskId,
    status,
    statusText: statusTextFor(status),
    quality,
    qualityText,
    type: toFiniteNumberOrNull(taskCfg.type),
    group: toFiniteNumberOrNull(taskCfg.group),
    color: toFiniteNumberOrNull(taskCfg.color),
    current,
    target,
    displayProgress,
    progressText: target != null
      ? `${displayProgress != null ? displayProgress : "-"}/${target}`
      : "-",
    received,
    canReceive,
    desc: renderTaskDesc(getMapValue(config.taskType, taskCfg.type)?.desc || "", taskCfg.value),
    rewards,
    rewardText,
  };
}

export function summarizeCyclicNoteStatus(syncValue, options = {}) {
  const config = safeLoadCyclicNoteConfig(options);
  const itemNameMap = safeLoadItemNameMap(options, config);
  const { act, phase, candidates } = selectCurrentActivity(syncValue);
  if (!act) {
    return {
      exists: false,
      active: false,
      phase: "unknown",
      reason: "unknown",
      reasonText: "活动ID不可用",
      batchId: null,
      tmpId: null,
      score: 0,
      scoreItemId: CYCLIC_NOTE_SCORE_ITEM_ID,
      scoreItemName: itemName(CYCLIC_NOTE_SCORE_ITEM_ID, itemNameMap),
      taskSlots: [],
      configSourcePath: config.sourcePath || null,
      activityCount: 0,
    };
  }

  const batchId = activityBatchId(act);
  const taskList = getTaskList(act);
  const progress = getProgressMap(act);
  const recvMap = getRecvMap(act);
  const taskSlots = taskList.value.map((taskId, index) => buildTaskSlot(
    taskId,
    index + 1,
    progress.value,
    recvMap.value,
    config,
    itemNameMap,
  ));
  const active = phase === CYCLIC_NOTE_PHASE_ACTIVE;
  const reason = phase === "unknown" ? "unknown" : active ? "active" : "inactive";

  const status = {
    exists: true,
    active,
    phase,
    reason,
    reasonText: reason === "active"
      ? "活动进行中"
      : reason === "inactive"
        ? `活动阶段 ${phase}`
        : "活动阶段未知",
    batchId,
    tmpId: activityTmpId(act),
    score: toNumber(act.score ?? act.d?.score, 0),
    scoreItemId: CYCLIC_NOTE_SCORE_ITEM_ID,
    scoreItemName: itemName(CYCLIC_NOTE_SCORE_ITEM_ID, itemNameMap),
    taskSlots,
    taskListSourcePath: taskList.sourcePath,
    progressSourcePath: progress.sourcePath,
    recvMapSourcePath: recvMap.sourcePath,
    configSourcePath: config.sourcePath || null,
    activityCount: candidates.length,
  };
  status.pendingReceiveActions = getAutoReceiveCyclicNoteActions(status);
  return status;
}

export function getAutoReceiveCyclicNoteActions(status) {
  if (!status?.active || status?.phase !== CYCLIC_NOTE_PHASE_ACTIVE) return [];
  if (!status?.batchId) return [];
  return (status.taskSlots || [])
    .filter((slot) => slot?.canReceive)
    .map((slot) => ({
      kind: "cyclicNote",
      iface: CYCLIC_NOTE_IFACES.recvTaskRwd,
      args: {
        batchId: status.batchId,
        taskId: slot.taskId,
      },
      batchId: status.batchId,
      taskId: slot.taskId,
      slotIndex: slot.slotIndex,
      scoreItemId: status.scoreItemId,
      rewardText: slot.rewardText,
      statusText: slot.statusText,
      reason: "cyclic-note-task-ready",
    }));
}
