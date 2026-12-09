import { toNumber, hasObjectKeys, hasOwn } from "./garden-state-shared.mjs";
import { mergePlainObject } from "./garden-state-merge-base.mjs";

function mergeActInfo(baseAct = {}, updateAct = {}) {
  const out = { ...baseAct, ...updateAct };
  if (baseAct.ext || updateAct.ext) {
    out.ext = mergePlainObject(baseAct.ext, updateAct.ext);
    if (baseAct.ext?.cyclicStory || updateAct.ext?.cyclicStory) {
      out.ext.cyclicStory = mergePlainObject(baseAct.ext?.cyclicStory, updateAct.ext?.cyclicStory);
      if (hasOwn(updateAct.ext?.cyclicStory, "orderInfo")) {
        out.ext.cyclicStory.orderInfo = updateAct.ext?.cyclicStory?.orderInfo || {};
      } else if (hasOwn(baseAct.ext?.cyclicStory, "orderInfo")) {
        out.ext.cyclicStory.orderInfo = baseAct.ext?.cyclicStory?.orderInfo || {};
      }
    }
    if (baseAct.ext?.cyclicNote || updateAct.ext?.cyclicNote) {
      out.ext.cyclicNote = mergePlainObject(baseAct.ext?.cyclicNote, updateAct.ext?.cyclicNote);
      if (hasOwn(updateAct.ext?.cyclicNote, "taskList")) {
        out.ext.cyclicNote.taskList = updateAct.ext?.cyclicNote?.taskList || [];
      } else if (hasOwn(baseAct.ext?.cyclicNote, "taskList")) {
        out.ext.cyclicNote.taskList = baseAct.ext?.cyclicNote?.taskList || [];
      }
    }
  }
  return out;
}

function mergeActTaskRcdMap(baseMap = {}, updateMap = {}) {
  const out = { ...(baseMap || {}) };
  for (const [key, updateRecord] of Object.entries(updateMap || {})) {
    if (!updateRecord || typeof updateRecord !== "object") {
      // No verified task-record deletion marker exists. Keep an existing record
      // rather than treating a falsy sparse update as a deletion.
      if (!hasOwn(out, key)) out[key] = updateRecord;
      continue;
    }
    const baseRecord = out[key] && typeof out[key] === "object" ? out[key] : {};
    // setData updates only fields present in the response. progress/recvMap are
    // record fields, so an explicit field replaces that map as a whole.
    out[key] = { ...baseRecord, ...updateRecord };
  }
  return out;
}

export function mergeActTot(baseActTot = {}, updateActTot = {}) {
  const out = { ...baseActTot, ...updateActTot };
  if (baseActTot.map || updateActTot.map) {
    out.map = { ...(baseActTot.map || {}) };
    for (const [batchId, act] of Object.entries(updateActTot.map || {})) {
      out.map[batchId] = mergeActInfo(out.map[batchId] || {}, act);
    }
  }
  if (baseActTot.taskRcdMap || updateActTot.taskRcdMap) {
    out.taskRcdMap = mergeActTaskRcdMap(
      baseActTot.taskRcdMap || {},
      updateActTot.taskRcdMap || {},
    );
  }
  return out;
}

function hasPearlLabor(place) {
  return Boolean(place?.laborEndTime) && Number(place?.laborUid || 0) > 0;
}

function isSparsePearlIdlePlace(place) {
  if (!place || typeof place !== "object") return false;
  const laborUid = Number(place.laborUid || 0);
  return laborUid <= 0 && !place.laborEndTime;
}

function isExplicitEmptyPearlPlace(place) {
  if (!place || typeof place !== "object") return false;
  return toNumber(place.eventId, null) === 0
    && toNumber(place.everyMakeNum, null) === 0
    && toNumber(place.recvCnt, null) === 0
    && toNumber(place.surplusRecvNum, null) === 0;
}

function mergePearlPlace(basePlace = {}, updatePlace = {}) {
  const out = { ...(basePlace || {}), ...(updatePlace || {}) };
  if (hasPearlLabor(basePlace) && isSparsePearlIdlePlace(updatePlace) && !isExplicitEmptyPearlPlace(updatePlace)) {
    out.laborUid = basePlace.laborUid;
    out.laborEndTime = basePlace.laborEndTime;
    if (basePlace.everyMakeNum != null && out.everyMakeNum == null) out.everyMakeNum = basePlace.everyMakeNum;
    if (basePlace.eventId != null && out.eventId == null) out.eventId = basePlace.eventId;
  }
  return out;
}

