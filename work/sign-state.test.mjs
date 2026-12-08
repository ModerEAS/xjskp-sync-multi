import assert from "node:assert/strict";
import test from "node:test";

import {
  SIGN_IFACES,
  buildSignPlan,
  getSignClaimActions,
  getSignEnterAction,
  loadSignConfig,
  summarizeSignStatus,
} from "./sign-state.mjs";

// 北京时间 2026-12-03 10:00（签到刷新口径是本地自然日 0 点）
const NOW = Date.parse("2026-12-03T10:00:00+08:00");
const TODAY_0900 = Date.parse("2026-12-03T09:00:00+08:00");
const YESTERDAY_0900 = Date.parse("2026-12-02T09:00:00+08:00");
const DAY_MS = 24 * 60 * 60 * 1000;

// $usrTot.sign 是客户端 G.ISign 实体（game.js @824101 声明）：
//   totSign / cycle / bTime_cycle / doneCount / patches[] / lTime /
//   recordIdxOfSeven / lTime_seven / gradeRecord[] / ext.signMap
function makeSign(overrides = {}) {
  return {
    bTime_cycle: NOW - 3 * DAY_MS,
    cycle: 0,
    doneCount: 2,
    patches: [],
    lTime: YESTERDAY_0900,
    recordIdxOfSeven: 0,
    lTime_seven: YESTERDAY_0900,
    gradeRecord: [],
    ext: { signMap: {} },
    ...overrides,
  };
}

function makeSync(sign, extra = {}) {
  return { $usrTot: { data: { id: 1, lvl: 5 }, sign }, ...extra };
}

// ---------- 每日签到 ----------

test("今天未签 -> 生成 gs.sign.sign 动作，参数 patchDay:null", () => {
  const status = summarizeSignStatus(makeSync(makeSign()), { nowMs: NOW });
  assert.equal(status.exists, true);
  assert.equal(status.signedToday, false);
  assert.equal(status.status, "ready");
  const actions = getSignClaimActions(status);
  assert.deepEqual(actions.map((action) => [action.kind, action.iface, action.args]), [
    ["dailySign", SIGN_IFACES.sign, { patchDay: null }],
  ]);
  // signDay = doneCount + patches.length + 1 = 3，第 3 天档是金币 10000
  assert.equal(status.signDay, 3);
  assert.deepEqual(actions[0].reward, { itemId: 11, count: 10000 });
});

test("今天已签 -> 不生成每日签到动作", () => {
  const status = summarizeSignStatus(makeSync(makeSign({ lTime: TODAY_0900 })), { nowMs: NOW });
  assert.equal(status.signedToday, true);
  assert.equal(status.status, "done");
  assert.equal(status.statusText, "今日已签到");
  assert.deepEqual(getSignClaimActions(status).filter((a) => a.kind === "dailySign"), []);
});

test("跨天 -> 重新可签（lTime 停在昨天）", () => {
  const yesterday = makeSign({ lTime: YESTERDAY_0900 });
  const today = makeSign({ lTime: TODAY_0900 });
  assert.equal(summarizeSignStatus(makeSync(yesterday), { nowMs: NOW }).signedToday, false);
  assert.equal(summarizeSignStatus(makeSync(today), { nowMs: NOW }).signedToday, true);
});

test("签到判定必须走 time-authority：权威时钟跨天也算跨天", () => {
  const sign = makeSign({ lTime: TODAY_0900 });
  const localNowMs = TODAY_0900 + 60 * 1000;
  const serverNowMs = localNowMs + DAY_MS;
  const sync = makeSync(sign, {
    $timeAuthority: {
      lastAcceptedSample: {
        serverMs: serverNowMs,
        correctedServerMs: serverNowMs,
        requestStartedAtMs: localNowMs - 50,
        responseAtMs: localNowMs,
        rttMs: 50,
        serverOffsetMs: serverNowMs - localNowMs,
        acceptedAtMs: localNowMs,
        lastValidatedAtMs: localNowMs,
        source: "server-hard-sync",
      },
      sampleMaxAgeMs: 10 * 60 * 1000,
    },
  });
  const trusted = summarizeSignStatus(sync, { nowMs: localNowMs });
  assert.equal(trusted.timeTrusted, true);
  assert.equal(trusted.clockSource, "server-hard-sync");
  assert.equal(trusted.signedToday, false);
  // 没有权威样本时退回本地时钟，同一条数据就是"今天已签"
  const local = summarizeSignStatus(makeSync(sign), { nowMs: localNowMs });
  assert.equal(local.timeTrusted, false);
  assert.equal(local.clockSource, "local-fallback");
  assert.equal(local.signedToday, true);
});

