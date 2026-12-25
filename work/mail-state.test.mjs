import assert from "node:assert/strict";
import test from "node:test";

import {
  MAIL_IFACES,
  createMailFailureCooldown,
  estimateMailExperience,
  extractMailList,
  getMailClaimActions,
  isMailAlreadyPickedError,
  loadMailConfig,
  planMailClaims,
  resolveMailExpiryAt,
} from "./mail-state.mjs";

const NOW = Date.parse("2026-12-08T23:30:00+08:00");
const HOUR_MS = 60 * 60 * 1000;

function imail(overrides = {}) {
  return {
    msId: 0,
    allId: 101,
    mode: 0,
    tmpId: 3,
    items: [[1, 50]],
    isDel: false,
    isRead: false,
    isOper: false,
    isPick: false,
    readDelHours: 0,
    cTime: new Date(NOW - 2 * HOUR_MS).toISOString(),
    eTime: new Date(NOW + 48 * HOUR_MS).toISOString(),
    ...overrides,
  };
}

function makeSync(mails) {
  const map = {};
  for (const mail of mails) {
    const key = String(mail.allId || mail.msId || 0);
    map[key] = mail;
  }
  return { mailTot: { map } };
}

// 1. 有免费附件 → 领
test("邮件：有免费附件且未领 → 产出 pick 动作", () => {
  const plan = planMailClaims(makeSync([imail({ allId: 11, items: [[1, 50], [7, 30]] })]), { nowMs: NOW });
  assert.equal(plan.ok, true);
  assert.equal(plan.status, "ready");
  assert.equal(plan.actions.length, 1);
  const action = plan.actions[0];
  assert.equal(action.iface, MAIL_IFACES.pick);
  assert.deepEqual(action.args, { msId: 0, allId: 11 });
  assert.equal(action.estimatedExperience, 0);
  assert.equal(action.estimatedYuanbao, 50);
});

// 2. 付费 / 需充值才能领 → 跳过并记日志
test("邮件：需付费/需充值才能领的邮件 → 跳过并落 skipped 日志", () => {
  const plan = planMailClaims(
    makeSync([
      imail({ allId: 21, cost: [[1006, 100]] }),
      imail({ allId: 22, price: 6 }),
      imail({ allId: 23, needRchg: true }),
      imail({ allId: 24, rchgId: 9 }),
    ]),
    { nowMs: NOW },
  );
  assert.equal(plan.actions.length, 0);
  assert.equal(plan.skipped.length, 4);
  for (const entry of plan.skipped) {
    assert.equal(entry.reason, "mail-requires-payment");
    assert.equal(entry.paidEvidence.length >= 1, true);
  }
});

// 3. 经验会破防 → 默认延后
test("邮件：附件含经验且会冲破等级布防 → 默认延后", () => {
  const plan = planMailClaims(makeSync([imail({ allId: 31, items: [[2, 900]] })]), {
    nowMs: NOW,
    experienceGuard: { blocked: false, remainingToProtectionExp: 500 },
  });
  assert.equal(plan.actions.length, 0);
  assert.equal(plan.deferred.length, 1);
  assert.equal(plan.deferred[0].reason, "mail-experience-guard-deferred");
  assert.equal(plan.deferred[0].estimatedExperience, 900);
});

// 4. 经验不会破防 → 照领
test("邮件：经验预估未破防 → 照常领取", () => {
  const plan = planMailClaims(makeSync([imail({ allId: 41, items: [[2, 100]] })]), {
    nowMs: NOW,
    experienceGuard: { blocked: false, remainingToProtectionExp: 5000 },
  });
  assert.equal(plan.actions.length, 1);
  assert.equal(plan.actions[0].estimatedExperience, 100);
});

// 5. 经验保护状态未知 → fail-closed 延后
test("邮件：经验保护状态未知 → 带经验的邮件延后（fail-closed）", () => {
  const plan = planMailClaims(makeSync([imail({ allId: 51, items: [[2, 10]] })]), { nowMs: NOW });
  assert.equal(plan.actions.length, 0);
  assert.equal(plan.deferred[0].reason, "mail-experience-guard-unknown");
});

