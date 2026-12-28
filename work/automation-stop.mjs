import fs from "node:fs/promises";
import path from "node:path";
import { makeSafeOperatorError, projectOperatorError } from "./system/safe-operator-output.mjs";

function profileIdFromPath(filePath) {
  return path.basename(path.dirname(path.resolve(filePath))) || "default";
}

function invalidStopResult(filePath, error) {
  const projected = projectOperatorError(error).error;
  console.error(`[automation-stop] failed to read stop request (${projected.category}:${projected.code}).`);
  return {
    reason: "invalid-stop-request",
    requestedAt: null,
    profileId: profileIdFromPath(filePath),
  };
}

function asSafeThrown(error) {
  const projected = projectOperatorError(error).error;
  return makeSafeOperatorError(projected.category, projected.code);
}

export async function writeAutomationStopRequest(filePath, reason) {
  const request = {
    reason: String(reason || "user-stop"),
    requestedAt: new Date().toISOString(),
    profileId: profileIdFromPath(filePath),
  };
  let temporaryPath = null;
  try {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    temporaryPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`;
    await fs.writeFile(temporaryPath, `${JSON.stringify(request, null, 2)}\n`, "utf8");
    await fs.rename(temporaryPath, filePath);
    return request;
  } catch (error) {
    if (temporaryPath) await fs.rm(temporaryPath, { force: true }).catch(() => {});
    throw asSafeThrown(error);
  }
}

export async function readAutomationStopRequest(filePath) {
  let text;
  try {
    text = await fs.readFile(filePath, "utf8");
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    return invalidStopResult(filePath, error);
  }
  let request;
  try {
    request = JSON.parse(text);
  } catch {
    return invalidStopResult(filePath, makeSafeOperatorError("input", "INVALID_STOP_REQUEST"));
  }
  if (
    !request
    || typeof request !== "object"
    || typeof request.reason !== "string"
    || !request.reason
    || typeof request.requestedAt !== "string"
    || !request.requestedAt
    || typeof request.profileId !== "string"
    || !request.profileId
  ) {
    return invalidStopResult(filePath, makeSafeOperatorError("input", "INVALID_STOP_REQUEST"));
  }
  return {
    reason: request.reason,
    requestedAt: request.requestedAt,
    profileId: request.profileId,
  };
}

export async function clearAutomationStopRequest(filePath) {
  try {
    await fs.rm(filePath, { force: true });
  } catch (error) {
    throw asSafeThrown(error);
  }
}
