/**
 * 操作日志的文本工具：错误串翻译、机器字段清洗、数字取值。
 * 纯函数，供规则表与解析引擎共用。
 */

const ERROR_TEXT_MAX = 160;

/** 去掉接口名、会话数据名、花 id 等机器串，避免人话里混入字段名。 */
export function scrubMachineText(text) {
  let value = String(text ?? "");
  if (!value) return "";
  value = value.replace(/gs\.[A-Za-z0-9_.]+/g, "该操作");
  value = value.replace(/G\.ISyncData/g, "");
  value = value.replace(/花-\d+/g, "花朵");
  value = value.replace(/\s{2,}/g, " ").trim();
  return value;
}

/** 把英文错误串翻成中文短句：去掉接口名，错误码翻成人话。 */
export function humanizeActionError(message) {
  const text = String(message ?? "").trim();
  if (!text) return "";
  const code = extractErrorCode(text);
  const codeText = translateErrorCode(code);
  const embeddedMessage = extractEmbeddedMessage(text);
  let body = embeddedMessage;
  if (!body) {
    // 去掉夹带的服务端 JSON，再去掉 "xxx failed:" 这类英文前缀。
    const withoutJson = text.replace(/\{[\s\S]*\}/, "").trim();
    body = withoutJson.replace(/^.*?\bfailed:?\s*/i, "").trim();
    if (!body && !codeText) body = withoutJson || text;
  }
  body = scrubMachineText(body);
  // 已经有中文短句时不再拼接错误码别名，避免“同一件事说两遍”。
  const parts = body ? [body] : [codeText];
  return clip(parts.join("：") || "操作失败", ERROR_TEXT_MAX);
}

export function translateErrorCode(code) {
  const normalized = code == null ? "" : String(code);
  switch (normalized) {
    case "301":
      return "库存不足";
    case "90000":
      return "登录已过期，需要重新登录";
    default:
      return normalized ? "错误码 " + normalized : "";
  }
}

export function extractErrorCode(text) {
  const value = String(text ?? "");
  const match = value.match(/"code"\s*:\s*(-?\d+)/)
    || value.match(/"type"\s*:\s*(-?\d+)/)
    || value.match(/\bcode[=:]\s*(-?\d+)/i);
  return match ? match[1] : null;
}

/** 错误串里可能夹带 JSON（{"type":90000,"msg":"会话已过期"}），优先用中文 msg。 */
export function extractEmbeddedMessage(text) {
  const match = String(text ?? "").match(/"msg"\s*:\s*"([^"]+)"/);
  return match ? match[1] : "";
}

export function errorFromMessage(message) {
  const code = extractErrorCode(message);
  const text = humanizeActionError(message);
  return code || text ? { code: code || null, text } : null;
}

export function errorFromText(text) {
  const value = String(text ?? "").trim();
  if (!value) return null;
  const code = extractErrorCode(value);
  return { code: code || null, text: translateErrorCode(code) || humanizeActionError(value) };
}

export function numberOrNull(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function clip(text, max) {
  const value = String(text ?? "");
  return value.length > max ? value.slice(0, max) + "…" : value;
}
