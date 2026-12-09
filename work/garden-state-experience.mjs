import { ITEM_IDS, hasOwn } from "./garden-state-shared.mjs";

function getUsrPayloadData(usrTot = {}) {
  return usrTot.data || usrTot.usr || {};
}

function finiteEvidenceNumber(value) {
  if (value == null || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function firstFiniteField(value, keys) {
  for (const key of keys) {
    if (!hasOwn(value, key)) continue;
    const number = finiteEvidenceNumber(value[key]);
    if (number != null) return number;
  }
  return null;
}

function addExperienceCandidate(candidates, source, value, invalidSources) {
  if (value == null || value === "") return;
  const number = finiteEvidenceNumber(value);
  if (number == null) {
    invalidSources.push(source);
    return;
  }
  candidates.push({ source, value: number });
}

function resolveDisplayExperienceDelta(updateUsr, invalidSources) {
  const experienceItemKey = String(ITEM_IDS.EXPERIENCE);
  const deltaCandidates = [];
  const itemAddChg = updateUsr?.itemAddChg || {};

  const directItemMap = itemAddChg.itemMap;
  let directItemDelta = null;
  if (directItemMap && hasOwn(directItemMap, experienceItemKey)) {
    addExperienceCandidate(
      deltaCandidates,
      `$usrTot.itemAddChg.itemMap[${experienceItemKey}]`,
      directItemMap[experienceItemKey],
      invalidSources,
    );
    directItemDelta = finiteEvidenceNumber(directItemMap[experienceItemKey]);
  }

  let recordDelta = null;
  let recordFound = false;
  for (const [index, record] of (itemAddChg.itemAddRcdList || []).entries()) {
    const itemMap = record?.itemMap;
    if (!itemMap || !hasOwn(itemMap, experienceItemKey)) continue;
    const value = finiteEvidenceNumber(itemMap[experienceItemKey]);
    addExperienceCandidate(
      deltaCandidates,
      `$usrTot.itemAddChg.itemAddRcdList[${index}].itemMap[${experienceItemKey}]`,
      itemMap[experienceItemKey],
      invalidSources,
    );
    if (value == null) continue;
    recordFound = true;
    recordDelta = (recordDelta ?? 0) + value;
  }

  let conflictReason = null;
  let itemAddDelta = directItemDelta;
  if (recordFound) {
    if (directItemDelta != null && directItemDelta !== recordDelta) {
      conflictReason = "item-add-summary-mismatch";
    }
    itemAddDelta = directItemDelta ?? recordDelta;
  }

  const oi = updateUsr?.oi || {};
  let incomingDelta = null;
  if (oi.bi && hasOwn(oi.bi, experienceItemKey)) {
    addExperienceCandidate(
      deltaCandidates,
      `$usrTot.oi.bi[${experienceItemKey}]`,
      oi.bi[experienceItemKey],
      invalidSources,
    );
    incomingDelta = finiteEvidenceNumber(oi.bi[experienceItemKey]);
  }

  let outgoingDelta = null;
  if (oi.bo && hasOwn(oi.bo, experienceItemKey)) {
    const outgoing = finiteEvidenceNumber(oi.bo[experienceItemKey]);
    addExperienceCandidate(
      deltaCandidates,
      `$usrTot.oi.bo[${experienceItemKey}]`,
      outgoing == null ? oi.bo[experienceItemKey] : -Math.abs(outgoing),
      invalidSources,
    );
    if (outgoing != null) outgoingDelta = -Math.abs(outgoing);
  }

  let deduplicatedDelta = itemAddDelta;
  if (incomingDelta != null) {
    if (itemAddDelta != null && itemAddDelta !== incomingDelta) {
      conflictReason ||= "experience-display-delta-mismatch";
    }
    deduplicatedDelta = incomingDelta;
  }
  if (outgoingDelta != null) {
    if (
      (incomingDelta != null && incomingDelta !== 0)
      || (itemAddDelta != null && itemAddDelta !== 0)
    ) {
      conflictReason ||= "experience-in-and-out-conflict";
    }
    deduplicatedDelta = outgoingDelta;
  }

  return {
    deltaCandidates,
    deduplicatedDelta,
    conflictReason,
  };
}

export function parseExperienceSettlementEvidence(base, update) {
  const beforeData = getUsrPayloadData(base?.$usrTot || {});
  const beforeLevel = firstFiniteField(
    beforeData,
    ["lvl", "lv", "level", "usrLvl", "usrLevel"],
  );
  const beforeExp = firstFiniteField(
    beforeData,
    ["lvlExp", "lvExp", "exp", "curExp", "currentExp", "usrExp"],
  );
  const updateUsr = update?.$usrTot || {};
  const updateData = getUsrPayloadData(updateUsr);
  const responseLevel = firstFiniteField(
    updateData,
    ["lvl", "lv", "level", "usrLvl", "usrLevel"],
  );
  const invalidSources = [];
  const absoluteCandidates = [];
  const experienceItemKey = String(ITEM_IDS.EXPERIENCE);

  for (const [key, source] of [
    ["lvlExp", "$usrTot.data.lvlExp"],
    ["lvExp", "$usrTot.data.lvExp"],
    ["exp", "$usrTot.data.exp"],
    ["curExp", "$usrTot.data.curExp"],
    ["currentExp", "$usrTot.data.currentExp"],
    ["usrExp", "$usrTot.data.usrExp"],
  ]) {
    if (!hasOwn(updateData, key)) continue;
    addExperienceCandidate(
      absoluteCandidates,
      source,
      updateData[key],
      invalidSources,
    );
  }

  const updateBag = updateData.bag || updateData.itemMap || null;
  if (updateBag && hasOwn(updateBag, experienceItemKey)) {
    addExperienceCandidate(
      absoluteCandidates,
      `$usrTot.data.bag[${experienceItemKey}]`,
      updateBag[experienceItemKey],
      invalidSources,
    );
  }
  if (updateUsr.oi?.bd && hasOwn(updateUsr.oi.bd, experienceItemKey)) {
    addExperienceCandidate(
      absoluteCandidates,
      `$usrTot.oi.bd[${experienceItemKey}]`,
      updateUsr.oi.bd[experienceItemKey],
      invalidSources,
    );
  }

  const display = resolveDisplayExperienceDelta(updateUsr, invalidSources);
  const absoluteValues = [...new Set(
    absoluteCandidates.map((candidate) => candidate.value),
  )];
  const canonicalAbsoluteCandidates = absoluteCandidates.filter(
    (candidate) => (
      candidate.source === "$usrTot.data.lvlExp"
      || candidate.source === "$usrTot.oi.bd[2]"
    ),
  );
  const canonicalAbsoluteValues = [...new Set(
    canonicalAbsoluteCandidates.map((candidate) => candidate.value),
  )];
  const hasExperienceEvidence = absoluteCandidates.length > 0
    || display.deltaCandidates.length > 0
    || invalidSources.length > 0;
  let conflictReason = invalidSources.length
    ? "invalid-experience-evidence"
    : display.conflictReason;
  if (!conflictReason && absoluteValues.length > 1) {
    conflictReason = "absolute-experience-candidates-conflict";
  }
  if (
    !conflictReason
    && absoluteCandidates.length > 0
    && canonicalAbsoluteCandidates.length === 0
  ) {
    conflictReason = "unsupported-absolute-experience-source";
  }

  const authoritativeExp = canonicalAbsoluteValues.length
    ? canonicalAbsoluteValues[canonicalAbsoluteValues.length - 1]
    : null;
  let resolvedLevel = responseLevel ?? beforeLevel;
  let resolvedExp = beforeExp;
  let actualExpDelta = 0;
  let resolution = "no-experience-evidence";
  let regression = false;

  if (hasExperienceEvidence) {
    if (
      beforeLevel != null
      && responseLevel != null
      && responseLevel < beforeLevel
    ) {
      conflictReason ||= "experience-level-regression";
      resolvedLevel = beforeLevel;
      resolvedExp = beforeExp;
      resolution = "conflict-protective-upper-bound";
    } else if (
      beforeLevel != null
      && responseLevel != null
      && responseLevel > beforeLevel
    ) {
      if (authoritativeExp == null) {
        conflictReason ||= "level-up-without-authoritative-experience";
        resolvedLevel = beforeLevel;
        resolvedExp = beforeExp;
        resolution = "conflict-protective-upper-bound";
      } else {
        resolvedLevel = responseLevel;
        resolvedExp = authoritativeExp;
        actualExpDelta = display.deduplicatedDelta;
        resolution = "authoritative-level-up";
      }
    } else if (authoritativeExp != null) {
      const absoluteDelta = beforeExp == null ? null : authoritativeExp - beforeExp;
      resolvedExp = authoritativeExp;
      actualExpDelta = absoluteDelta;
      resolution = "authoritative-absolute";
      if (beforeExp != null && authoritativeExp < beforeExp) {
        regression = true;
        conflictReason ||= "same-level-experience-regression";
        resolvedExp = beforeExp;
        resolution = "conflict-protective-upper-bound";
      } else if (
        absoluteDelta != null
        && display.deduplicatedDelta != null
        && absoluteDelta !== display.deduplicatedDelta
      ) {
        conflictReason ||= "absolute-delta-mismatch";
      }
    } else if (display.deduplicatedDelta != null) {
      actualExpDelta = display.deduplicatedDelta;
      conflictReason ||= "missing-authoritative-experience";
      resolution = "display-delta-only";
    }
  }

  if (conflictReason && !regression && resolution !== "authoritative-level-up") {
    const sameLevelUpperCandidates = [
      beforeExp,
      ...canonicalAbsoluteValues,
    ].filter((value) => value != null);
    resolvedExp = sameLevelUpperCandidates.length
      ? Math.max(...sameLevelUpperCandidates)
      : resolvedExp;
  }

  return {
    beforeLevel,
    beforeExp,
    responseLevel,
    absoluteCandidates,
    deltaCandidates: display.deltaCandidates,
    deduplicatedDelta: display.deduplicatedDelta,
    resolvedLevel,
    resolvedExp,
    actualExpDelta,
    resolution,
    conflict: Boolean(conflictReason),
    conflictReason,
    regression,
  };
}

export function applyResolvedExperience(syncValue, evidence) {
  if (
    evidence?.resolvedLevel == null
    && evidence?.resolvedExp == null
  ) {
    return syncValue;
  }
  const out = { ...(syncValue || {}) };
  const usrTot = { ...(out.$usrTot || {}) };
  const dataKey = usrTot.data ? "data" : usrTot.usr ? "usr" : "data";
  const data = { ...(usrTot[dataKey] || {}) };
  if (evidence.resolvedLevel != null) data.lvl = evidence.resolvedLevel;
  if (evidence.resolvedExp != null) data.lvlExp = evidence.resolvedExp;
  usrTot[dataKey] = data;
  out.$usrTot = usrTot;
  return out;
}

