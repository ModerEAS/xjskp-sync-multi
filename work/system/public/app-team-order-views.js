// 控制台团队订单与账号等级展示：等级摘要、产物链接、团队订单归档渲染。
import { TEAM_ORDER_VISIBLE_DAY_COUNT, getRecentCompletedTeamOrderGroups } from "./team-order-view.js";
// 依赖由 app.js 统一注入（拆分前这些名字都是 app.js 的模块级绑定）。
let artifactUrl, currentProfile, emptyTeamOrderPage, formatAccountLevelProgress,
  formatAccountServerValue, formatTime, formatWanNumber, state, teamOrderArchive,
  upperDashboard, valueOrDash;
export function setDeps(next) {
  ({
    artifactUrl, currentProfile, emptyTeamOrderPage, formatAccountLevelProgress,
    formatAccountServerValue, formatTime, formatWanNumber, state,
    teamOrderArchive, upperDashboard, valueOrDash,
  } = next);
}

function renderAccountLevelSummary() {
  const accountLevel = state.status?.accountLevel
    || state.gardenData?.summary?.accountLevel
    || state.gardenData?.accountLevel
    || null;
  upperDashboard.renderAccountLevel({
    server: formatAccountServerValue(accountLevel),
    level: valueOrDash(accountLevel?.level),
    experience: formatAccountLevelProgress(accountLevel || {}),
  });
}

function renderArtifactLinks() {
  const profile = currentProfile();
  upperDashboard.renderArtifacts({
    visible: Boolean(profile),
    statusPageHref: profile ? artifactUrl("garden-status.html") : null,
    statusJsonHref: profile ? artifactUrl("garden-status.json") : null,
    orderJsonHref: profile ? artifactUrl("order-status.json") : null,
  });
}

function renderTeamOrders() {
  const profile = currentProfile();
  const page = state.teamOrders || emptyTeamOrderPage();
  const items = Array.isArray(page.items)
    ? page.items.filter((item) => item?.profileId === state.selectedProfileId)
    : [];
  const groups = getRecentCompletedTeamOrderGroups(items);
  const visibleCount = groups.reduce((count, group) => count + group.items.length, 0);
  teamOrderArchive.render({
    loading: state.teamOrderLoading,
    error: state.teamOrderLoadError || "",
    profileId: profile?.id || null,
    dayCount: String(TEAM_ORDER_VISIBLE_DAY_COUNT),
    visibleCount: String(visibleCount),
    groups: groups.map((group) => ({
      dateLabel: group.dateLabel,
      count: String(group.items.length),
      items: group.items.map(buildTeamOrderArchiveItemView),
    })),
  });
}

function buildTeamOrderArchiveItemView(item) {
  const reward = item?.reward?.calculated || item?.reward || {};
  const displayedReward = reward.displayed || {};
  return {
    runId: item?.runId || null,
    finishedAt: item?.finishedAt || null,
    timeText: formatTime(item?.finishedAt),
    paidRenew: item?.paidRenew === true,
    renewalText: item?.paidRenew === true ? "元宝续开" : "普通轮",
    htmlName: item?.htmlName || null,
    submitted: valueOrDash(item?.submittedCount ?? 0),
    refreshed: valueOrDash(item?.refreshedCount ?? 0),
    skipped: valueOrDash(item?.skippedCount ?? 0),
    experience: formatWanNumber(reward.exp ?? displayedReward[2] ?? null),
    gold: formatWanNumber(reward.gold ?? displayedReward[11] ?? null),
  };
}

export {
  renderAccountLevelSummary, renderArtifactLinks, renderTeamOrders, buildTeamOrderArchiveItemView,
};