// 6. 关掉开关 → 不再因经验延后
test("邮件：关闭 mailClaimRespectExperienceGuard → 带经验邮件也照领", () => {
  const plan = planMailClaims(makeSync([imail({ allId: 61, items: [[2, 9000]] })]), {
    nowMs: NOW,
    respectExperienceGuard: false,
  });
  assert.equal(plan.actions.length, 1);
  assert.equal(plan.actions[0].reason, "mail-claimable-free-attachment");
});

// 7. 已领 / 无附件 / 已删除 → 不动
test("邮件：已领取、无附件、已删除 → 全部不动", () => {
  const plan = planMailClaims(
    makeSync([
      imail({ allId: 71, isPick: true }),
      imail({ allId: 72, items: [] }),
      imail({ allId: 73, isDel: true }),
      imail({ allId: 74, items: null }),
    ]),
    { nowMs: NOW },
  );
  assert.equal(plan.actions.length, 0);
  const reasons = plan.skipped.map((entry) => entry.reason).sort();
  assert.deepEqual(reasons, ["mail-already-picked", "mail-deleted", "mail-no-attachment", "mail-no-attachment"]);
});

// 8. 退款通知邮件 → 跳过（可能带负向附件）
test("邮件：退款/负数通知类模板 → 跳过", () => {
  const plan = planMailClaims(
    makeSync([
      imail({ allId: 81, tmpId: 76, items: [[1, -50]] }),
      imail({ allId: 82, items: [[1, -1]] }),
    ]),
    { nowMs: NOW },
  );
  assert.equal(plan.actions.length, 0);
  assert.equal(plan.skipped.every((entry) => entry.reason === "mail-refund-or-negative"), true);
});

// 9. 临期优先
test("邮件：快过期的邮件排在前面并打 expiringSoon 标记", () => {
  const plan = planMailClaims(
    makeSync([
      imail({ allId: 91, items: [[1, 10]], eTime: new Date(NOW + 5 * 24 * HOUR_MS).toISOString() }),
      imail({ allId: 92, items: [[1, 6000]], eTime: new Date(NOW + 2 * HOUR_MS).toISOString() }),
      imail({ allId: 93, items: [[1, 100]], eTime: new Date(NOW + 20 * HOUR_MS).toISOString() }),
    ]),
    { nowMs: NOW, expiringSoonHours: 24 },
  );
  assert.deepEqual(plan.actions.map((action) => action.args.allId), [92, 93, 91]);
  assert.equal(plan.actions[0].expiringSoon, true);
  assert.equal(plan.actions[2].expiringSoon, false);
  assert.equal(plan.totals.expiringSoonCount, 2);
});

// 10. 临期覆盖经验保护
test("邮件：临期邮件即使会破防也优先领（丢不起）", () => {
  const plan = planMailClaims(
    makeSync([
      imail({ allId: 111, items: [[2, 900]], eTime: new Date(NOW + HOUR_MS).toISOString() }),
    ]),
    { nowMs: NOW, experienceGuard: { blocked: false, remainingToProtectionExp: 10 } },
  );
  assert.equal(plan.actions.length, 1);
  assert.equal(plan.actions[0].reason, "mail-expiring-overrides-experience-guard");
});

// 11. 列表读取失败 → 一个都不领
test("邮件：同步数据里没有邮件列表 → ok=false 且不产生动作", () => {
  for (const sync of [null, {}, { mailTot: {} }, { mailTot: { map: [] } }]) {
    const plan = planMailClaims(sync, { nowMs: NOW });
    assert.equal(plan.ok, false);
    assert.equal(plan.actions.length, 0);
    assert.equal(plan.status, "unknown");
    assert.equal(plan.reason, "mail-list-unavailable");
  }
});

// 12. 单轮上限
test("邮件：单轮领取数量受 maxActionsPerCycle 限制", () => {
  const mails = [];
  for (let i = 0; i < 12; i += 1) mails.push(imail({ allId: 200 + i, items: [[1, 5]] }));
  const plan = planMailClaims(makeSync(mails), { nowMs: NOW, maxActionsPerCycle: 8 });
  assert.equal(plan.actions.length, 8);
  assert.equal(plan.totals.claimable, 12);
  assert.equal(getMailClaimActions(plan, { maxActions: 3 }).length, 3);
  assert.equal(getMailClaimActions(plan).length, 8);
});

