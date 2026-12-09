export const EXPERIENCE_ITEM_ID = 2;
export const ORDER_EXPERIENCE_SKILL_TYPE = 2;
export function toFiniteNumber(value, fallback = null) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

export function toPositiveInteger(value, fallback = null) {
  const number = toFiniteNumber(value, fallback);
  return number != null && number > 0 ? Math.floor(number) : fallback;
}

export function unknown(source, details = {}, extra = {}) {
  return {
    known: false,
    minExp: null,
    maxExp: null,
    source,
    details,
    ...extra,
  };
}

export function known(value, source, details = {}) {
  const amount = Math.max(0, Math.round(Number(value) || 0));
  return {
    known: true,
    minExp: amount,
    maxExp: amount,
    source,
    details,
  };
}

export function isObjectRecord(value) {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

export function parseTimeMs(value) {
  if (value == null || value === "") return null;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    return Math.abs(value) < 1_000_000_000_000 ? value * 1000 : value;
  }
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function sameLocalDay(leftMs, rightMs) {
  const left = new Date(leftMs);
  const right = new Date(rightMs);
  return left.getFullYear() === right.getFullYear()
    && left.getMonth() === right.getMonth()
    && left.getDate() === right.getDate();
}

