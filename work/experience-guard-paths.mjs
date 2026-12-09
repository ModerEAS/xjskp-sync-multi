import crypto from "node:crypto";
import path from "node:path";

import { normalizeProfileId } from "./experience-guard-common.mjs";

export function atomicWriteJson(fileSystem, filePath, value, nowFn) {
  const text = `${JSON.stringify(value, null, 2)}\n`;
  const temporaryPath = `${filePath}.${process.pid}.${nowFn()}.${crypto.randomBytes(6).toString("hex")}.tmp`;
  fileSystem.mkdirSync(path.dirname(filePath), { recursive: true });
  try {
    fileSystem.writeFileSync(temporaryPath, text, "utf8");
    fileSystem.renameSync(temporaryPath, filePath);
  } finally {
    try {
      fileSystem.rmSync(temporaryPath, { force: true });
    } catch {}
  }
  return text;
}

export function resolveExperienceGuardStatePath({
  statePath,
  settingsPath,
  profileId,
} = {}) {
  if (statePath) return path.resolve(String(statePath));
  if (!settingsPath) return null;
  const normalizedProfileId = normalizeProfileId(profileId);
  const runtimeDir = path.dirname(path.dirname(path.resolve(String(settingsPath))));
  return path.join(
    runtimeDir,
    "system",
    "experience-guards",
    `${normalizedProfileId}.json`,
  );
}

export function resolveExperienceGuardRearmPath({
  rearmPath,
  statePath,
  settingsPath,
  profileId,
} = {}) {
  if (rearmPath) return path.resolve(String(rearmPath));
  const resolvedStatePath = resolveExperienceGuardStatePath({ statePath, settingsPath, profileId });
  if (!resolvedStatePath) return null;
  return path.join(
    path.dirname(resolvedStatePath),
    `${normalizeProfileId(profileId)}.rearm.json`,
  );
}

export function resolveExperienceGuardSettlementRecoveryPath({
  recoveryPath,
  statePath,
  settingsPath,
  profileId,
} = {}) {
  if (recoveryPath) return path.resolve(String(recoveryPath));
  const resolvedStatePath = resolveExperienceGuardStatePath({ statePath, settingsPath, profileId });
  if (!resolvedStatePath) return null;
  return path.join(
    path.dirname(resolvedStatePath),
    `${normalizeProfileId(profileId)}.settlement-recovery.json`,
  );
}