// 13. 失败冷却
test("邮件：失败后同一封邮件在冷却期内不再被选中", () => {
  const cooldown = createMailFailureCooldown({ cooldownMs: 10 * 60 * 1000 });
  const plan = planMailClaims(makeSync([imail({ allId: 301 })]), { nowMs: NOW });
  const action = plan.actions[0];
  assert.equal(cooldown.isBlocked(action.mailKey, NOW), false);
  cooldown.markFailure(action.mailKey, NOW);
  assert.equal(cooldown.isBlocked(action.mailKey, NOW + 60 * 1000), true);
  assert.equal(cooldown.isBlocked(action.mailKey, NOW + 11 * 60 * 1000), false);
  cooldown.clear(action.mailKey);
  assert.equal(cooldown.isBlocked(action.mailKey, NOW + 60 * 1000), false);
});

// 13b. 确定性终态判定：只认 $mail_hasPicked，不把临时/未知/泛化失败当已领
test("邮件：$mail_hasPicked 仅命中确定终态，临时错误/未知/近似串不算", () => {
  assert.equal(isMailAlreadyPickedError(new Error('Mail pick failed: {"msg":"$mail_hasPicked"}')), true);
  assert.equal(isMailAlreadyPickedError({ errMsg: { msg: "$mail_hasPicked" } }), true);
  assert.equal(isMailAlreadyPickedError({ message: "Mail pick failed: $mail_hasPicked", errMsg: "$mail_hasPicked" }), true);
  for (const error of [
    new Error("Mail pick failed: 服务端拒绝"),
    new Error("WS request timeout gs.mail.pick"),
    new Error("Mail pick failed: $mail_hasPicked_busy"),
    new Error("mail_hasPickedExtra"),
    { errMsg: { code: "mail_hasPickedX" } },
    null,
    undefined,
  ]) {
    assert.equal(isMailAlreadyPickedError(error), false);
  }
});

test("邮件：内存终态不被冷却清除影响，且与普通冷却互不混淆", () => {
  const cooldown = createMailFailureCooldown({ cooldownMs: 10 * 60 * 1000 });
  assert.equal(cooldown.isTerminal("0:11"), false);
  cooldown.markTerminal("0:11");
  assert.equal(cooldown.isTerminal("0:11"), true);
  cooldown.markFailure("0:11", NOW);
  cooldown.clear("0:11");
  assert.equal(cooldown.isBlocked("0:11", NOW), false);
  assert.equal(cooldown.isTerminal("0:11"), true);
  assert.equal(cooldown.isTerminal("0:12"), false);
});

// 14. 真实配置只读冒烟
test("邮件：真实配置能读出 c_mail 存活小时数与退款模板", () => {
  const config = loadMailConfig();
  assert.equal(config.available, true);
  // c_mail 表含 id=-1 的元数据行（$reward 模板奖励），真实邮件模板数量由游戏数据决定。
  // 注意：**不要写死精确值**——官方数据包会在不改版本号的情况下增删邮件模板
  // （2026-12-09 数据包更新后从 297 涨到 360，写死会让本用例每次更新都红）。
  // 这里只守住下界：解码器一旦失效会读成 0 或极少，下界断言即可捕获。
  assert.equal(config.templateCount >= 297, true, `templateCount 异常偏小：${config.templateCount}`);
  assert.equal(config.hoursByTemplate.size > 200, true);
  assert.equal(config.hoursByTemplate.get(3) >= 168, true);
  assert.equal(config.hoursByTemplate.get(54), 720);
  for (const tmpId of [76, 77, 224, 225, 248, 249]) {
    assert.equal(config.refundTemplateIds.has(tmpId), true);
  }
});

// 15. eTime 缺失时用模板 hours 兜底
test("邮件：缺少 eTime 时用 c_mail.hours 推导过期时间", () => {
  const config = loadMailConfig();
  const mail = { tmpId: 3, cTime: new Date(NOW).toISOString(), eTime: null };
  const expiresAt = resolveMailExpiryAt(mail, config);
  assert.equal(expiresAt, NOW + config.hoursByTemplate.get(3) * HOUR_MS);
});

// 16. 经验估算
test("邮件：经验预估只统计道具 2 且忽略非法条目", () => {
  assert.equal(estimateMailExperience([[1, 50], [2, 120]]), 120);
  assert.equal(estimateMailExperience([[2, 10], [2, 5]]), 15);
  assert.equal(estimateMailExperience([[1, 50]]), 0);
  assert.equal(estimateMailExperience(null), 0);
  assert.equal(estimateMailExperience([["x"]]), 0);
});

