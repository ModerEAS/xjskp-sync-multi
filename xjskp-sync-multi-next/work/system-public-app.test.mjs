import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("system UI renders flower rack target from the current profile and ignores stale save responses", async () => {
  const app = await readFile("work/system/public/app.js", "utf8");
  const index = await readFile("work/system/public/index.html", "utf8");

  assert.match(app, /QUEUE_MODULE_GROUPS/);
  assert.match(index, /data-queue-tab/);
  assert.match(app, /function renderFlowerRackQueueCard\(/);
  assert.match(app, /profile\?\.settings\?\.flowerRackTargetArtId/);
  assert.match(app, /flowerRackTargetSelect/);
  assert.match(app, /updateProfileSettings\(\s*\{\s*flowerRackTargetArtId/s);
  assert.match(app, /const profileId = profile\.id/);
  assert.match(app, /state\.selectedProfileId !== profileId/);
});

test("system UI renders and validates per-profile pearl hire item reserve", async () => {
  const [app, styles] = await Promise.all([
    readFile("work/system/public/app.js", "utf8"),
    readFile("work/system/public/styles.css", "utf8"),
  ]);

  assert.match(app, /function renderPearlQueueCard\(/);
  assert.match(app, /pearlHireItemReserveCount/);
  assert.match(app, /pearlHireItemReserveInput/);
  assert.match(app, /Number\.isSafeInteger/);
  assert.match(app, /event\.target\.value\.trim\(\)/);
  assert.match(app, /珍珠雇佣卡保留量/);
  assert.match(app, /min="0"/);
  assert.match(app, /step="1"/);
  assert.match(styles, /\.queue-switch input\[type="number"\]/);
});

test("system UI renders an account-scoped 49/99 protection switch with confirmation and rollback", async () => {
  const [app, index] = await Promise.all([
    readFile("work/system/public/app.js", "utf8"),
    readFile("work/system/public/index.html", "utf8"),
  ]);

  assert.match(index, /id="teamOrderProtectionControl"/);
  assert.match(app, /teamOrderTriggerProtectionEnabled/);
  assert.match(app, /teamOrderProtectionToggle/);
  assert.match(app, /49\/99 组团触发保护/);
  assert.match(app, /confirm\("关闭 49\/99 组团触发保护/);
  assert.match(
    app,
    /updateProfileSettings\(\s*\{\s*teamOrderTriggerProtectionEnabled/s,
  );
  assert.match(app, /rollbackProfileSettingsUpdate/);
});

test("system UI prefers account-scoped in-memory team-order progress over unfinished archive files", async () => {
  const app = await readFile("work/system/public/app.js", "utf8");

  assert.match(app, /teamOrderStatus/);
  assert.match(app, /submittedCount/);
  assert.match(app, /refreshedCount/);
  assert.match(app, /errorCount/);
  assert.match(app, /completedOrderCount/);
  assert.match(app, /remainingMs/);
  assert.match(app, /paidRenewSkipped/);
});

test("system UI bootstraps a local session token and retries one invalid token response", async () => {
  const app = await readFile("work/system/public/app.js", "utf8");

  assert.match(app, /let localSessionToken = null/);
  assert.match(app, /async function getLocalSessionToken\(force = false\)/);
  assert.match(app, /fetch\("\/api\/session", \{ cache: "no-store" \}\)/);
  assert.match(app, /x-xjskp-session-token/);
  assert.match(app, /attempt === 0/);
  assert.match(app, /api\(path, options, 1\)/);
  assert.doesNotMatch(app, /api\(path, options, attempt \+ 1\)/);
});

test("system UI shows server before level, formats progress, and avoids duplicated flower rack notes", async () => {
  const app = await readFile("work/system/public/app.js", "utf8");
  const styles = await readFile("work/system/public/styles.css", "utf8");

  assert.match(app, /serverText/);
  assert.match(app, /formatAccountLevelProgress/);
  assert.match(app, /formatWanNumber/);
  assert.match(app, /renderQueueNote\(row\?\.rule/);
  assert.doesNotMatch(app, /shortenRule\(row\.rule\)/);
});

test("system UI formats every status resource count with four-digit comma groups", async () => {
  const app = await readFile("work/system/public/app.js", "utf8");

  for (const field of [
    "goldText",
    "pearlText",
    "flowerShopCoinText",
    "satinSilkText",
    "buildingMaterialText",
    "yuanbaoText",
  ]) {
    assert.match(app, new RegExp(`formatWanNumber\\(summary\\?\\.resources\\?\\.${field}\\)`));
  }
});

test("system UI keeps common automation monitor cards in a desktop 4 plus 3 grid", async () => {
  const app = await readFile("work/system/public/app.js", "utf8");
  const styles = await readFile("work/system/public/styles.css", "utf8");

  assert.match(app, /common:\s*\[\s*\{ label: "经验保护" \},[\s\S]*\{ label: "水车水滴"[\s\S]*\{ label: "挑水工水滴" \},[\s\S]*\{ label: "土地补种" \},[\s\S]*\{ label: "主线任务"[\s\S]*\{ label: "普通居民订单"[\s\S]*\{ label: "丝绸建材"/);
  assert.match(styles, /\.queue-matrix \.queue-card\s*\{\s*grid-column:\s*span 3;/);
  assert.doesNotMatch(styles, /\.queue-matrix-common \.queue-layout-common-4,[\s\S]*?grid-column:\s*span 6;/);
  assert.doesNotMatch(styles, /\.queue-matrix-secondary \.queue-layout-secondary-5\s*\{[\s\S]*?grid-column:\s*span (?:6|8);/);
});

test("system UI refreshes every 5 seconds and renders experience guard controls", async () => {
  const app = await readFile("work/system/public/app.js", "utf8");
  const styles = await readFile("work/system/public/styles.css", "utf8");

  assert.match(app, /setInterval\(\(\) => guardedRefreshAll\(\{\s*silent:\s*true\s*\}\),\s*5000\)/);
  assert.match(app, /let refreshInFlight = null/);
  assert.match(app, /if \(refreshInFlight\) return refreshInFlight/);
  assert.match(app, /function currentExperienceGuard\(/);
  assert.match(app, /experienceGuardBlocked/);
  assert.match(app, /const canRunNow = canOperate && !currentRun && Boolean\(profile\?\.serverIdx\) && !experienceGuardBlocked/);
  assert.match(app, /const canRunOrdersNow = canOperate && !currentRun && Boolean\(profile\?\.serverIdx\)/);
  assert.match(app, /\$\("ordersButton"\)\.disabled = actionPending \|\| !canRunOrdersNow/);
  assert.match(app, /experience-guard/);
  assert.match(app, /经验保护/);
  assert.match(styles, /\.account-level-summary span\.experience-guard/);
  assert.match(styles, /\.account-level-summary span\.experience-guard\.blocked/);
});

test("system UI default polling uses status payload logs and does not fetch logs separately", async () => {
  const app = await readFile("work/system/public/app.js", "utf8");

  assert.match(app, /logs: status\.logs \|\| status\.summary\?\.logs \|\| \[\]/);
  assert.doesNotMatch(app, /api\(`\/api\/profiles\/\$\{encodeURIComponent\(profileId\)\}\/logs`\)/);
});

test("system UI keeps per-profile run badges without bulk controls", async () => {
  const app = await readFile("work/system/public/app.js", "utf8");
  const index = await readFile("work/system/public/index.html", "utf8");
  const styles = await readFile("work/system/public/styles.css", "utf8");

  assert.doesNotMatch(app, /selectedProfileIds/);
  assert.doesNotMatch(index, /id="bulkStartButton"/);
  assert.doesNotMatch(index, /id="bulkStopButton"/);
  assert.doesNotMatch(index, /id="stopAllButton"/);
  assert.doesNotMatch(index, /id="bulkRunText"/);
  assert.doesNotMatch(app, /api\("\/api\/profiles\/bulk\/start"/);
  assert.doesNotMatch(app, /api\("\/api\/profiles\/bulk\/stop"/);
  assert.match(app, /function getProfileRun\(/);
  assert.match(app, /function getProfileLastExit\(/);
  assert.match(app, /function getProfileRunBadge\(/);
  assert.doesNotMatch(app, /data-profile-checkbox/);
  assert.match(app, /profile-run-badge/);
  assert.match(app, /activeByProfile/);
  assert.match(app, /currentProfileRun/);
  assert.doesNotMatch(app, /legacyConflict/);
  assert.match(app, /const canOperate = Boolean\(profile\?\.hasCredentials\)/);
  assert.match(app, /const canRunNow = canOperate && !currentRun/);
  assert.match(app, /const canRunOnceNow = canOperate && !currentRun/);
  assert.doesNotMatch(styles, /\.bulk-actions/);
  assert.match(styles, /\.profile-card\.running/);
  assert.match(styles, /\.profile-run-badge/);
});

test("system UI treats old status as stale after a newer task start or exit", async () => {
  const app = await readFile("work/system/public/app.js", "utf8");

  assert.match(app, /function getCurrentStatusStaleInfo\(/);
  assert.match(app, /function parseStatusTime\(/);
  assert.match(app, /最近状态早于本次启动\/退出，查看日志/);
  assert.match(app, /const staleStatus = getCurrentStatusStaleInfo\(\)/);
  assert.match(app, /!getCurrentStatusStaleInfo\(\)\s*&&\s*stopped\?\.reason === "session-expired"/s);
});

test("system UI keeps cyclic-note queue label out of fixed module groups", async () => {
  const app = await readFile("work/system/public/app.js", "utf8");

  assert.doesNotMatch(app, /common:\s*\[[\s\S]*?label:\s*["']花笺集芳["'][\s\S]*?\]/);
  assert.doesNotMatch(app, /secondary:\s*\[[\s\S]*?label:\s*["']花笺集芳["'][\s\S]*?\]/);
});

test("system UI selects queue modules through helper function", async () => {
  const app = await readFile("work/system/public/app.js", "utf8");

  assert.match(app, /function getQueueModulesForTab\(/);
  assert.ok((app.match(/getQueueModulesForTab\(/g) || []).length >= 2);
  assert.match(app, /const modules = getQueueModulesForTab\(/);
});

test("system UI includes cyclic note queue renderer hook", async () => {
  const app = await readFile("work/system/public/app.js", "utf8");

  assert.match(app, /function renderCyclicNoteQueueCard\(/);
  assert.match(app, /renderCyclicNoteQueueCard\(/);
});

test("system UI gates cyclic-note queue entry by known activity state or area", async () => {
  const app = await readFile("work/system/public/app.js", "utf8");

  assert.match(app, /function shouldShowCyclicNoteQueueCard\(/);
  assert.match(app, /const cyclicNote = state\.gardenData\?\.cyclicNote/);
  assert.match(app, /cyclicNote\?\.active/);
  assert.doesNotMatch(app, /cyclicNote\?\.exists\s*={1,3}\s*true/);
  assert.match(app, /(byArea\.has\(\s*["']花笺集芳["']\s*\)|area\s*={1,3}\s*["']花笺集芳["'])/);
});

test("system UI slices cyclic-note task slots to max three", async () => {
  const app = await readFile("work/system/public/app.js", "utf8");

  assert.match(app, /taskSlots\.slice\(0,\s*3\)/);
});

test("system UI does not expose forbidden cyclic-note action names", async () => {
  const app = await readFile("work/system/public/app.js", "utf8");
  const index = await readFile("work/system/public/index.html", "utf8");
  const forbiddenActionNames = [
    "recvTaskRwd",
    "cyclicNoteRecvTaskRwd",
    "cyclicNoteEnter",
    "autoReceiveCyclic",
  ];

  assert.doesNotMatch(index, /cyclicNote/i);
  for (const action of forbiddenActionNames) {
    assert.doesNotMatch(app, new RegExp(action));
  }
});

test("system UI disables duplicate task actions and only reports start after an active PID exists", async () => {
  const app = await readFile("work/system/public/app.js", "utf8");

  assert.match(app, /pendingAction/);
  assert.match(app, /const actionProfileId = profile\.id/);
  assert.match(app, /getProfileRun\(actionProfileId\)/);
  assert.match(app, /启动失败：会话失效，请先验证账号/);
  assert.match(app, /启动失败：未检测到运行中的任务/);
  assert.match(app, /Number\(result\?\.exitCode \?\? 0\) !== 0/);
  assert.doesNotMatch(app, /start:\s*"循环已启动。"/);
});

test("system UI guards refresh generations so stale polling cannot overwrite action state", async () => {
  const app = await readFile("work/system/public/app.js", "utf8");

  assert.match(app, /let refreshGeneration = 0/);
  assert.match(app, /function beginRefreshGeneration\(/);
  assert.match(app, /function isCurrentRefreshGeneration\(/);
  assert.match(app, /const snapshot = \{/);
  assert.match(app, /if \(!isCurrentRefreshGeneration\(generation\)\) return false/);
  assert.match(app, /Object\.assign\(state, snapshot\)/);
});

test("system UI separates successful action posts from post-action refresh failures", async () => {
  const app = await readFile("work/system/public/app.js", "utf8");

  assert.match(app, /async function refreshAfterAction\(/);
  assert.match(app, /操作已提交，但状态刷新失败/);
  assert.match(app, /const refreshOk = await refreshAfterAction\(\)/);
  assert.match(app, /showToast\(refreshOk \? "验证账号通过，已更新最近验证时间。" : "验证账号已提交成功，状态刷新失败，请稍后刷新。"\)/);
});

test("system UI polls after start until the same profile is active or a same-start exit appears", async () => {
  const app = await readFile("work/system/public/app.js", "utf8");

  assert.match(app, /async function waitForStartOutcome\(/);
  assert.match(app, /START_CONFIRM_POLL_ATTEMPTS/);
  assert.match(app, /START_CONFIRM_POLL_INTERVAL_MS/);
  assert.match(app, /lastExit\?\.startedAt === result\?\.startedAt/);
  assert.match(app, /return \{ state: "running", run \}/);
  assert.match(app, /return \{ state: "exited", lastExit \}/);
});

test("system UI reports validation session expiry as credential refresh instead of another validation", async () => {
  const app = await readFile("work/system/public/app.js", "utf8");

  assert.match(app, /formatValidationErrorMessage/);
  assert.match(app, /验证失败：会话已过期，请重新导入最新凭据/);
  assert.match(app, /label: "会话失效", detail: "需重导凭据"/);
  assert.doesNotMatch(app, /state\.validationError = err\.message \|\| "验证失败，请重新导入凭据。"/);
});
