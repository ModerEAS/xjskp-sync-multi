import assert from "node:assert/strict";
import test from "node:test";

const viewModule = await import("./system/public/team-order-view.js").catch(() => ({}));
const {
  TEAM_ORDER_VISIBLE_DAY_COUNT,
  getRecentCompletedTeamOrderGroups,
} = viewModule;

function localTimestamp(year, monthIndex, day, hour, minute = 0, second = 0) {
  return new Date(year, monthIndex, day, hour, minute, second).toISOString();
}

test("team-order view keeps exactly today plus the previous six local calendar days", () => {
  assert.equal(TEAM_ORDER_VISIBLE_DAY_COUNT, 7);
  assert.equal(typeof getRecentCompletedTeamOrderGroups, "function");

  const now = new Date(2026, 6, 30, 12, 0, 0);
  const items = [
    { runId: "today-early", finishedAt: localTimestamp(2026, 6, 30, 8) },
    { runId: "today-late", finishedAt: localTimestamp(2026, 6, 30, 11) },
    { runId: "yesterday", finishedAt: localTimestamp(2026, 6, 29, 23) },
    { runId: "oldest-visible", finishedAt: localTimestamp(2026, 6, 24, 0) },
    { runId: "too-old", finishedAt: localTimestamp(2026, 6, 23, 23, 59, 59) },
    { runId: "future", finishedAt: localTimestamp(2026, 6, 30, 13) },
    { runId: "unfinished", finishedAt: null },
    { runId: "invalid", finishedAt: "not-a-date" },
    { runId: "damaged", finishedAt: localTimestamp(2026, 6, 30, 10), readError: true },
  ];

  const groups = getRecentCompletedTeamOrderGroups(items, { now });

  assert.deepEqual(groups.map((group) => group.dateLabel), [
    "2026/07/30",
    "2026/07/29",
    "2026/07/24",
  ]);
  assert.deepEqual(groups[0].items.map((item) => item.runId), [
    "today-early",
    "today-late",
  ]);
  assert.deepEqual(groups.flatMap((group) => group.items.map((item) => item.runId)), [
    "today-early",
    "today-late",
    "yesterday",
    "oldest-visible",
  ]);
});

test("team-order view keeps all completed records in the same day group", () => {
  const now = new Date(2026, 6, 30, 23, 0, 0);
  const items = Array.from({ length: 5 }, (_, index) => ({
    runId: `same-day-${index + 1}`,
    finishedAt: localTimestamp(2026, 6, 30, index + 1),
  }));

  const groups = getRecentCompletedTeamOrderGroups(items, { now });

  assert.equal(groups.length, 1);
  assert.equal(groups[0].items.length, 5);
  assert.deepEqual(groups[0].items.map((item) => item.runId), [
    "same-day-1",
    "same-day-2",
    "same-day-3",
    "same-day-4",
    "same-day-5",
  ]);
});
