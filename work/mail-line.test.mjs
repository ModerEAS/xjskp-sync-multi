// DI-3a 邮件专项用例：邮件领取失败冷却表由调用方注入。
// 四条口径：冷却生效 / 冷却解除 / 两份状态互不共享 / 漏传当场炸且没发请求。
// 冷却表是由 createMailFailureCooldown() 造出来的「带方法的对象」，所以可以整只解构；
// 本文件同时验证「解构出来的那只冷却表确实是 state 里那只」，即写进 state 的冷却真的生效。

import assert from "node:assert/strict";
import test from "node:test";

import { createAutomationState } from "./automation-state.mjs";
import { autoClaimMails, ensureMailList } from "./mail-line.mjs";
import { MAIL_IFACES, getMailClaimActions, planMailClaims } from "./mail-state.mjs";
import { MAIL_FAILURE_COOLDOWN_MS } from "./automation-settings-defaults.mjs";

const NOW = Date.now();
const HOUR_MS = 60 * 60 * 1000;
const TOKEN = "test-token";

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

/** 一封免费附件邮件（allId 11）与一封付费邮件；付费那封必须被跳过。 */
function makeSync(mails = [imail({ allId: 11 })]) {
  const map = {};
  for (const mail of mails) map[String(mail.allId || mail.msId || 0)] = mail;
  return { mailTot: { map } };
}

/** 邮件设置：不参与经验保护，避免测试受同步包里的经验值影响。 */
const SETTINGS = { claimMailRewards: true, mailClaimRespectExperienceGuard: false };

/** 记录请求序列的假 ws；pickFails 决定附件领取请求是否失败。 */
function makeWs({ pickFails = false } = {}) {
  const calls = [];
  return {
    calls,
    async request(iface, args) {
      calls.push({ iface, args });
      if (iface === MAIL_IFACES.pick) {
        if (pickFails) throw new Error("Mail pick failed: 服务端拒绝");
        // 领取成功后这封邮件就没了，返回空账本，避免同一轮反复可领。
        return { v: makeSync([]) };
      }
      if (iface === "gs.usr.lazySync") return { v: makeSync([]) };
      throw new Error(`unexpected iface ${iface}`);
    },
  };
}

function pickCount(ws) {
  return ws.calls.filter((call) => call.iface === MAIL_IFACES.pick).length;
}

/** 直接问「生产侧会算出哪些可领动作」，用来拿冷却键，不硬编码 mailKey 拼法。 */
function claimableMailKeys(sync) {
  const plan = planMailClaims(sync, {
    nowMs: Date.now(),
    respectExperienceGuard: false,
  });
  return getMailClaimActions(plan).map((action) => action.mailKey);
}

const OPTIONS = { settings: SETTINGS };

test("mail: a failed pick writes a cooldown into the injected state", async () => {
  const state = createAutomationState();
  const sync = makeSync();
  const [mailKey] = claimableMailKeys(sync);
  assert.ok(mailKey, "夹具必须至少产出一封可领邮件");

  const ws = makeWs({ pickFails: true });
  const result = await autoClaimMails(ws, TOKEN, sync, 1, OPTIONS, state);

  assert.equal(pickCount(ws), 1);
  assert.equal(result.failedActions.length, 1);
  assert.equal(state.mailFailureCooldown.size, 1);
  assert.equal(state.mailFailureCooldown.isBlocked(mailKey), true);
});

test("mail: a cooldown in the injected state suppresses the next round", async () => {
  const state = createAutomationState();
  const sync = makeSync();
  const failingWs = makeWs({ pickFails: true });
  await autoClaimMails(failingWs, TOKEN, sync, 1, OPTIONS, state);
  assert.equal(pickCount(failingWs), 1);

  // 同一份 state 立刻再跑一轮：冷却未过期 ⇒ 这封邮件的领取请求一次都不许发。
  const secondWs = makeWs();
  const second = await autoClaimMails(secondWs, TOKEN, sync, 2, OPTIONS, state);

  assert.equal(pickCount(secondWs), 0);
  assert.equal(second.claimedCount, 0);
  assert.equal(second.failedActions.length, 0);
});

