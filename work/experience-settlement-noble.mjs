import { toFiniteNumber, unknown, known, isObjectRecord } from "./experience-settlement-common.mjs";

export const NOBLE_SESSION_STATE_FIELD = "$nobleState";
export const NOBLE_SESSION_STATES = Object.freeze({
  UNKNOWN: "unknown",
  KNOWN_NONE: "known-none",
  KNOWN_CARD_MAP: "known-card-map",
});
const NOBLE_SESSION_STATE_VALUES = new Set(Object.values(NOBLE_SESSION_STATES));

function nobleStateFromCardMap(cardMap) {
  if (!isObjectRecord(cardMap)) return NOBLE_SESSION_STATES.UNKNOWN;
  return Object.keys(cardMap).length > 0
    ? NOBLE_SESSION_STATES.KNOWN_CARD_MAP
    : NOBLE_SESSION_STATES.KNOWN_NONE;
}

export function getNobleSessionState(syncValue) {
  const stored = syncValue?.[NOBLE_SESSION_STATE_FIELD];
  if (NOBLE_SESSION_STATE_VALUES.has(stored)) return stored;
  return nobleStateFromCardMap(syncValue?.rchgTot?.cardMap);
}

export function markNobleSessionState(syncValue, { authoritativeComplete = false } = {}) {
  if (!isObjectRecord(syncValue)) return syncValue;
  const cardMap = syncValue?.rchgTot?.cardMap;
  const state = isObjectRecord(cardMap)
    ? nobleStateFromCardMap(cardMap)
    : authoritativeComplete
      ? NOBLE_SESSION_STATES.KNOWN_NONE
      : NOBLE_SESSION_STATES.UNKNOWN;
  return {
    ...syncValue,
    [NOBLE_SESSION_STATE_FIELD]: state,
  };
}

export function mergeNobleSessionState(base, update, { authoritativeComplete = false } = {}) {
  const explicit = update?.[NOBLE_SESSION_STATE_FIELD];
  if (explicit && explicit !== NOBLE_SESSION_STATES.UNKNOWN && NOBLE_SESSION_STATE_VALUES.has(explicit)) {
    return explicit;
  }
  const updateCardMap = update?.rchgTot?.cardMap;
  if (isObjectRecord(updateCardMap)) return nobleStateFromCardMap(updateCardMap);
  if (authoritativeComplete) return NOBLE_SESSION_STATES.KNOWN_NONE;
  return getNobleSessionState(base);
}

export function mergeNobleSessionFields(base, update, target = { ...(base || {}) }) {
  const out = target;
  if (base?.rchgTot || update?.rchgTot) {
    const baseRecharge = base?.rchgTot && typeof base.rchgTot === "object"
      ? base.rchgTot
      : {};
    const updateRecharge = update?.rchgTot && typeof update.rchgTot === "object"
      ? update.rchgTot
      : {};
    const mergedRecharge = { ...baseRecharge, ...updateRecharge };
    if (!Object.hasOwn(updateRecharge, "cardMap") && Object.hasOwn(baseRecharge, "cardMap")) {
      if (
        update?.[NOBLE_SESSION_STATE_FIELD] === NOBLE_SESSION_STATES.KNOWN_NONE
        || getNobleSessionState(base) === NOBLE_SESSION_STATES.KNOWN_NONE
      ) {
        delete mergedRecharge.cardMap;
      } else {
        mergedRecharge.cardMap = baseRecharge.cardMap;
      }
    }
    out.rchgTot = mergedRecharge;
  }
  const nobleState = mergeNobleSessionState(base, update);
  if (
    nobleState !== NOBLE_SESSION_STATES.UNKNOWN
    || Object.hasOwn(base || {}, NOBLE_SESSION_STATE_FIELD)
    || Object.hasOwn(update || {}, NOBLE_SESSION_STATE_FIELD)
  ) {
    out[NOBLE_SESSION_STATE_FIELD] = nobleState;
  }
  return out;
}

export function getNobleExperienceAdd(syncValue, config, nowMs = Date.now()) {
  const state = getNobleSessionState(syncValue);
  if (state === NOBLE_SESSION_STATES.KNOWN_NONE) return 0;
  const cardMap = syncValue?.rchgTot?.cardMap;
  const card = cardMap?.[1]
    ?? cardMap?.["1"]
    ?? null;
  if (!card) return 0;
  const invalidTime = card.invalidTime;
  let invalidTimeMs = null;
  if (typeof invalidTime === "number" && Number.isFinite(invalidTime)) {
    invalidTimeMs = Math.abs(invalidTime) >= 1_000_000_000 && Math.abs(invalidTime) < 100_000_000_000
      ? invalidTime * 1000
      : invalidTime;
  } else if (invalidTime != null) {
    const parsed = Date.parse(invalidTime);
    invalidTimeMs = Number.isFinite(parsed) ? parsed : null;
  }
  const active = card.isMain === true
    || card.isMain === 1
    || (invalidTimeMs != null && invalidTimeMs > nowMs);
  return active ? toFiniteNumber(config?.monthCardExpAdd, 0) : 0;
}

export function hasKnownNobleState(syncValue) {
  const state = getNobleSessionState(syncValue);
  if (state === NOBLE_SESSION_STATES.KNOWN_NONE) return true;
  return state === NOBLE_SESSION_STATES.KNOWN_CARD_MAP
    && isObjectRecord(syncValue?.rchgTot?.cardMap);
}

