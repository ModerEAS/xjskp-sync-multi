import crypto from "node:crypto";

const DEFAULT_MAX_BODY_BYTES = 256 * 1024;
export const LOCAL_SESSION_HEADER = "x-xjskp-session-token";

export function createLocalRequestGuard(options = {}) {
  const token = String(options.token || crypto.randomBytes(32).toString("base64url"));
  const maxBodyBytes = Number(options.maxBodyBytes) || DEFAULT_MAX_BODY_BYTES;

  function assertLocalHost(req, port) {
    const host = String(req.headers.host || "").toLowerCase();
    const allowedHosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
    if (!allowedHosts.has(host)) {
      throw httpError(403, "LOCAL_REQUEST_FORBIDDEN", "Only the local console origin is allowed");
    }
    return host;
  }

  function assertMutation(req, port) {
    const host = assertLocalHost(req, port);
    const origin = String(req.headers.origin || "");
    if (origin && origin !== `http://${host}`) {
      throw httpError(403, "LOCAL_REQUEST_FORBIDDEN", "Cross-site requests are not allowed");
    }
    const fetchSite = String(req.headers["sec-fetch-site"] || "").toLowerCase();
    if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") {
      throw httpError(403, "LOCAL_REQUEST_FORBIDDEN", "Cross-site requests are not allowed");
    }
    if (!/^application\/json(?:\s*;|$)/i.test(String(req.headers["content-type"] || ""))) {
      throw httpError(415, "JSON_CONTENT_TYPE_REQUIRED", "Write requests must use application/json");
    }
    const provided = String(req.headers[LOCAL_SESSION_HEADER] || "");
    const expectedBuffer = Buffer.from(token);
    const providedBuffer = Buffer.from(provided);
    if (providedBuffer.length !== expectedBuffer.length || !crypto.timingSafeEqual(providedBuffer, expectedBuffer)) {
      throw httpError(403, "LOCAL_SESSION_TOKEN_INVALID", "Local session token is missing or invalid");
    }
  }

  async function readJsonBody(req) {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > maxBodyBytes) {
        throw httpError(413, "REQUEST_BODY_TOO_LARGE", "Request body exceeds 256 KiB");
      }
      chunks.push(chunk);
    }
    const raw = Buffer.concat(chunks).toString("utf8").trim();
    if (!raw) return {};
    try {
      return JSON.parse(raw);
    } catch {
      throw httpError(400, "INVALID_JSON_BODY", "Request body is not valid JSON");
    }
  }

  return { token, assertLocalHost, assertMutation, readJsonBody };
}

function httpError(statusCode, code, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}
