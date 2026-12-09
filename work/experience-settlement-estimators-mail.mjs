// 邮件附件估算（runtime/tmp/module-patch/impl-mail.md §7）：mail-state.mjs 是纯函数模块，
// 只依赖 static-config-path / flower-level-config，不会反向依赖本文件，无循环依赖。
import { EXPERIENCE_ITEM_ID as MAIL_EXPERIENCE_ITEM_ID, extractMailList, loadMailConfig } from "./mail-state.mjs";

import { EXPERIENCE_ITEM_ID, toFiniteNumber, unknown, known } from "./experience-settlement-common.mjs";

export function estimateMailPick(arg = {}, syncValue) {
  const list = extractMailList(syncValue);
  if (!list.ok) {
    return unknown("mail-list-unavailable", { iface: "gs.mail.pick" });
  }
  const msId = toFiniteNumber(arg?.msId, 0) || 0;
  const allId = toFiniteNumber(arg?.allId, 0) || 0;
  if (!msId && !allId) {
    return unknown("mail-id-missing", { iface: "gs.mail.pick", msId, allId });
  }
  const mail = (list.mails || []).find((candidate) => (
    allId
      ? (toFiniteNumber(candidate?.allId, 0) || 0) === allId
      : (toFiniteNumber(candidate?.msId, 0) || 0) === msId
  ));
  if (!mail) {
    return unknown("mail-not-found", { iface: "gs.mail.pick", msId, allId });
  }
  const items = Array.isArray(mail.items) ? mail.items : [];
  const serverExp = items.reduce((total, entry) => {
    if (!Array.isArray(entry) || entry.length < 2) return total;
    if (toFiniteNumber(entry[0], null) !== MAIL_EXPERIENCE_ITEM_ID) return total;
    const count = toFiniteNumber(entry[1], 0) || 0;
    return total + Math.max(0, count);
  }, 0);
  const tmpId = toFiniteNumber(mail?.tmpId, null);
  let configExp = 0;
  try {
    // c_rwd 里 mail 分组是「多行并集」：同一 tmpId 的几行 items 都要算进去（取和 = 上界）。
    const groups = tmpId == null
      ? null
      : (loadMailConfig()?.templateItems?.get?.(tmpId) || null);
    configExp = Array.isArray(groups)
      ? groups.reduce((total, group) => total + (Array.isArray(group) ? group : []).reduce((sum, entry) => {
          if (!Array.isArray(entry) || entry.length < 2) return sum;
          if (toFiniteNumber(entry[0], null) !== MAIL_EXPERIENCE_ITEM_ID) return sum;
          return sum + Math.max(0, toFiniteNumber(entry[1], 0) || 0);
        }, 0), 0)
      : 0;
  } catch {
    configExp = 0;
  }
  const details = { iface: "gs.mail.pick", msId, allId, tmpId, serverExp, configExp };
  if (serverExp > 0 || configExp > 0) {
    return known(
      Math.max(serverExp, configExp),
      serverExp >= configExp ? "mail-items" : "c_rwd-mail-group",
      details,
    );
  }
  return known(0, "mail-no-experience-attachment", details);
}

/**
 * 一键领取（gs.mail.pickOneKey）的经验上界：把当前所有可领邮件的经验上界相加。
 * 本工程不实现一键领取（无法逐封预估、也无法逐封延后），这里只为契约完整性给一个保守上界。
 */
export function estimateMailPickOneKey(syncValue) {
  const list = extractMailList(syncValue);
  if (!list.ok) {
    return unknown("mail-list-unavailable", { iface: "gs.mail.pickOneKey" });
  }
  let total = 0;
  let counted = 0;
  for (const mail of list.mails || []) {
    if (mail?.isDel === true || mail?.isPick === true) continue;
    if (!Array.isArray(mail?.items) || !mail.items.length) continue;
    counted += 1;
    const estimate = estimateMailPick(
      { msId: mail?.msId, allId: mail?.allId },
      syncValue,
    );
    if (estimate.known !== true) {
      return unknown("mail-experience-unknown-in-one-key", { iface: "gs.mail.pickOneKey" });
    }
    total += Math.max(0, Number(estimate.maxExp) || 0);
  }
  return known(total, "mail-one-key-sum", { iface: "gs.mail.pickOneKey", counted });
}

