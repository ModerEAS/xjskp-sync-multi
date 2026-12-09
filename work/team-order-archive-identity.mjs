import { createHash } from "node:crypto";

const SAFE_SEGMENT_PATTERN = /^[A-Za-z0-9_-]+$/;

export function createTeamOrderRunId(identity = {}) {
  const stable = [
    identity.profileId,
    identity.uid,
    identity.startTime,
  ]
    .map((value) => String(value ?? ""))
    .join("|");
  return createHash("sha256").update(stable).digest("hex").slice(0, 24);
}
export function assertSafeSegment(value, label) {
  if (!SAFE_SEGMENT_PATTERN.test(String(value || ""))) {
    throw new Error(`Invalid ${label}`);
  }
}

export function asDate(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) {
    throw new Error("Invalid archive timestamp");
  }
  return date;
}

export function timestampForFile(value) {
  return asDate(value)
    .toISOString()
    .replaceAll("-", "")
    .replaceAll(":", "")
    .replace(".", "")
    .replace("Z", "Z");
}

