// 扫码登录写回凭据时的合并规则（纯函数，便于单测）。
//
// 背景：扫码登录页只能读到 PC 端三项（CTOKEN / PC_USER_ID / PC_TOKEN），
// BABI_TOKEN / OPEN_ID 并不驻留在网页上。旧实现用「只含三项的对象」整体写回，
// 新建档案时就会永久缺这两项，账号被判定凭据不全而无法启动。
//
// 规则：
// 1. 页面确实读到的字段才覆盖档案；
// 2. 读不到的字段一律沿用档案旧值，绝不用空值覆盖；
// 3. 旧值也没有时，才允许用现场换发（derive）的结果补齐；
// 4. 仍然没有的字段收集到 missingFields，由调用方决定是否继续写回。
import { REQUIRED_CREDENTIAL_FIELDS, normalizeCredentials } from "./credentials.mjs";

export const CAPTURED_CREDENTIAL_FIELDS = ["CTOKEN", "PC_USER_ID", "PC_TOKEN"];
export const DERIVED_CREDENTIAL_FIELDS = ["BABI_TOKEN", "OPEN_ID"];

// 扫码结果（captured.json）→ 凭据字段。只映射页面真实读到的三项。
export function capturedCredentialFields(captured = {}) {
  return normalizeCredentials({
    CTOKEN: captured?.ctoken,
    PC_USER_ID: captured?.pcUserId,
    PC_TOKEN: captured?.pcToken,
  });
}

/**
 * 计算一次扫码写回要落库的凭据。
 *
 * @param {object} input
 * @param {object} [input.captured] 页面抓取结果 { ctoken, pcUserId, pcToken }
 * @param {object} [input.existing] 档案里已有的 5 项凭据（可能不全）
 * @param {object} [input.derived]  现场换发结果 { babiToken, openId }，可能为 null
 * @returns {{
 *   credentials: Record<string,string>,
 *   capturedFields: string[],
 *   preservedFields: string[],
 *   derivedFields: string[],
 *   missingFields: string[],
 * }}
 */
export function planCapturedCredentialWrite({ captured = {}, existing = {}, derived = null } = {}) {
  const fresh = capturedCredentialFields(captured);
  const previous = normalizeCredentials(existing || {});
  const derivedFields = normalizeCredentials({
    BABI_TOKEN: derived?.babiToken,
    OPEN_ID: derived?.openId,
  });

  const credentials = {};
  const capturedFields = [];
  const preservedFields = [];
  const filledByDerive = [];
  const missingFields = [];

  for (const field of REQUIRED_CREDENTIAL_FIELDS) {
    if (fresh[field]) {
      credentials[field] = fresh[field];
      capturedFields.push(field);
      continue;
    }
    if (previous[field]) {
      credentials[field] = previous[field];
      preservedFields.push(field);
      continue;
    }
    if (derivedFields[field]) {
      credentials[field] = derivedFields[field];
      filledByDerive.push(field);
      continue;
    }
    missingFields.push(field);
  }

  return {
    credentials,
    capturedFields,
    preservedFields,
    derivedFields: filledByDerive,
    missingFields,
  };
}
