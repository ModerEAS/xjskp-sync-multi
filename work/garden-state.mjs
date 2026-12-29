import { getFlowerLevelInfo, loadFlowerLevelConfig } from "./flower-level-config.mjs";
import {
  mergeNobleSessionFields,
} from "./experience-settlement.mjs";
import { toNumber, resolveNowMs, hasOwn } from "./garden-state-shared.mjs";
import { getUsrMergeUpdate, summarizeLand, getBag } from "./garden-state-items.mjs";
import { getPalaceOrderFlowerNeeds } from "./garden-state-palace.mjs";
import { mergeUsrTot, mergeUsrLandTot, mergeOrderFlowerTot, mergeOrderTeam, mergeOrderTeamTot, mergeOrderCustomerTot, mergeOrderPalaceTot, mergeFlowerArtTot } from "./garden-state-merge-base.mjs";
import { mergeActTot, mergePearlTot, mergeFlowerRackTot, mergeFmlTot, mergeShopCultivate, mergeCultivateTot, mergeWaterwheel, mergeTaskTot } from "./garden-state-merge-world.mjs";
import { parseExperienceSettlementEvidence, applyResolvedExperience } from "./garden-state-experience.mjs";
import { mergeShareTot } from "./share-quota.mjs";
export { ITEM_IDS, GARDEN_RESOURCE_DEFS } from "./garden-state-shared.mjs";
export { getItemCount, getGardenResourceStatus } from "./garden-state-items.mjs";
export { summarizeLand, getBag };
export { getWaterDropStatus, getWaterDropCount, setWaterDropCount, clampWaterDropCount, getDoubleGoldStatus } from "./garden-state-time-status.mjs";
export { getPalaceOrderFlowerNeeds };
export { parseExperienceSettlementEvidence };

export function mergeExperienceSync(base, update) {
  if (!update) return base;
  const out = mergeNobleSessionFields(base, update, { ...(base || {}) });
  if (hasOwn(update, "c_lvl")) out.c_lvl = update.c_lvl;
  return applyResolvedExperience(
    out,
    parseExperienceSettlementEvidence(base, update),
  );
}