test("mail: expiring the cooldown lets the next round claim again", async () => {
  const state = createAutomationState();
  const sync = makeSync();
  const [mailKey] = claimableMailKeys(sync);
  const failingWs = makeWs({ pickFails: true });
  await autoClaimMails(failingWs, TOKEN, sync, 1, OPTIONS, state);

  // 用公开方法把解禁时间写成一个已经过去的时刻，等价于「冷却已过期」。
  state.mailFailureCooldown.markFailure(mailKey, Date.now() - MAIL_FAILURE_COOLDOWN_MS - 1_000);
  assert.equal(state.mailFailureCooldown.isBlocked(mailKey), false);

  const secondWs = makeWs();
  const second = await autoClaimMails(secondWs, TOKEN, sync, 2, OPTIONS, state);

  assert.equal(pickCount(secondWs), 1);
  assert.equal(second.claimedCount, 1);
  assert.equal(second.failedActions.length, 0);
});

test("mail: two different states do not share any cooldown", async () => {
  const firstState = createAutomationState();
  const sync = makeSync();
  const failingWs = makeWs({ pickFails: true });
  await autoClaimMails(failingWs, TOKEN, sync, 1, OPTIONS, firstState);
  assert.equal(firstState.mailFailureCooldown.size, 1);

  // 另一份 state 必须看不到上一份写入的冷却（证明冷却表没被做成模块级单例）。
  const secondState = createAutomationState();
  assert.equal(secondState.mailFailureCooldown.size, 0);
  const secondWs = makeWs();
  const second = await autoClaimMails(secondWs, TOKEN, sync, 1, OPTIONS, secondState);

  assert.equal(pickCount(secondWs), 1);
  assert.equal(second.claimedCount, 1);
});

test("mail: a missing state throws before any request is sent", async () => {
  const ws = makeWs();

  await assert.rejects(
    () => autoClaimMails(ws, TOKEN, makeSync(), 1, OPTIONS, undefined),
    (error) => error instanceof TypeError,
  );
  // 关键：抛错必须发生在发请求之前，否则就成了「请求已发出、冷却没记上」。
  assert.equal(ws.calls.length, 0);
});

/** 邮件列表不在登录包时的替身：getList 返回带一封可领邮件的同步包。 */
function makeGetListWs({ listFails = false, listSync = makeSync() } = {}) {
  const calls = [];
  return {
    calls,
    async request(iface, args) {
      calls.push({ iface, args });
      if (iface === MAIL_IFACES.getList) {
        if (listFails) throw new Error("Mail getList failed: 服务端拒绝");
        return { v: listSync };
      }
      if (iface === "gs.usr.lazySync") return { v: listSync };
      throw new Error(`unexpected iface ${iface}`);
    },
  };
}

test("mail list: 登录包没有 mailTot 时补拉一次 getList 并合并进同步包", async () => {
  const state = createAutomationState();
  const ws = makeGetListWs();
  const next = await ensureMailList(ws, TOKEN, {}, 1, { nowMs: NOW }, state);
  assert.deepEqual(ws.calls.map((call) => call.iface), [MAIL_IFACES.getList]);
  assert.ok(next.mailTot, "补拉后同步包必须带上 mailTot");
  assert.equal(state.mailListAttemptAtMs, NOW);
});

test("mail list: 同步包已有 mailTot 时不发请求", async () => {
  const state = createAutomationState();
  const ws = makeGetListWs();
  const sync = makeSync();
  const next = await ensureMailList(ws, TOKEN, sync, 1, { nowMs: NOW }, state);
  assert.deepEqual(ws.calls, []);
  assert.equal(next, sync);
});

test("mail list: 10 分钟内不重复补拉", async () => {
  const state = createAutomationState();
  const firstWs = makeGetListWs();
  await ensureMailList(firstWs, TOKEN, {}, 1, { nowMs: NOW }, state);
  const secondWs = makeGetListWs();
  const second = await ensureMailList(secondWs, TOKEN, {}, 2, { nowMs: NOW + 1000 }, state);
  assert.deepEqual(secondWs.calls, []);
  assert.deepEqual(second, {});
});

test("mail list: 补拉失败时原样返回、不抛", async () => {
  const state = createAutomationState();
  const ws = makeGetListWs({ listFails: true });
  const next = await ensureMailList(ws, TOKEN, {}, 1, { nowMs: NOW }, state);
  assert.deepEqual(ws.calls.map((call) => call.iface), [MAIL_IFACES.getList]);
  assert.deepEqual(next, {});
});
