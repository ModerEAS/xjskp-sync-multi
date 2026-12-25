import { getFlowerAdvanceSkillExt } from "./flower-level-config.mjs";

import { EXPERIENCE_ITEM_ID, ORDER_EXPERIENCE_SKILL_TYPE, toFiniteNumber, toPositiveInteger, unknown, known, parseTimeMs, sameLocalDay } from "./experience-settlement-common.mjs";
import { getNobleExperienceAdd, hasKnownNobleState } from "./experience-settlement-noble.mjs";

export function getCultivate(syncValue, flowerId) {
  return syncValue?.cultivateTot?.cultivateMap?.[flowerId]
    ?? syncValue?.cultivateTot?.cultivateMap?.[String(flowerId)]
    ?? null;
}

export function getFlowerSkillValue(syncValue, flowerId, config) {
  const cultivate = getCultivate(syncValue, flowerId);
  if (!cultivate) return 0;
  const skill = getFlowerAdvanceSkillExt(cultivate, {
    flowerAdvanceSkillById: config.flowerAdvanceSkillById,
  });
  return Math.max(0, toFiniteNumber(skill.effects?.[ORDER_EXPERIENCE_SKILL_TYPE], 0));
}

function normalizeFlowerRequirements(flowers) {
  if (!Array.isArray(flowers)) return [];
  return flowers
    .map((entry) => {
      if (Array.isArray(entry)) {
        return {
          flowerId: toPositiveInteger(entry[0]),
          count: toPositiveInteger(entry[1]),
        };
      }
      if (entry && typeof entry === "object") {
        return {
          flowerId: toPositiveInteger(entry.flowerId ?? entry.itemId ?? entry.id),
          count: toPositiveInteger(entry.num ?? entry.count ?? entry.need),
        };
      }
      return null;
    })
    .filter((entry) => entry?.flowerId && entry?.count);
}

function getOrderFlowerRoot(syncValue) {
  return syncValue?.orderFlowerTot?.orderFlower
    ?? syncValue?.orderFlower
    ?? null;
}

function findOrdinaryResidentOrder(syncValue, boxId) {
  const orderMap = getOrderFlowerRoot(syncValue)?.orderMap;
  if (!orderMap || boxId == null) return null;
  if (Array.isArray(orderMap)) {
    return orderMap.find((row, index) => (
      Number(row?.boxId ?? row?.box ?? row?.id ?? index) === Number(boxId)
    )) || null;
  }
  return orderMap[boxId] ?? orderMap[String(boxId)] ?? null;
}

function calOrderExp(base, skill, noble) {
  return Math.max(Math.round(base * skill * 1.68 / (1 + noble)), 1);
}

function calOrderFlowerExp(base, skill, noble) {
  return Math.max(Math.round(base * skill / (1 + noble)), 1);
}

export const UNKNOWN_FLOWER_EXP_FACTOR_DEFAULT = 2;

function getUnknownFlowerExpFactor() {
  const raw = Number(process.env.RESIDENT_ORDER_UNKNOWN_FLOWER_EXP_FACTOR);
  if (!Number.isFinite(raw) || raw < 1) return UNKNOWN_FLOWER_EXP_FACTOR_DEFAULT;
  return raw;
}

/**
 * Upper bound for a flower whose `c_flower` row is not in the local package.
 * The bound is derived from shipped data (max experience of already-known
 * flowers of the same `c_item` colour grade) times a safety factor, so the
 * result can only make the experience guard more cautious, never less.
 */
function getUnknownFlowerExpCeiling(flowerId, config) {
  const color = config?.itemColorById?.get(flowerId) ?? null;
  const byColor = color == null ? null : (config?.flowerExpCeilingByColor?.get(color) ?? null);
  // `toFiniteNumber(null)` is 0, which would silently beat the global fallback,
  // so test the colour ceiling explicitly before falling back.
  const colorCeiling = Number.isFinite(byColor) && byColor > 0 ? byColor : null;
  const globalCeiling = Number.isFinite(config?.maxFlowerExperience) && config.maxFlowerExperience > 0
    ? config.maxFlowerExperience
    : null;
  const base = colorCeiling ?? globalCeiling;
  if (base == null) {
    return { ceiling: null, basis: "no-known-flower-experience", color, baseExp: null };
  }
  return {
    ceiling: Math.round(base * getUnknownFlowerExpFactor()),
    basis: colorCeiling == null ? "global-max-flower-experience" : `color-${color}-max-flower-experience`,
    color,
    baseExp: base,
  };
}