export function mergeGameSync(base, update) {
  if (!update) return base;
  let out = mergeNobleSessionFields(base, update, { ...base, ...update });
  const experienceEvidence = parseExperienceSettlementEvidence(base, update);

  if (base?.$usrTot || update?.$usrTot || update?.itemAddChg || update?.oi) {
    out.$usrTot = mergeUsrTot(base?.$usrTot || {}, getUsrMergeUpdate(update));
    out = applyResolvedExperience(out, experienceEvidence);
  }

  if (base?.usrLandTot || update?.usrLandTot) {
    out.usrLandTot = mergeUsrLandTot(base?.usrLandTot || {}, update?.usrLandTot || {});
  }

  if (base?.orderFlowerTot || update?.orderFlowerTot) {
    out.orderFlowerTot = mergeOrderFlowerTot(base?.orderFlowerTot || {}, update?.orderFlowerTot || {});
  }

  if (base?.orderTeamTot || update?.orderTeamTot) {
    out.orderTeamTot = mergeOrderTeamTot(base?.orderTeamTot || {}, update?.orderTeamTot || {});
  }

  if (base?.orderCustomerTot || update?.orderCustomerTot) {
    out.orderCustomerTot = mergeOrderCustomerTot(base?.orderCustomerTot || {}, update?.orderCustomerTot || {});
  }

  if (base?.orderPalaceTot || update?.orderPalaceTot) {
    out.orderPalaceTot = mergeOrderPalaceTot(base?.orderPalaceTot || {}, update?.orderPalaceTot || {});
  }

  if (base?.flowerArtTot || update?.flowerArtTot) {
    out.flowerArtTot = mergeFlowerArtTot(base?.flowerArtTot || {}, update?.flowerArtTot || {});
  }

  if (base?.actTot || update?.actTot) {
    out.actTot = mergeActTot(base?.actTot || {}, update?.actTot || {});
  }

  if (base?.pearlTot || update?.pearlTot) {
    out.pearlTot = mergePearlTot(base?.pearlTot || {}, update?.pearlTot || {});
  }

  if (base?.flowerRackTot || update?.flowerRackTot) {
    out.flowerRackTot = mergeFlowerRackTot(base?.flowerRackTot || {}, update?.flowerRackTot || {});
  }

  if (base?.fmlTot || update?.fmlTot) {
    out.fmlTot = mergeFmlTot(base?.fmlTot || {}, update?.fmlTot || {});
  }

  if (base?.shopCultivate || update?.shopCultivate) {
    out.shopCultivate = mergeShopCultivate(base?.shopCultivate || {}, update?.shopCultivate || {});
  }

  if (base?.cultivateTot || update?.cultivateTot) {
    out.cultivateTot = mergeCultivateTot(base?.cultivateTot || {}, update?.cultivateTot || {});
  }

  if (base?.videoDouble || update?.videoDouble) {
    out.videoDouble = {
      ...(base?.videoDouble || {}),
      ...(update?.videoDouble || {}),
    };
  }

  // shareTot 是「按 shareId 的稀疏记录表」：部分/空回包不能整段覆盖旧表（额度回退见 2026-12-30 回归）。
  if (base?.shareTot || update?.shareTot) {
    out.shareTot = mergeShareTot(base?.shareTot, update?.shareTot);
  }

  if (base?.waterwheel || update?.waterwheel) {
    out.waterwheel = mergeWaterwheel(base?.waterwheel || {}, update?.waterwheel || {});
  }

  if (base?.taskTot || update?.taskTot) {
    out.taskTot = mergeTaskTot(base?.taskTot || {}, update?.taskTot || {});
  }

  if (base?.$taskTot || update?.$taskTot) {
    out.$taskTot = mergeTaskTot(base?.$taskTot || {}, update?.$taskTot || {});
  }

  if (base?.mainTaskTot || update?.mainTaskTot) {
    out.mainTaskTot = mergeTaskTot(base?.mainTaskTot || {}, update?.mainTaskTot || {});
  }

  if (base?.$mainTaskTot || update?.$mainTaskTot) {
    out.$mainTaskTot = mergeTaskTot(base?.$mainTaskTot || {}, update?.$mainTaskTot || {});
  }

  return out;
}

export function removeCustomerOrder(sync, npcId) {
  if (!sync || npcId == null) return sync;
  const key = String(npcId);
  let out = sync;

  if (sync.orderCustomerTot?.orderCustomer?.orderMap) {
    const orderMap = { ...sync.orderCustomerTot.orderCustomer.orderMap };
    delete orderMap[key];
    out = {
      ...out,
      orderCustomerTot: {
        ...out.orderCustomerTot,
        orderCustomer: {
          ...out.orderCustomerTot.orderCustomer,
          orderMap,
        },
      },
    };
  }

  if (sync.orderCustomer?.orderMap) {
    const orderMap = { ...sync.orderCustomer.orderMap };
    delete orderMap[key];
    out = {
      ...out,
      orderCustomer: {
        ...out.orderCustomer,
        orderMap,
      },
    };
  }

  return out;
}

