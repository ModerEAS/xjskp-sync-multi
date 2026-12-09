const SENSITIVE_KEY_PATTERN =
  /(token|cookie|authorization|password|session|credential|login)/i;
const EVENT_FIELDS = [
  "action",
  "status",
  "flowerId",
  "flowerName",
  "need",
  "inventoryBefore",
  "inventoryAfter",
  "orderNumBefore",
  "orderNumAfter",
  "flowerConsumed",
  "inventoryShortage",
  "description",
  "message",
  "error",
  "reason",
  "costItemId",
  "costAmount",
  "balanceBefore",
  "balanceAfter",
  "remainingNumBefore",
  "remainingNumAfter",
  "confirmationEvidence",
  "serverConfirmed",
];
const ERROR_FIELDS = [
  "name",
  "message",
  "code",
  "status",
  "statusCode",
  "reason",
  "param",
  "schema",
  "phase",
  "context",
  "details",
  "cause",
];

export function redactSensitiveText(value) {
  const text = String(value);
  return /\b(?:token|cookie|authorization|password|session(?:id)?|login(?:[\s_-]*credential)?|credential)\b(?=\s|[:=]|$)/i.test(
    text,
  )
    ? "[REDACTED]"
    : text;
}

function sanitizeJsonValue(value, seen = new WeakSet()) {
  if (value === null) {
    return null;
  }
  if (typeof value === "string") {
    return redactSensitiveText(value);
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === "boolean") {
    return value;
  }
  if (typeof value === "bigint") {
    return String(value);
  }
  if (
    value === undefined ||
    typeof value === "function" ||
    typeof value === "symbol"
  ) {
    return undefined;
  }
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? value.toISOString() : null;
  }
  if (seen.has(value)) {
    return "[Circular]";
  }

  seen.add(value);
  try {
    if (Array.isArray(value)) {
      return value.map((item) => sanitizeJsonValue(item, seen) ?? null);
    }

    const result = {};
    for (const key of Object.keys(value)) {
      if (
        SENSITIVE_KEY_PATTERN.test(key) ||
        key === "__proto__" ||
        key === "prototype" ||
        key === "constructor"
      ) {
        continue;
      }
      let child;
      try {
        child = sanitizeJsonValue(value[key], seen);
      } catch {
        child = "[unavailable]";
      }
      if (child !== undefined) {
        result[key] = child;
      }
    }
    return result;
  } finally {
    seen.delete(value);
  }
}

export function jsonSafeSnapshot(value) {
  return sanitizeJsonValue(value);
}

function sanitizeErrorSummary(error) {
  if (
    error === null ||
    error === undefined ||
    typeof error === "string" ||
    typeof error !== "object"
  ) {
    return jsonSafeSnapshot(error);
  }

  const summary = {};
  for (const key of ERROR_FIELDS) {
    if (!Object.hasOwn(error, key) || SENSITIVE_KEY_PATTERN.test(key)) {
      continue;
    }
    const value =
      key === "message" || key === "reason"
        ? redactSensitiveText(error[key])
        : jsonSafeSnapshot(error[key]);
    if (value !== undefined) {
      summary[key] = value;
    }
  }
  if (Object.keys(summary).length > 0) {
    return summary;
  }
  return redactSensitiveText(String(error));
}

export function normalizeEvent(event = {}) {
  const source = event && typeof event === "object" ? event : {};
  const normalized = {};
  for (const key of EVENT_FIELDS) {
    if (!Object.hasOwn(source, key)) {
      continue;
    }
    const value =
      key === "error"
        ? sanitizeErrorSummary(source[key])
        : jsonSafeSnapshot(source[key]);
    if (value !== undefined) {
      normalized[key] = value;
    }
  }
  return normalized;
}

export function normalizeRestoredEvent(event, fallbackSequence) {
  const normalized = normalizeEvent(event);
  normalized.sequence = Number.isFinite(Number(event?.sequence))
    ? Number(event.sequence)
    : fallbackSequence;
  normalized.timestampMs = Number.isFinite(Number(event?.timestampMs))
    ? Number(event.timestampMs)
    : null;
  normalized.timestamp = jsonSafeSnapshot(event?.timestamp ?? null);
  return normalized;
}

export function normalizeArchiveError(error, fallbackSequence) {
  return {
    sequence: Number.isFinite(Number(error?.sequence))
      ? Number(error.sequence)
      : fallbackSequence,
    timestampMs: Number.isFinite(Number(error?.timestampMs))
      ? Number(error.timestampMs)
      : null,
    timestamp: jsonSafeSnapshot(error?.timestamp ?? null),
    phase: jsonSafeSnapshot(error?.phase ?? "archive-write"),
    message: redactSensitiveText(
      error?.message ?? error ?? "Archive write failed",
    ).slice(0, 500),
  };
}