export function estimateResidentOrder(iface, arg, syncValue, config, nowMs) {
  const orderRoot = getOrderFlowerRoot(syncValue);
  const flowerSkillApplied = true;
  const order = iface === "gs.orderFlower.finishOrder"
    ? findOrdinaryResidentOrder(syncValue, arg?.boxId)
    : iface === "gs.orderFlower.finishSatinOrder"
      ? orderRoot?.orderSatin
      : orderRoot?.orderDecorate;
  const requirements = normalizeFlowerRequirements(order?.flowers);
  if (!order || !requirements.length) {
    return unknown("resident-order-missing", { iface, boxId: arg?.boxId ?? null });
  }
  const nobleAdd = getNobleExperienceAdd(syncValue, config, nowMs);
  let minSubtotal = 0;
  let maxSubtotal = 0;
  const rows = [];
  const unknownFlowers = [];
  for (const requirement of requirements) {
    const flower = config.flowers.get(requirement.flowerId);
    const baseExp = toFiniteNumber(flower?.experience, null);
    const skillValue = getFlowerSkillValue(syncValue, requirement.flowerId, config);
    if (baseExp == null) {
      const bound = getUnknownFlowerExpCeiling(requirement.flowerId, config);
      if (bound.ceiling == null) {
        return unknown("resident-order-flower-config-missing", {
          iface,
          flowerId: requirement.flowerId,
        });
      }
      maxSubtotal += bound.ceiling * requirement.count;
      unknownFlowers.push({
        flowerId: requirement.flowerId,
        count: requirement.count,
        ...bound,
      });
      rows.push({
        flowerId: requirement.flowerId,
        count: requirement.count,
        baseExp: null,
        skillValue,
        skillExp: 0,
        expCeiling: bound.ceiling,
        expCeilingBasis: bound.basis,
        experienceEstimated: true,
      });
      continue;
    }
    const skillExp = flowerSkillApplied && skillValue > 0
      ? calOrderFlowerExp(baseExp, skillValue, nobleAdd)
      : 0;
    const contribution = (baseExp + skillExp) * requirement.count;
    minSubtotal += contribution;
    maxSubtotal += contribution;
    rows.push({
      flowerId: requirement.flowerId,
      count: requirement.count,
      baseExp,
      skillValue,
      skillExp,
      experienceEstimated: false,
    });
  }
  const minExp = Math.round(minSubtotal * (1 + nobleAdd));
  const maxExp = Math.round(maxSubtotal * (1 + nobleAdd));
  const partial = unknownFlowers.length > 0;
  return {
    known: true,
    minExp,
    maxExp,
    source: partial ? "resident-order-config-partial" : "resident-order-config",
    details: {
      iface,
      nobleAdd,
      flowerSkillApplied,
      rows,
      unknownFlowers,
      unknownFlowerCount: unknownFlowers.length,
      ...(partial
        ? {
            basis: "same-grade-known-flower-experience-ceiling",
            factor: getUnknownFlowerExpFactor(),
          }
        : {}),
    },
  };
}

function findCustomerOrder(syncValue, npcId) {
  const orderMap = syncValue?.orderCustomerTot?.orderCustomer?.orderMap
    ?? syncValue?.orderCustomer?.orderMap
    ?? null;
  if (!orderMap) return null;
  if (Array.isArray(orderMap)) {
    return orderMap.find((row, index) => (
      Number(row?.npcId ?? row?.id ?? index) === Number(npcId)
    )) || null;
  }
  return orderMap[npcId] ?? orderMap[String(npcId)] ?? null;
}

export function estimateCustomerOrder(arg, syncValue, config, nowMs) {
  const order = findCustomerOrder(syncValue, arg?.npcId);
  const artId = toPositiveInteger(order?.artId);
  const quantity = toPositiveInteger(order?.num, 1);
  const art = config.flowerArts.get(artId);
  const baseExp = toFiniteNumber(art?.experiencePrice, null);
  const priceKnown = art?.experiencePriceKnown ?? baseExp != null;
  if (!order || !artId || baseExp == null || !quantity || priceKnown !== true) {
    return unknown("customer-order-config-missing", {
      npcId: arg?.npcId ?? null,
      artId: artId ?? null,
    });
  }
  if (!hasKnownNobleState(syncValue)) {
    return unknown("customer-order-noble-state-unknown", {
      npcId: arg?.npcId ?? null,
      artId,
    });
  }
  const nobleAdd = getNobleExperienceAdd(syncValue, config, nowMs);
  let skillValue = 0;
  let skillExp = 0;
  const skillRows = [];
  for (const flowerId of art.flowerIds || []) {
    const flower = config.flowers.get(flowerId);
    const flowerBaseExp = toFiniteNumber(flower?.experience, null);
    if (flowerBaseExp == null) {
      return unknown("customer-order-flower-config-missing", {
        npcId: arg?.npcId ?? null,
        artId,
        flowerId,
      });
    }
    const flowerSkillValue = getFlowerSkillValue(syncValue, flowerId, config);
    const flowerSkillExp = flowerSkillValue > 0
      ? calOrderExp(flowerBaseExp, flowerSkillValue, nobleAdd)
      : 0;
    skillValue += flowerSkillValue;
    skillExp += flowerSkillExp;
    skillRows.push({
      flowerId,
      baseExp: flowerBaseExp,
      skillValue: flowerSkillValue,
      skillType: ORDER_EXPERIENCE_SKILL_TYPE,
      skillExp: flowerSkillExp,
    });
  }
  const total = Math.round((baseExp + skillExp) * quantity * (1 + nobleAdd));
  return known(total, "customer-order-config", {
    npcId: arg?.npcId ?? null,
    artId,
    quantity,
    cPriceItemId: EXPERIENCE_ITEM_ID,
    baseExp,
    skillValue,
    skillExp,
    skillRows,
    nobleAdd,
  });
}

