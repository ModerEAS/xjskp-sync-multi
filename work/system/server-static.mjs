// 静态文件与运行产物（artifacts）读取。
import fs from "node:fs/promises";
import path from "node:path";
import { contentType, decodePathComponent, invalidPathParameter, resolveWithinRoot, sendBuffer, sendText, validateCanonicalProfileId } from "./server-helpers.mjs";
import { isSafeLogName } from "./status-store.mjs";
import { isSafeTeamOrderHtmlName, listTeamOrderArtifacts, resolveRealPathWithinRoot } from "./team-order-artifacts.mjs";

export function createStaticServing(ctx) {
  const {
    options,
    runtimeDir,
    publicDir,
  } = ctx;

  async function serveStatic(req, res, url) {
    if (req.method !== "GET") {
      sendText(res, 405, "Method not allowed", "text/plain; charset=utf-8");
      return;
    }
    const rel = url.pathname === "/" ? "index.html" : decodePathComponent(url.pathname.slice(1), "Invalid static path encoding");
    const filePath = resolveWithinRoot(publicDir, rel);
    try {
      const content = await fs.readFile(filePath);
      sendBuffer(res, 200, content, contentType(filePath));
    } catch (err) {
      if (err.code === "ENOENT") {
        sendText(res, 404, "Not found", "text/plain; charset=utf-8");
      } else {
        throw err;
      }
    }
  }

  async function serveArtifact(req, res, url) {
    if (req.method !== "GET") {
      sendText(res, 405, "Method not allowed", "text/plain; charset=utf-8");
      return;
    }
    const parts = url.pathname.split("/").filter(Boolean).map((part) => decodePathComponent(part, "Invalid artifact path encoding"));
    const [, profileId, kind, name] = parts;
    const safeProfileId = validateCanonicalProfileId(profileId);
    let filePath = null;
    let teamOrderArtifact = false;
    if (kind === "garden-status.html") filePath = resolveWithinRoot(runtimeDir, "status", safeProfileId, "garden-status.html");
    if (kind === "garden-status.json") filePath = resolveWithinRoot(runtimeDir, "status", safeProfileId, "garden-status.json");
    if (kind === "order-status.json") filePath = resolveWithinRoot(runtimeDir, "status", safeProfileId, "order-status.json");
    if (kind === "logs") {
      if (!isSafeLogName(name)) throw invalidPathParameter("Invalid log file name");
      filePath = resolveWithinRoot(runtimeDir, "logs", safeProfileId, name);
    }
    if (kind === "team-orders") {
      if (parts.length !== 4 || !isSafeTeamOrderHtmlName(name)) {
        throw invalidPathParameter("Invalid team order artifact file name");
      }
      filePath = resolveWithinRoot(runtimeDir, "status", safeProfileId, "team-orders", name);
      teamOrderArtifact = true;
    }
    if (!filePath) {
      sendText(res, 404, "Not found", "text/plain; charset=utf-8");
      return;
    }
    try {
      if (teamOrderArtifact) {
        const realProfileStatusDir = await resolveProfileStatusRealDir(safeProfileId);
        filePath = await resolveRealPathWithinRoot(realProfileStatusDir, filePath);
      }
      const content = await fs.readFile(filePath);
      sendBuffer(res, 200, content, contentType(filePath));
    } catch (err) {
      if (err.code === "ENOENT") {
        sendText(res, 404, "Not found", "text/plain; charset=utf-8");
      } else {
        throw err;
      }
    }
  }

  async function listProfileTeamOrderArtifacts(profileId, options) {
    const teamOrderDir = resolveWithinRoot(runtimeDir, "status", profileId, "team-orders");
    try {
      const realProfileStatusDir = await resolveProfileStatusRealDir(profileId);
      const realTeamOrderDir = await resolveRealPathWithinRoot(realProfileStatusDir, teamOrderDir);
      return await listTeamOrderArtifacts(realTeamOrderDir, {
        ...options,
        containmentRoot: realProfileStatusDir,
      });
    } catch (error) {
      if (error?.code === "ENOENT") {
        return await listTeamOrderArtifacts(teamOrderDir, options);
      }
      throw error;
    }
  }

  async function resolveProfileStatusRealDir(profileId) {
    const statusRoot = resolveWithinRoot(runtimeDir, "status");
    const profileStatusDir = resolveWithinRoot(statusRoot, profileId);
    const realStatusRoot = await fs.realpath(statusRoot);
    const realProfileStatusDir = await resolveRealPathWithinRoot(realStatusRoot, profileStatusDir);
    const expectedProfileStatusDir = path.resolve(realStatusRoot, profileId);
    if (path.relative(expectedProfileStatusDir, realProfileStatusDir) !== "") {
      const error = new Error("Profile status path resolves to another profile");
      error.code = "INVALID_PATH";
      error.statusCode = 400;
      throw error;
    }
    return realProfileStatusDir;
  }

  return { serveStatic, serveArtifact, listProfileTeamOrderArtifacts, resolveProfileStatusRealDir };
}
