import { formatDateTime } from "./status-format.mjs";
import { getTimeAuthoritySnapshot } from "./time-authority.mjs";
import {
  SIGN_PATCH_COST_ITEM_ID,
  getDefaultSignConfigPath,
  loadSignConfig,
} from "./sign-config.mjs";

// 每日签到 + 累计签到档的**纯函数状态机**（配置解析在 sign-config.mjs）。
// 完整取证见 runtime/tmp/module-patch/impl-signin.md §1；game.js 是超长单行，
// 下面 @偏移量可在文件内直接 indexOf：
//   @1081858 G.SignCtrl：sign(patchDay)->"gs.sign.sign"{patchDay}（正常签传 null）；
//     recvGradeRwd(i)->"gs.sign.recvGradeRwd"{gradeIdx}（$grade 下标，从 0 起）；
//     sign_seven(day)->"gs.sign.sign_seven"{day}（七日签到，活动期 $sevenDayOpen=270001）；
//     getInfo() 里 signDay = doneCount + patches.length + 1。
//   @1316529 埋点入口 dailySign："gs.sign.enterSign"{point:[15,bi]}（无 IArg schema）。
//   @870179 IArg：IArg_sign={patchDay}、IArg_recvGradeRwd={gradeIdx}、IArg_sign_seven={day}。
//   @824101 G.ISign（同步键 $usrTot.sign）：{doneCount,patches,lTime,gradeRecord,
//     recordIdxOfSeven,lTime_seven,cycle,bTime_cycle,ext:{signMap,signIds}}。
//   @3755770 PSignDailyDlg 判今日已签：DATE.date(lTime)>=today => 本地自然日口径。
//   @3763943 _tap_btn_signPatch 是**付费补签**：扣元宝 min(5n,20)，@3771632 传 patchDay。
//     付费分支，本工程永不调用（yuanbao-coverage §5.1 合规红线）。
//   @3756283 _updateTotSignRwd：gradeRecord 含下标=已领；doneCount+patches>=$grade[i] 可领；
//     新周期第 1 天且今天未签时 doneCount/patches/gradeRecord 全按 0。
//   七日签到与渠道首签（c_open 的 sign_2..sign_8 全部 closed:1）依赖活动/渠道身份
//     => 只登记 notice，不生成动作。
//
// 经验归类（yuanbao-coverage R1）：实测 c_sign/c_signReward 全表奖励道具 id 为
//   {1 元宝,7 水滴,11 金币,957 随机土壤,1001 加速卡,1002 花坊币,1223 头像框券,
//    1401~1436 花材,21281}，**不含经验道具(2)**；客户端签到回调也不弹经验（@3757480）。
//   => gs.sign.* 全部落「无经验收益」。
export const SIGN_IFACES = Object.freeze({
  enterSign: "gs.sign.enterSign",
  sign: "gs.sign.sign",
  recvGradeRwd: "gs.sign.recvGradeRwd",
  // 只登记、不发送：渠道/活动期门槛。
  signSeven: "gs.sign.sign_seven",
  signTypeEnter: "gs.signType.enter",
  signTypeRecv: "gs.signType.recv",
});

export { SIGN_PATCH_COST_ITEM_ID, loadSignConfig };

const STATE_PATHS = [
  ["$usrTot", "sign"],
  ["usrTot", "sign"],
  ["$usrTot", "usr", "sign"],
  ["usrTot", "usr", "sign"],
];