// 17. 列表形态兼容
test("邮件：兼容 map / list / 数组三种列表形态", () => {
  assert.equal(extractMailList({ mailTot: { map: { a: imail() } } }).mails.length, 1);
  assert.equal(extractMailList({ mailTot: { list: [imail()] } }).mails.length, 1);
  assert.equal(extractMailList({ mailTot: [imail()] }).mails.length, 1);
  assert.equal(extractMailList({ mailTot: { map: {} } }).ok, true);
  // 全服邮件（mailAll）也要算进列表：9905 实机上它们只出现在这里。
  assert.equal(extractMailList({ mailTot: { mailAll: [imail()] } }).mails.length, 1);
});

// 18. 经验归类 + 经验上界端到端（这一步做不对，整个邮件功能会被经验保护永久跳过）
// 依据：runtime/tmp/module-patch/impl-mail.md §7。
test("邮件：gs.mail.pick 归类为「有经验需估算」且能算出经验上界", async () => {
  const { classifyExperienceInterface, estimateExperienceAction } = await import(
    "./experience-settlement.mjs"
  );
  // 1) 必须归 conditional，不能是 none（会绕过经验保护）也不能是 unknown（会 fail-closed 永久跳过）
  assert.equal(classifyExperienceInterface(MAIL_IFACES.pick).kind, "conditional");
  assert.equal(classifyExperienceInterface(MAIL_IFACES.pickOneKey).kind, "conditional");

  const sync = makeSync([
    imail({ allId: 401, tmpId: 827, items: [[1, 6000], [2, 900]] }),
    imail({ allId: 402, tmpId: 3, items: [[1, 50]] }),
  ]);
  // 2) 带经验附件 → 上界 = 服务端 items 的经验和
  const withExp = estimateExperienceAction({
    iface: MAIL_IFACES.pick,
    arg: { msId: 0, allId: 401 },
    syncValue: sync,
  });
  assert.equal(withExp.known, true);
  assert.equal(withExp.maxExp, 900);
  assert.equal(withExp.source, "mail-items");
  // 3) 不带经验附件 → 上界 0（不会误拦）
  const noExp = estimateExperienceAction({
    iface: MAIL_IFACES.pick,
    arg: { msId: 0, allId: 402 },
    syncValue: sync,
  });
  assert.equal(noExp.known, true);
  assert.equal(noExp.maxExp, 0);
  // 4) 找不到这封邮件 / 列表不可读 → unknown（经验保护 fail-closed，本轮不领）
  assert.equal(
    estimateExperienceAction({
      iface: MAIL_IFACES.pick,
      arg: { msId: 0, allId: 999 },
      syncValue: sync,
    }).known,
    false,
  );
  assert.equal(
    estimateExperienceAction({
      iface: MAIL_IFACES.pick,
      arg: { msId: 0, allId: 401 },
      syncValue: {},
    }).known,
    false,
  );
});

// 19. 邮件领取经验上界能触发等级布防（端到端：估算 → 保护闸）
test("邮件：经验上界超过保护线时会被等级布防拦下", async () => {
  const { evaluateExperienceAction, estimateExperienceAction } = await import(
    "./experience-settlement.mjs"
  );
  const sync = makeSync([imail({ allId: 501, items: [[2, 900]] })]);
  const estimate = estimateExperienceAction({
    iface: MAIL_IFACES.pick,
    arg: { msId: 0, allId: 501 },
    syncValue: sync,
  });
  assert.equal(estimate.maxExp, 900);
  // 当前经验 100 / 升级需 1000，保护线 50% → 保护上限 500；100 + 900 = 1000 >= 500 → 拦
  const blocked = evaluateExperienceAction({
    account: { known: true, currentExp: 100, requiredExp: 1000 },
    estimate,
    thresholdPercent: 50,
  });
  assert.equal(blocked.blocked, true);
  // 空间充足时不拦
  const allowed = evaluateExperienceAction({
    account: { known: true, currentExp: 0, requiredExp: 1000000 },
    estimate,
    thresholdPercent: 50,
  });
  assert.equal(allowed.blocked, false);
});
