export const TEAM_ORDER_VISIBLE_DAY_COUNT = 7;

export function getRecentTeamOrderCutoffMs(
  now = new Date(),
  dayCount = TEAM_ORDER_VISIBLE_DAY_COUNT,
) {
  const current = validDate(now);
  if (!current) return Number.NaN;
  const days = Math.max(1, Math.trunc(Number(dayCount) || TEAM_ORDER_VISIBLE_DAY_COUNT));
  const cutoff = new Date(
    current.getFullYear(),
    current.getMonth(),
    current.getDate(),
  );
  cutoff.setDate(cutoff.getDate() - (days - 1));
  return cutoff.getTime();
}

export function getRecentCompletedTeamOrderGroups(
  items,
  {
    now = new Date(),
    dayCount = TEAM_ORDER_VISIBLE_DAY_COUNT,
  } = {},
) {
  const current = validDate(now);
  if (!current) return [];
  const cutoffMs = getRecentTeamOrderCutoffMs(current, dayCount);
  const nowMs = current.getTime();
  const completed = (Array.isArray(items) ? items : [])
    .filter((item) => item?.readError !== true)
    .map((item) => ({
      item,
      finishedDate: validDate(item?.finishedAt),
    }))
    .filter(({ finishedDate }) => (
      finishedDate
      && finishedDate.getTime() >= cutoffMs
      && finishedDate.getTime() <= nowMs
    ))
    .sort((left, right) => right.finishedDate.getTime() - left.finishedDate.getTime());

  const groups = [];
  for (const entry of completed) {
    const dateLabel = localDateLabel(entry.finishedDate);
    let group = groups.at(-1);
    if (!group || group.dateLabel !== dateLabel) {
      group = { dateLabel, items: [] };
      groups.push(group);
    }
    group.items.push(entry.item);
  }
  for (const group of groups) {
    group.items.reverse();
  }
  return groups;
}

function validDate(value) {
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

function localDateLabel(date) {
  const year = String(date.getFullYear());
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}/${month}/${day}`;
}