test("权威样本过期 -> 退回本地时钟并给出原因", () => {
  const localNowMs = TODAY_0900 + 60 * 1000;
  const sync = makeSync(makeSign({ lTime: TODAY_0900 }), {
    $timeAuthority: {
      lastAcceptedSample: {
        serverMs: localNowMs,
        correctedServerMs: localNowMs,
        requestStartedAtMs: localNowMs - 50,
        responseAtMs: localNowMs,
        rttMs: 50,
        serverOffsetMs: 0,
        acceptedAtMs: localNowMs,
        lastValidatedAtMs: localNowMs,
        source: "server-hard-sync",
      },
      sampleMaxAgeMs: 1000,
    },
  });
  const status = summarizeSignStatus(sync, { nowMs: localNowMs + 10_000 });
  assert.equal(status.timeTrusted, false);
  assert.equal(status.timeAuthorityReason, "sample-expired");
});

// ---------- 累计档 ----------

test("连续签到累计档到点 -> 生成 gs.sign.recvGradeRwd({gradeIdx})", () => {
  // doneCount=7 -> totalSignDays=7，第 0 档（7 天，水滴 60）到点未领
  const status = summarizeSignStatus(
    makeSync(makeSign({ doneCount: 7, lTime: TODAY_0900, gradeRecord: [] })),
    { nowMs: NOW },
  );
  const actions = getSignClaimActions(status).filter((a) => a.kind === "gradeReward");
  assert.deepEqual(actions.map((a) => [a.iface, a.args, a.reward]), [
    [SIGN_IFACES.recvGradeRwd, { gradeIdx: 0 }, { itemId: 7, count: 60 }],
  ]);
});

test("累计档未到 -> 不生成累计档动作", () => {
  const status = summarizeSignStatus(
    makeSync(makeSign({ doneCount: 6, lTime: TODAY_0900 })), { nowMs: NOW },
  );
  assert.deepEqual(getSignClaimActions(status).filter((a) => a.kind === "gradeReward"), []);
  // 第 28 天档（元宝 100）在 totalSignDays=27 时仍不可领
  const near = summarizeSignStatus(
    makeSync(makeSign({ doneCount: 27, lTime: TODAY_0900 })), { nowMs: NOW },
  );
  const grade = near.gradeTiers.find((tier) => tier.gradeIdx === 3);
  assert.equal(grade.claimable, false);
  assert.equal(grade.reason, "not-enough-days");
  assert.equal(grade.itemId, 1);
  assert.equal(grade.count, 100);
});

test("已进 gradeRecord 的累计档不重复领", () => {
  const status = summarizeSignStatus(
    makeSync(makeSign({ doneCount: 28, lTime: TODAY_0900, gradeRecord: [0, 1, 2, 3] })),
    { nowMs: NOW },
  );
  assert.deepEqual(getSignClaimActions(status).filter((a) => a.kind === "gradeReward"), []);
  for (const tier of status.gradeTiers) assert.equal(tier.reason, "already-received");
});

test("累计档只领差集：到点未领的按 gradeIdx 升序", () => {
  const status = summarizeSignStatus(
    makeSync(makeSign({ doneCount: 21, lTime: TODAY_0900, gradeRecord: [0] })),
    { nowMs: NOW },
  );
  const actions = getSignClaimActions(status).filter((a) => a.kind === "gradeReward");
  assert.deepEqual(actions.map((a) => a.args), [{ gradeIdx: 1 }, { gradeIdx: 2 }]);
});

test("补签天数计入累计天数（与客户端 doneCount+patches.length 一致）", () => {
  const status = summarizeSignStatus(
    makeSync(makeSign({ doneCount: 5, patches: [101, 102], lTime: TODAY_0900 })),
    { nowMs: NOW },
  );
  assert.equal(status.totalSignDays, 7);
  assert.equal(status.signDay, 8);
  assert.equal(status.gradeTiers.find((tier) => tier.gradeIdx === 0).claimable, true);
});

test("新周期第 1 天（昨天签过）按客户端口径重置累计天数与已领记录", () => {
  const status = summarizeSignStatus(
    makeSync(makeSign({ doneCount: 0, patches: [], gradeRecord: [0, 1], lTime: YESTERDAY_0900 })),
    { nowMs: NOW },
  );
  assert.equal(status.signDay, 1);
  assert.equal(status.totalSignDays, 0);
  assert.deepEqual(
    status.gradeTiers.map((tier) => tier.reason),
    ["not-enough-days", "not-enough-days", "not-enough-days", "not-enough-days"],
  );
});

// ---------- 缺失 / 保守 ----------

