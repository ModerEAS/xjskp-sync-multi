// 静态文件与运行产物（artifacts）读取。
import fs from "node:fs/promises";
import path from "node:path";
import { contentType, decodePathComponent, invalidPathParameter, resolveWithinRoot, sendBuffer, sendText, validateCanonicalProfileId } from "./server-helpers.mjs";
import { isSafeLogName } from "./status-store.mjs";
import { isSafeTeamOrderHtmlName, listTeamOrderArtifacts, resolveRealPathWithinRoot } from "./team-order-artifacts.mjs";
import { createPrivacyRedactor, getActivePrivacyRedactor, maskUid } from "./privacy-redaction.mjs";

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
    const redactor = getActivePrivacyRedactor() || createPrivacyRedactor();
    try {
      if (typeof ctx.profileStore?.listProfiles === "function") redactor.registerProfiles(await ctx.profileStore.listProfiles());
    } catch {}
    const effectiveProfileId = redactor.resolveProfileId(safeProfileId) || safeProfileId;
    let filePath = null;
    let teamOrderArtifact = false;
    if (kind === "garden-status.html") filePath = resolveWithinRoot(runtimeDir, "status", effectiveProfileId, "garden-status.html");
    if (kind === "garden-status.md") filePath = resolveWithinRoot(runtimeDir, "status", effectiveProfileId, "garden-status.md");
    if (kind === "garden-status.json") filePath = resolveWithinRoot(runtimeDir, "status", effectiveProfileId, "garden-status.json");
    if (kind === "order-status.json") filePath = resolveWithinRoot(runtimeDir, "status", effectiveProfileId, "order-status.json");
    if (kind === "logs") {
      if (!isSafeLogName(name)) throw invalidPathParameter("Invalid log file name");
      filePath = resolveWithinRoot(runtimeDir, "logs", effectiveProfileId, name);
    }
    if (kind === "team-orders") {
      if (parts.length !== 4 || !isSafeTeamOrderHtmlName(name)) {
        throw invalidPathParameter("Invalid team order artifact file name");
      }
      filePath = resolveWithinRoot(runtimeDir, "status", effectiveProfileId, "team-orders", name);
      teamOrderArtifact = true;
    }
    if (!filePath) {
      sendText(res, 404, "Not found", "text/plain; charset=utf-8");
      return;
    }
    try {
      if (teamOrderArtifact) {
        const realProfileStatusDir = await resolveProfileStatusRealDir(effectiveProfileId);
        filePath = await resolveRealPathWithinRoot(realProfileStatusDir, filePath);
      }
      const rawContent = await fs.readFile(filePath);
      const content = await redactArtifactContent({
        kind, filePath, rawContent, teamOrderArtifact,
        effectiveProfileId, redactor,
      });
      const responseType = kind === "garden-status.md" ? "text/markdown; charset=utf-8" : contentType(filePath);
      sendBuffer(res, 200, content, responseType);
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

  async function redactArtifactContent({ kind, rawContent, teamOrderArtifact, effectiveProfileId, redactor }) {
    const isJson = kind === "garden-status.json" || kind === "order-status.json";
    const isHtml = kind === "garden-status.html" || teamOrderArtifact;
    const isMarkdown = kind === "garden-status.md";
    const isLog = kind === "logs";
    if (!isJson && !isHtml && !isMarkdown && !isLog) return rawContent;
    const text = rawContent.toString("utf8");
    redactor.registerProfile({ id: effectiveProfileId });
    if (isHtml || isMarkdown || isLog) {
      try {
        const siblingPath = resolveWithinRoot(runtimeDir, "status", effectiveProfileId, "garden-status.json");
        redactor.collectContentSecrets(JSON.parse(await fs.readFile(siblingPath, "utf8")));
      } catch {}
    }
    if (isJson) {
      try {
        const parsed = JSON.parse(text);
        redactor.collectContentSecrets(parsed);
        return JSON.stringify(redactor.redactContentJson(parsed), null, 2) + "\n";
      } catch {
        return redactor.redactContentText(text, "text");
      }
    }
    const mode = isHtml ? "html" : isMarkdown ? "markdown" : "text";
    let output = redactor.redactContentText(text, mode);
    if (isHtml) {
      // 新写入的状态页把档案 id 写成掩码占位；服务端下发时换成仅本进程可解析的不透明句柄，页面轮询才能继续工作。
      const maskedId = maskUid(effectiveProfileId);
      const handle = redactor.handleFor(effectiveProfileId);
      if (maskedId && handle && handle !== maskedId) {
        output = output.split(JSON.stringify(maskedId)).join(JSON.stringify(handle));
      }
    }
    return output;
  }

  return { serveStatic, serveArtifact, listProfileTeamOrderArtifacts, resolveProfileStatusRealDir };
}