function toNumber(value, fallback = null) {
  if (value == null || value === "") return fallback;
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function parseTimeMs(value) {
  if (value == null || value === "") return null;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    return value < 1_000_000_000_000 ? value * 1000 : value;
  }
  if (typeof value === "object") return parseTimeMs(value.time ?? value.ms ?? null);
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function sameLocalDay(leftMs, rightMs) {
  const left = new Date(leftMs);
  const right = new Date(rightMs);
  return left.getFullYear() === right.getFullYear()
    && left.getMonth() === right.getMonth()
    && left.getDate() === right.getDate();
}

export function getSignState(sync) {
  for (const path of STATE_PATHS) {
    let cursor = sync;
    let ok = true;
    for (const key of path) {
      if (!cursor || typeof cursor !== "object") { ok = false; break; }
      cursor = cursor[key];
    }
    if (ok && cursor && typeof cursor === "object") {
      return { state: cursor, sourcePath: path.join(".") };
    }
  }
  return { state: null, sourcePath: null };
}

// 业务日口径必须走 time-authority，不允许自己 Date.now() 判定跨天。
function resolveSignTime(sync, options = {}) {
  const localNowMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
  const snapshot = getTimeAuthoritySnapshot(options.timeAuthority || sync?.$timeAuthority, {
    nowMs: localNowMs,
  });
  const trusted = Boolean(snapshot.trusted && Number.isFinite(snapshot.correctedNowMs));
  return {
    localNowMs,
    nowMs: trusted ? snapshot.correctedNowMs : localNowMs,
    timeTrusted: trusted,
    clockSource: trusted ? snapshot.clockSource : "local-fallback",
    timeAuthorityReason: trusted
      ? null
      : snapshot.reason || snapshot.rejectionReason || "no-trusted-time-authority",
  };
}

function readCounters(state) {
  const doneCount = toNumber(state?.doneCount, null);
  const patchCount = Array.isArray(state?.patches) ? state.patches.length : null;
  const recordRaw = Array.isArray(state?.gradeRecord) ? state.gradeRecord : null;
  const gradeRecord = new Set();
  for (const value of recordRaw || []) {
    const idx = toNumber(value, null);
    if (idx != null) gradeRecord.add(idx);
  }
  return {
    doneCount: doneCount != null && doneCount >= 0 ? doneCount : null,
    patchCount,
    gradeRecord,
    gradeRecordKnown: recordRaw != null,
  };
}

function buildGradeTiers(config, totalSignDays, gradeRecord, gradeRecordKnown) {
  return config.gradeTiers.map((tier) => {
    const received = gradeRecord.has(tier.gradeIdx);
    const enough = totalSignDays != null && totalSignDays >= tier.day;
    return {
      ...tier,
      received,
      claimable: gradeRecordKnown && enough && !received,
      reason: !gradeRecordKnown ? "grade-record-unknown"
        : received ? "already-received"
          : totalSignDays == null ? "sign-days-unknown"
            : enough ? "ready" : "not-enough-days",
    };
  });
}

// 免费可领动作只有两类：每日签到 + 累计档差集。补签/渠道/七日签到永不在此出现。
function buildPendingActions(status) {
  const actions = [];
  // patchDay:null 与官方正常签到一致（@1081858 的 sign(null)）；补签要花元宝，恒不下发。
  if (status.exists && status.signedToday === false) {
    actions.push({
      type: "signDaily", kind: "dailySign", iface: SIGN_IFACES.sign,
      args: { patchDay: null },
      reward: status.nextDailyTier
        ? { itemId: status.nextDailyTier.itemId, count: status.nextDailyTier.count }
        : null,
      reason: "not-signed-today",
    });
  }
  for (const tier of status.gradeTiers) {
    if (!tier.claimable) continue;
    actions.push({
      type: "signGradeReward", kind: "gradeReward", iface: SIGN_IFACES.recvGradeRwd,
      args: { gradeIdx: tier.gradeIdx }, gradeIdx: tier.gradeIdx, day: tier.day,
      reward: { itemId: tier.itemId, count: tier.count },
      reason: "grade-reached",
    });
  }
  return actions;
}

function buildNotices(status) {
  const notices = status.sevenDayNotice.map((notice) => ({ ...notice }));
  for (const tier of status.gradeTiers) {
    if (tier.received || tier.claimable || tier.reason !== "not-enough-days") continue;
    notices.push({
      kind: "gradeProgress", gradeIdx: tier.gradeIdx, day: tier.day, items: tier.items,
      remainingDays: Math.max(0, tier.day - status.totalSignDays),
    });
  }
  for (const tier of status.channelTiers) notices.push({ ...tier, kind: "channelSign" });
  return notices;
}

function describe(status) {
  if (!status.exists) return { status: "missing", statusText: "暂无签到数据" };
  if (status.pendingCount) return { status: "ready", statusText: `可领 ${status.pendingCount} 项` };
  if (status.signedToday === true) return { status: "done", statusText: "今日已签到" };
  return { status: "waiting", statusText: "等待签到" };
}

function describeReason(status) {
  if (!status.exists) return "尚未加载签到数据（需要 gs.sign.enterSign）";
  if (!status.configAvailable) return "缺少 c_sign 配置，档位未知，只签每日不领累计档";
  if (status.doneCount == null) return "累计签到天数未知，只签每日不领累计档";
  if (status.pendingCount) return status.statusText;
  if (status.signedToday === null) return "签到时间无法判定，本次不签";
  if (status.signedToday === true) return "今天已签，等待跨天刷新";
  return "等待下一次签到窗口";
}

// 把 $usrTot.sign 折算成判定所需的派生量（signDay / totalSignDays / signedToday / 累计档）。
function applySignState(status, config, state, nowMs) {
  const counters = readCounters(state);
  const rawTotal = counters.doneCount == null || counters.patchCount == null
    ? null
    : counters.doneCount + counters.patchCount;
  status.doneCount = counters.doneCount;
  status.patchCount = counters.patchCount;
  status.signDay = rawTotal == null ? null : rawTotal + 1;
  // 新周期第 1 天且今天未签：客户端把 doneCount/patches/gradeRecord 全按 0 处理。
  const newCycleReset = status.signDay === 1;
  status.totalSignDays = newCycleReset ? 0 : rawTotal;
  status.gradeTiers = buildGradeTiers(
    config, status.totalSignDays,
    newCycleReset ? new Set() : counters.gradeRecord, counters.gradeRecordKnown,
  );
  const signedAtMs = parseTimeMs(state.lTime);
  status.signedAtMs = signedAtMs;
  status.signedAtText = formatDateTime(signedAtMs == null ? null : new Date(signedAtMs));
  status.signedToday = signedAtMs == null ? null : sameLocalDay(signedAtMs, nowMs);
  status.nextDailyTier = config.dailyTiers.find((tier) => tier.day === status.signDay) || null;
}

export function summarizeSignStatus(sync, options = {}) {
  const config = loadSignConfig(
    options.configPath || process.env.STATIC_CONFIG_PATH || getDefaultSignConfigPath(),
  );
  const time = resolveSignTime(sync, options);
  const { state, sourcePath } = getSignState(sync);
  const status = {
    sourcePath,
    configAvailable: config.available,
    configSourcePath: config.sourcePath,
    nowMs: time.nowMs,
    localNowMs: time.localNowMs,
    timeTrusted: time.timeTrusted,
    clockSource: time.clockSource,
    timeAuthorityReason: time.timeAuthorityReason,
    circleDays: config.circleDays,
    newEndDay: config.newEndDay,
    circleEndDay: config.circleEndDay,
    patchCostItemId: config.patchCostItemId,
    patchEnables: config.patchEnables,
    sevenDayNotice: config.sevenDayNotice,
    channelTiers: config.channelTiers,
    exists: Boolean(state),
    signedToday: null,
    signedAtMs: null,
    signedAtText: "-",
    doneCount: null,
    patchCount: null,
    signDay: null,
    totalSignDays: null,
    nextDailyTier: null,
    gradeTiers: config.gradeTiers.map((tier) => ({
      ...tier, received: false, claimable: false,
      reason: state ? "unknown" : "state-missing",
    })),
    pendingActions: [],
    pendingCount: 0,
    notices: [],
  };
  if (state) applySignState(status, config, state, time.nowMs);
  status.pendingActions = buildPendingActions(status);
  status.pendingCount = status.pendingActions.length;
  status.notices = buildNotices(status);
  return { ...status, ...describe(status), reasonText: describeReason(status) };
}

export function getSignClaimActions(status) {
  if (!Array.isArray(status?.pendingActions)) return [];
  return status.pendingActions.map((action) => ({ ...action }));
}

// enterSign 是官方埋点入口（无 IArg schema）；同步数据缺失时用它补拉一次。
export function getSignEnterAction(status) {
  if (status?.exists) return null;
  return {
    type: "enterSign",
    kind: "signEnter",
    iface: SIGN_IFACES.enterSign,
    args: {},
    reason: "state-missing",
  };
}

export function buildSignPlan(sync, options = {}) {
  const status = summarizeSignStatus(sync, options);
  return {
    status,
    enter: getSignEnterAction(status),
    actions: getSignClaimActions(status),
    notices: Array.isArray(status.notices) ? status.notices : [],
  };
}