function mergePearlPlaceMap(baseMap = {}, updateMap = {}) {
  const out = { ...(baseMap || {}) };
  for (const [placeId, place] of Object.entries(updateMap || {})) {
    out[placeId] = mergePearlPlace(out[placeId] || {}, place && typeof place === "object" ? place : {});
  }
  return out;
}

export function mergePearlTot(basePearlTot = {}, updatePearlTot = {}) {
  const out = { ...basePearlTot, ...updatePearlTot };

  if (basePearlTot.pearl || updatePearlTot.pearl) {
    out.pearl = {
      ...(basePearlTot.pearl || {}),
      ...(updatePearlTot.pearl || {}),
    };
  }

  if (basePearlTot.placeMap || updatePearlTot.placeMap) {
    out.placeMap = mergePearlPlaceMap(basePearlTot.placeMap || {}, updatePearlTot.placeMap || {});
  }

  for (const key of [
    "otherHireMap",
    "recommendMap",
    "recommendUserMap",
    "userMap",
    "userInfoMap",
    "playerMap",
    "hireUserMap",
    "laborMap",
    "laborUserMap",
  ]) {
    if (basePearlTot[key] || updatePearlTot[key]) {
      out[key] = {
        ...(basePearlTot[key] || {}),
        ...(updatePearlTot[key] || {}),
      };
    }
  }

  for (const key of ["recommendList", "drawList", "mHireLogList", "dHireLogList"]) {
    if (hasOwn(updatePearlTot, key)) {
      out[key] = updatePearlTot[key] || [];
    } else if (hasOwn(basePearlTot, key)) {
      out[key] = basePearlTot[key] || [];
    }
  }

  return out;
}

function mergeFlowerRackMap(baseMap = {}, updateMap = {}) {
  const out = { ...(baseMap || {}) };
  for (const [rackId, rack] of Object.entries(updateMap || {})) {
    out[rackId] = rack && typeof rack === "object" ? { ...rack } : rack;
  }
  return out;
}

export function mergeFlowerRackTot(baseRackTot = {}, updateRackTot = {}) {
  const out = { ...baseRackTot, ...updateRackTot };

  if (baseRackTot.flowerRackMap || updateRackTot.flowerRackMap) {
    out.flowerRackMap = mergeFlowerRackMap(baseRackTot.flowerRackMap || {}, updateRackTot.flowerRackMap || {});
  }

  if (baseRackTot.flowerRack || updateRackTot.flowerRack) {
    out.flowerRack = {
      ...(baseRackTot.flowerRack || {}),
      ...(updateRackTot.flowerRack || {}),
    };
    if (baseRackTot.flowerRack?.flowerRackMap || updateRackTot.flowerRack?.flowerRackMap) {
      out.flowerRack.flowerRackMap = mergeFlowerRackMap(
        baseRackTot.flowerRack?.flowerRackMap || {},
        updateRackTot.flowerRack?.flowerRackMap || {},
      );
    }
  }

  return out;
}

export function mergeFmlTot(baseFmlTot = {}, updateFmlTot = {}) {
  const out = { ...baseFmlTot, ...updateFmlTot };
  const baseFmlLand = baseFmlTot.fmlLand || {};
  const updateFmlLand = updateFmlTot.fmlLand || {};

  if (baseFmlTot.fmlLand || updateFmlTot.fmlLand) {
    out.fmlLand = {
      ...baseFmlLand,
      ...updateFmlLand,
    };

    if (baseFmlLand.landMap || updateFmlLand.landMap || updateFmlLand.chgLandMap) {
      out.fmlLand.landMap = {
        ...(baseFmlLand.landMap || {}),
        ...(updateFmlLand.landMap || {}),
        ...(updateFmlLand.chgLandMap || {}),
      };
    }
  }

  return out;
}

export function mergeShopCultivate(baseShop = {}, updateShop = {}) {
  const out = { ...baseShop, ...updateShop };

  if (baseShop.infoMap || updateShop.infoMap) {
    out.infoMap = hasOwn(updateShop, "infoMap")
      ? { ...(updateShop.infoMap || {}) }
      : { ...(baseShop.infoMap || {}) };
  }

  if (baseShop.bRecord || updateShop.bRecord) {
    if (hasOwn(updateShop, "infoMap") && hasOwn(updateShop, "bRecord")) {
      out.bRecord = { ...(updateShop.bRecord || {}) };
    } else if (hasOwn(updateShop, "bRecord")) {
      out.bRecord = {
        ...(baseShop.bRecord || {}),
        ...(updateShop.bRecord || {}),
      };
    } else {
      out.bRecord = { ...(baseShop.bRecord || {}) };
    }
  }

  return out;
}