export function summarizePlantCandidates(sync) {
  const cultivateMap = sync?.cultivateTot?.cultivateMap || {};
  const bag = getBag(sync);
  const palaceNeeds = getPalaceOrderFlowerNeeds(sync);
  return Object.entries(cultivateMap)
    .map(([flowerId, item]) => {
      const resolvedFlowerId = Number(item?.flowerId || flowerId);
      const count = toNumber(bag[item?.flowerId] ?? bag[String(item?.flowerId)] ?? bag[flowerId]);
      const palaceNeed = palaceNeeds.get(resolvedFlowerId);
      return {
        flowerId: resolvedFlowerId,
        lvl: item?.lvl,
        cTime: item?.cTime || null,
        count,
        palaceOrderNeed: palaceNeed?.need || 0,
        palaceOrderHave: palaceNeed?.have ?? count,
        palaceOrderMissing: palaceNeed?.missing || 0,
        plantPriorityReason: palaceNeed?.missing > 0 ? "palace-order-shortage" : "inventory-low",
      };
    })
    .filter((item) => item.flowerId && item.lvl >= 2)
    .sort((a, b) => {
      const palaceRank = Number(b.palaceOrderMissing > 0) - Number(a.palaceOrderMissing > 0);
      return palaceRank
        || b.palaceOrderMissing - a.palaceOrderMissing
        || a.count - b.count
        || a.flowerId - b.flowerId;
    });
}

export function getFlowerInventory(sync, flowerLevelConfig = loadFlowerLevelConfig()) {
  const bag = getBag(sync);
  const cultivateMap = sync?.cultivateTot?.cultivateMap || {};
  const land = summarizeLand(sync);
  const flowerIds = new Set();
  for (const id of Object.keys(cultivateMap)) flowerIds.add(Number(id));
  for (const row of land.rows) {
    if (row.flowerId) flowerIds.add(Number(row.flowerId));
  }
  for (const id of Object.keys(bag)) {
    const n = Number(id);
    if (n >= 23000 && n < 24000) flowerIds.add(n);
  }
  return [...flowerIds]
    .filter(Boolean)
    .map((flowerId) => {
      const cultivate = cultivateMap[flowerId] || cultivateMap[String(flowerId)] || {};
      const plantedCount = land.rows.filter((row) => row.flowerId === flowerId && !row.empty).length;
      const hasCultivateLevel = cultivate.lvl != null && cultivate.lvl !== "";
      const maturity = hasCultivateLevel
        ? getFlowerLevelInfo(flowerId, cultivate.lvl, flowerLevelConfig, cultivate)
        : {
            seconds: null,
            rawCd: null,
            timeStep: null,
            source: "missing",
            advanceHarvestIntervalReductionSeconds: 0,
            advanceEffects: {},
            advanceSlots: [],
          };
      return {
        flowerId,
        count: toNumber(bag[flowerId] ?? bag[String(flowerId)]),
        lvl: cultivate.lvl ?? "",
        plantedCount,
        cTime: cultivate.cTime || "",
        maturitySeconds: maturity.seconds,
        maturityRawCd: maturity.rawCd,
        maturityTimeStep: maturity.timeStep,
        maturitySource: maturity.source,
        advanceHarvestIntervalReductionSeconds: maturity.advanceHarvestIntervalReductionSeconds ?? 0,
        advanceEffects: maturity.advanceEffects || {},
        advanceSlots: maturity.advanceSlots || [],
      };
    })
    .sort((a, b) => a.count - b.count || a.flowerId - b.flowerId);
}

export function getCultivatedFlowerInventory(sync, flowerLevelConfig = loadFlowerLevelConfig()) {
  return getFlowerInventory(sync, flowerLevelConfig)
    .filter((item) => item.flowerId)
    .filter((item) => toNumber(item.lvl) > 1)
    .sort((a, b) => a.count - b.count || a.flowerId - b.flowerId);
}

export function getState(syncValue, nowMs = Date.now()) {
  const resolvedNowMs = resolveNowMs(nowMs);
  const land = summarizeLand(syncValue, resolvedNowMs);
  const candidates = summarizePlantCandidates(syncValue);
  const recommendation = {
    harvestLandIds: land.mature.map((item) => item.landId),
    emptyLandIds: land.empty,
    plantFlower: candidates[0] || null,
    candidateTop5: candidates.slice(0, 5),
  };
  return { land, candidates, recommendation };
}