test("同步数据缺失 -> 保守不领，只要求 enterSign", () => {
  const status = summarizeSignStatus({}, { nowMs: NOW });
  assert.equal(status.exists, false);
  assert.equal(status.status, "missing");
  assert.deepEqual(getSignClaimActions(status), []);
  assert.deepEqual(getSignEnterAction(status), {
    type: "enterSign",
    kind: "signEnter",
    iface: SIGN_IFACES.enterSign,
    args: {},
    reason: "state-missing",
  });
});

test("累计天数或 gradeRecord 缺失 -> 挑不出动作，保守不领", () => {
  const status = summarizeSignStatus(makeSync({ lTime: TODAY_0900 }), { nowMs: NOW });
  assert.equal(status.exists, true);
  assert.equal(status.doneCount, null);
  assert.equal(status.totalSignDays, null);
  assert.equal(status.reasonText.includes("累计签到天数未知"), true);
  assert.deepEqual(getSignClaimActions(status).filter((a) => a.kind === "gradeReward"), []);
  for (const tier of status.gradeTiers) {
    assert.equal(tier.claimable, false);
    assert.equal(tier.reason, "grade-record-unknown");
  }
});

test("时间无法判定（lTime 非法）-> 不签", () => {
  const status = summarizeSignStatus(makeSync(makeSign({ lTime: "not-a-date" })), { nowMs: NOW });
  assert.equal(status.signedToday, null);
  assert.equal(status.reasonText, "签到时间无法判定，本次不签");
  assert.deepEqual(getSignClaimActions(status).filter((a) => a.kind === "dailySign"), []);
});

test("配置不可用时只签每日，不领累计档", () => {
  const status = summarizeSignStatus(
    makeSync(makeSign({ doneCount: 28, lTime: YESTERDAY_0900 })),
    { nowMs: NOW, configPath: "/nonexistent/g-data.text" },
  );
  assert.equal(status.configAvailable, false);
  assert.equal(status.reasonText, "缺少 c_sign 配置，档位未知，只签每日不领累计档");
  const kinds = getSignClaimActions(status).map((a) => a.kind);
  assert.deepEqual(kinds, ["dailySign"]);
});

// ---------- 付费/广告红线 ----------

test("付费补签、渠道首签、七日签到永不进入动作列表", () => {
  const status = summarizeSignStatus(
    makeSync(makeSign({ doneCount: 1, lTime: YESTERDAY_0900, recordIdxOfSeven: 0 })),
    { nowMs: NOW },
  );
  const kinds = new Set(status.pendingActions.map((action) => action.kind));
  assert.equal(kinds.has("patchSign"), false);
  assert.equal(kinds.has("channelSign"), false);
  assert.equal(kinds.has("sevenDaySign"), false);
  // 只允许这两类免费动作
  for (const kind of kinds) assert.equal(["dailySign", "gradeReward"].includes(kind), true);
});

test("所有动作的 patchDay 恒为 null（付费补签不可达）", () => {
  for (const doneCount of [0, 1, 5, 20, 29]) {
    const status = summarizeSignStatus(
      makeSync(makeSign({ doneCount, lTime: YESTERDAY_0900 })), { nowMs: NOW },
    );
    for (const action of getSignClaimActions(status)) {
      if (action.kind !== "dailySign") continue;
      assert.equal(action.args.patchDay, null);
    }
  }
});

test("七日签到只登记为提醒，不产生动作", () => {
  const config = loadSignConfig();
  assert.equal(config.sevenDayNotice.length > 0, true);
  const status = summarizeSignStatus(makeSync(makeSign({ recordIdxOfSeven: 0 })), { nowMs: NOW });
  assert.deepEqual(status.pendingActions.filter((a) => a.kind === "sevenDaySign"), []);
  assert.equal(status.notices.some((notice) => notice.kind === "sevenDaySign"), true);
  assert.equal(status.notices.some((notice) => notice.kind === "channelSign"), true);
});

// ---------- 结构契约 ----------

test("冒烟：buildSignPlan 结构稳定，动作都带 iface/args/reason", () => {
  const plan = buildSignPlan(makeSync(makeSign()), { nowMs: NOW });
  assert.equal(typeof plan.status, "object");
  assert.equal(Array.isArray(plan.actions), true);
  assert.equal(Array.isArray(plan.notices), true);
  assert.equal(plan.enter, null);
  for (const action of plan.actions) {
    assert.equal(typeof action.iface, "string");
    assert.equal(typeof action.args, "object");
    assert.equal(typeof action.reason, "string");
  }
});

test("冒烟：状态缺失时 buildSignPlan 同时给 enter 与空动作", () => {
  const plan = buildSignPlan({}, { nowMs: NOW });
  assert.equal(plan.enter.iface, SIGN_IFACES.enterSign);
  assert.deepEqual(plan.actions, []);
});