export function mergeCultivateTot(baseCultivateTot = {}, updateCultivateTot = {}) {
  const out = {
    ...(baseCultivateTot || {}),
    ...(updateCultivateTot || {}),
  };

  if (baseCultivateTot.cultivateMap || updateCultivateTot.cultivateMap) {
    const baseMap = baseCultivateTot.cultivateMap || {};
    const updateMap = updateCultivateTot.cultivateMap || {};
    out.cultivateMap = hasObjectKeys(updateMap)
      ? {
          ...baseMap,
          ...Object.fromEntries(
            Object.entries(updateMap).map(([flowerId, item]) => [
              flowerId,
              {
                ...(baseMap[flowerId] || baseMap[Number(flowerId)] || {}),
                ...(item || {}),
              },
            ]),
          ),
        }
      : { ...baseMap };
  }

  return out;
}

export function mergeWaterwheel(baseWaterwheel = {}, updateWaterwheel = {}) {
  return {
    ...(baseWaterwheel || {}),
    ...(updateWaterwheel || {}),
  };
}

function mergeTaskCtrlState(baseState, updateState) {
  if (baseState && updateState && typeof baseState === "object" && typeof updateState === "object" && !Array.isArray(baseState) && !Array.isArray(updateState)) {
    return {
      ...baseState,
      ...updateState,
    };
  }
  return updateState;
}

function mergeTaskMapState(baseMap, updateMap) {
  if (!baseMap || typeof baseMap !== "object" || Array.isArray(baseMap)) return updateMap;
  if (!updateMap || typeof updateMap !== "object" || Array.isArray(updateMap)) return updateMap ?? baseMap;
  return { ...baseMap, ...updateMap };
}

function sameLocalDayValue(a, b) {
  const aMs = a ? Date.parse(a) : NaN;
  const bMs = b ? Date.parse(b) : NaN;
  if (!Number.isFinite(aMs) || !Number.isFinite(bMs)) return true;
  const da = new Date(aMs);
  const db = new Date(bMs);
  return da.getFullYear() === db.getFullYear()
    && da.getMonth() === db.getMonth()
    && da.getDate() === db.getDate();
}

// 每日任务（taskTot.dly）：progress/recvMap/boxes 是按天累积的映射，
// 部分响应只带差异，直接浅合并会丢掉已有进度；跨天刷新时必须整体替换。
function mergeTaskDlyState(baseState, updateState) {
  if (!baseState || typeof baseState !== "object" || Array.isArray(baseState)) return updateState;
  if (!updateState || typeof updateState !== "object" || Array.isArray(updateState)) return updateState ?? baseState;
  const out = { ...baseState, ...updateState };
  const sameDay = sameLocalDayValue(baseState.uTime, updateState.uTime);
  for (const key of ["progress", "recvMap", "boxes", "taskMap", "recordMap"]) {
    if (!hasOwn(updateState, key)) {
      if (hasOwn(baseState, key)) out[key] = baseState[key];
      continue;
    }
    out[key] = sameDay
      ? mergeTaskMapState(baseState[key], updateState[key])
      : updateState[key];
  }
  return out;
}

export function mergeTaskTot(baseTaskTot = {}, updateTaskTot = {}) {
  const out = {
    ...(baseTaskTot || {}),
    ...(updateTaskTot || {}),
  };

  for (const key of ["main", "task", "mainTask", "taskCtrl_main"]) {
    if (hasOwn(updateTaskTot, key)) {
      out[key] = mergeTaskCtrlState(baseTaskTot[key], updateTaskTot[key]);
    } else if (hasOwn(baseTaskTot, key)) {
      out[key] = baseTaskTot[key];
    }
  }

  if (hasOwn(updateTaskTot, "dly")) {
    out.dly = mergeTaskDlyState(baseTaskTot.dly, updateTaskTot.dly);
  } else if (hasOwn(baseTaskTot, "dly")) {
    out.dly = baseTaskTot.dly;
  }

  return out;
}