function findPalaceOrder(syncValue, arg = {}) {
  const root = syncValue?.orderPalaceTot?.orderPalace
    ?? syncValue?.orderPalace
    ?? null;
  if (
    root
    && typeof root === "object"
    && (root.flowerId != null || root.flwId != null || root.itemId != null)
  ) {
    return root;
  }
  const orderMap = root?.orderMap ?? root;
  if (!orderMap || typeof orderMap !== "object") return null;
  const requestedId = arg.orderId ?? arg.id ?? null;
  if (requestedId != null) {
    return orderMap[requestedId] ?? orderMap[String(requestedId)] ?? null;
  }
  const rows = Array.isArray(orderMap) ? orderMap : Object.values(orderMap);
  return rows.find((row) => row && row.isFinish !== true && row.finished !== true) || null;
}

function getPalaceSuitExperienceAdd(syncValue, config, nowMs) {
  const suit = config?.fashionSuits?.get(10040);
  if (
    !suit
    || !suit.unitIds?.length
    || !suit.triggerAttributeId
    || !suit.triggerLimit
    || suit.experienceAdd == null
  ) {
    return { known: false, value: null, reason: "palace-suit-config-missing" };
  }
  const fashionTot = syncValue?.fashionTot;
  const unitMap = fashionTot?.fashionUnitMap;
  if (!unitMap || typeof unitMap !== "object") {
    return { known: false, value: null, reason: "palace-fashion-unit-state-missing" };
  }
  const isFull = suit.unitIds.every((unitId) => {
    const unit = unitMap[unitId] ?? unitMap[String(unitId)] ?? null;
    return Boolean(
      unit
      && (
        unit.unlocked === true
        || unit.unlocked === 1
        || unit.cTime
      )
    );
  });
  if (!isFull) {
    return { known: true, value: 0, reason: "palace-suit-incomplete" };
  }

  const fashion = fashionTot?.fashionMap?.[10040]
    ?? fashionTot?.fashionMap?.["10040"]
    ?? {};
  const trigger = fashion?.triggerRcd?.[suit.triggerAttributeId]
    ?? fashion?.triggerRcd?.[String(suit.triggerAttributeId)]
    ?? {};
  let triggerCount = toFiniteNumber(trigger?.count, trigger?.count == null ? 0 : null);
  if (triggerCount == null) {
    return { known: false, value: null, reason: "palace-suit-trigger-count-invalid" };
  }
  if (trigger?.ltTime) {
    const triggerTimeMs = parseTimeMs(trigger.ltTime);
    if (triggerTimeMs == null) {
      return { known: false, value: null, reason: "palace-suit-trigger-time-invalid" };
    }
    if (!sameLocalDay(triggerTimeMs, nowMs)) triggerCount = 0;
  }
  return {
    known: true,
    value: triggerCount < suit.triggerLimit ? suit.experienceAdd : 0,
    reason: triggerCount < suit.triggerLimit
      ? "palace-suit-daily-bonus-available"
      : "palace-suit-daily-bonus-used",
  };
}

export function estimatePalaceOrder(arg, syncValue, config, nowMs) {
  const order = findPalaceOrder(syncValue, arg);
  const flowerId = toPositiveInteger(order?.flowerId ?? order?.flwId ?? order?.itemId);
  const quantity = toPositiveInteger(
    order?.num ?? order?.need ?? order?.needNum ?? order?.flowerNum,
  );
  const flower = config.flowers.get(flowerId);
  const baseExp = toFiniteNumber(flower?.experience, null);
  const suit = getPalaceSuitExperienceAdd(syncValue, config, nowMs);
  if (!order || !flowerId || !quantity || baseExp == null || !suit.known) {
    return unknown("palace-order-state-unknown", {
      flowerId: flowerId ?? null,
      quantity: quantity ?? null,
      suitKnown: suit.known,
      suitReason: suit.reason,
    });
  }
  const nobleAdd = getNobleExperienceAdd(syncValue, config, nowMs);
  const skillValue = getFlowerSkillValue(syncValue, flowerId, config);
  const baseTotalExp = Math.round(baseExp * quantity);
  const total = Math.round(
    baseTotalExp * (1 + nobleAdd + skillValue + suit.value),
  );
  return known(total, "palace-order-config", {
    flowerId,
    quantity,
    baseExp,
    baseTotalExp,
    skillValue,
    nobleAdd,
    suitExpAdd: suit.value,
    suitReason: suit.reason,
  });
}
