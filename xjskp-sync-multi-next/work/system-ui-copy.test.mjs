import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";

const publicDir = path.join(import.meta.dirname, "system", "public");
const mojibakePattern = /椴滆姳|璐﹀彿|鐘舶|鑷姩|閼奉|閸殀/;

test("console html uses readable Chinese wizard-first account copy", async () => {
  const html = await readFile(path.join(publicDir, "index.html"), "utf8");

  assert.match(html, /鲜花小镇自动化控制台/);
  assert.match(html, /账号启动向导/);
  assert.match(html, /一键迁移旧账号/);
  assert.match(html, /粘贴 cURL \/ HAR \/ 请求头/);
  assert.match(html, /只查订单/);
  assert.match(html, /双倍金币剩余/);
  assert.match(html, /ACCOUNTS/);
  assert.match(html, /IMPORT ACCOUNT/);
  assert.doesNotMatch(html, mojibakePattern);
});

test("console removes redundant visible English section labels and task hint row", async () => {
  const [html, script, styles] = await Promise.all([
    readFile(path.join(publicDir, "index.html"), "utf8"),
    readFile(path.join(publicDir, "app.js"), "utf8"),
    readFile(path.join(publicDir, "styles.css"), "utf8"),
  ]);

  assert.doesNotMatch(html, /XJSKP LOCAL CONSOLE/);
  assert.doesNotMatch(html, /ACCOUNT WIZARD/);
  assert.doesNotMatch(html, /TASK CONTROL/);
  assert.doesNotMatch(html, /LIVE SUMMARY/);
  assert.doesNotMatch(html, /AUTOMATION MATRIX/);
  assert.doesNotMatch(html, /id="systemState"/);
  assert.doesNotMatch(html, /class="run-params"/);
  assert.doesNotMatch(script, /\$\("systemState"\)/);
  assert.doesNotMatch(script, /\$\("safeHint"\)/);
  assert.doesNotMatch(styles, /\.run-params/);
  assert.match(styles, /\.shell\s*{[^}]*padding:\s*16px\s+0\s+22px/s);
  assert.match(styles, /\.topbar\s*{[^}]*margin-bottom:\s*10px/s);
  assert.match(styles, /\.task-panel\s*{[^}]*gap:\s*10px/s);
});

test("console script exposes legacy migration and validation workflow copy", async () => {
  const script = await readFile(path.join(publicDir, "app.js"), "utf8");

  assert.match(script, /api\/migration\/legacy-credentials/);
  assert.match(script, /迁移完成/);
  assert.match(script, /验证账号/);
  assert.match(script, /凭据完整/);
  assert.doesNotMatch(script, mojibakePattern);
});

test("console styles prevent cramped profile cards and support a wizard layout", async () => {
  const styles = await readFile(path.join(publicDir, "styles.css"), "utf8");

  assert.match(styles, /\.wizard-panel/);
  assert.match(styles, /\.profile-card/);
  assert.match(styles, /overflow-wrap:\s*anywhere/);
  assert.match(styles, /grid-template-columns:\s*minmax\(280px,\s*clamp\(300px,\s*22vw,\s*360px\)\)\s+minmax\(0,\s*1fr\)/);
  assert.match(styles, /\.profile-run-badge\s*{[^}]*overflow:\s*hidden/s);
  assert.match(styles, /\.profile-run-badge\s+span\s*{[^}]*text-overflow:\s*ellipsis/s);
});

test("console styles keep the live summary compact without fixed-width overflow", async () => {
  const styles = await readFile(path.join(publicDir, "styles.css"), "utf8");

  assert.match(styles, /\.summary-panel\s*{[^}]*align-self:\s*start/s);
  assert.match(styles, /\.summary-columns\s*{[^}]*gap:\s*8px/s);
  assert.match(styles, /\.summary-section\s*{[^}]*grid-template-columns:\s*64px\s+minmax\(0,\s*1fr\)/s);
  assert.match(styles, /\.summary-section\.resource-section/s);
  assert.match(styles, /\.summary-panel\s+\.metric-grid\s*{[^}]*grid-template-columns:\s*repeat\(auto-fit,\s*minmax\(86px,\s*1fr\)\)/s);
  assert.match(styles, /\.resource-grid,\s*[\r\n]+\.risk-grid\s*{[^}]*grid-template-columns:\s*repeat\(auto-fit,\s*minmax\(118px,\s*1fr\)\)/s);
  assert.match(styles, /\.land-section\s+\.countdown\s*{[^}]*grid-column:\s*1\s*\/\s*-1/s);
  assert.match(styles, /\.land-section\s+\.countdown\s*{[^}]*overflow-wrap:\s*anywhere/s);
  assert.match(styles, /\.metric\s*{[^}]*min-height:\s*32px/s);
  assert.match(styles, /\.summary-panel\s+\.metric\s*{[^}]*display:\s*flex/s);
  assert.match(styles, /\.summary-panel\s+\.metric\s+strong\s*{[^}]*overflow-wrap:\s*anywhere/s);
});

test("console styles keep the account panel compact for multiple profiles", async () => {
  const [script, styles] = await Promise.all([
    readFile(path.join(publicDir, "app.js"), "utf8"),
    readFile(path.join(publicDir, "styles.css"), "utf8"),
  ]);

  assert.match(script, /formatCompactDateTime/);
  assert.match(script, /缺 \$\{profile\.missingFields\?\.length \|\| 0\} 项/);
  assert.match(styles, /grid-template-columns:\s*minmax\(280px,\s*clamp\(300px,\s*22vw,\s*360px\)\)\s+minmax\(0,\s*1fr\)/);
  assert.match(styles, /\.account-panel\s*{[^}]*overflow:\s*hidden/s);
  assert.match(styles, /\.account-panel\s*{[^}]*grid-template-rows:\s*auto\s+auto\s+auto\s+minmax\(0,\s*1fr\)\s+auto/s);
  assert.match(styles, /\.profile-list\s*{[^}]*max-height:\s*none/s);
  assert.match(styles, /\.profile-list\s*{[^}]*min-height:\s*0/s);
  assert.match(styles, /\.profile-list\s*{[^}]*align-content:\s*start/s);
  assert.match(styles, /\.profile-list\s*{[^}]*grid-auto-rows:\s*max-content/s);
  assert.match(styles, /\.profile-list\s*{[^}]*overflow-y:\s*auto/s);
  assert.match(styles, /\.profile-card\s*{[^}]*min-height:\s*58px/s);
  assert.match(styles, /\.profile-card\s*{[^}]*align-self:\s*start/s);
  assert.match(styles, /\.wizard-panel\s*{[^}]*padding:\s*10px\s+12px/s);
  assert.match(styles, /\.task-panel\s+\.profile-chip\s*{[^}]*text-overflow:\s*ellipsis/s);
});

test("console lays out account sidebar, right workspace, and removes inline detail tabs", async () => {
  const [html, styles] = await Promise.all([
    readFile(path.join(publicDir, "index.html"), "utf8"),
    readFile(path.join(publicDir, "styles.css"), "utf8"),
  ]);

  const accountPanelStart = html.indexOf('<aside class="panel account-panel">');
  const rightWorkspaceStart = html.indexOf('<section class="right-workspace">');
  const topWorkspaceStart = html.indexOf('<section class="top-workspace">');
  const taskPanelStart = html.indexOf('<section class="panel task-panel">');
  const taskPanelEnd = html.indexOf("</section>", taskPanelStart);
  const summaryPanelStart = html.indexOf('<aside class="panel summary-panel">');
  const accountLevelSummary = html.indexOf('<div id="accountLevelSummary"', taskPanelStart);
  const artifactLinks = html.indexOf('<div id="artifactLinks"', taskPanelStart);
  const monitorPanelStart = html.indexOf('<section class="monitor-panel">');

  assert.ok(accountPanelStart >= 0, "account panel is present");
  assert.ok(rightWorkspaceStart > accountPanelStart, "right workspace is beside account panel");
  assert.ok(topWorkspaceStart > rightWorkspaceStart, "top workspace is inside right workspace");
  assert.ok(taskPanelStart >= 0, "task panel is present");
  assert.ok(summaryPanelStart > taskPanelStart, "summary panel is in the right-side top row");
  assert.ok(accountLevelSummary > taskPanelStart, "account level summary is inside task panel");
  assert.ok(artifactLinks > accountLevelSummary, "artifact links are below account level summary");
  assert.ok(artifactLinks < taskPanelEnd, "artifact links are inside task panel");
  assert.ok(monitorPanelStart > summaryPanelStart, "monitor panel is below top workspace");
  assert.doesNotMatch(html, /id="detailTabs"/);
  assert.doesNotMatch(html, /id="tabContent"/);
  assert.match(styles, /\.right-workspace\s*{[^}]*grid-template-rows:\s*auto\s+minmax\(360px,\s*auto\)/s);
  assert.doesNotMatch(styles, /\.right-workspace\s*{[^}]*overflow:\s*hidden/s);
  assert.match(styles, /\.top-workspace\s*{[^}]*grid-template-columns:\s*minmax\(0,\s*1\.12fr\)\s+minmax\(320px,\s*0\.88fr\)/s);
  assert.match(styles, /\.monitor-panel\s*{[^}]*margin-top:\s*0/s);
  assert.match(styles, /\.queue-matrix\s*{[^}]*grid-template-columns:\s*repeat\(12,\s*minmax\(0,\s*1fr\)\)/s);
  assert.match(styles, /\.task-artifact-links/);
  assert.match(styles, /\.task-artifact-links\s+a\s*{[^}]*min-height:\s*30px/s);
});

test("console monitor uses common, secondary, and team-order tabs", async () => {
  const [html, script, styles] = await Promise.all([
    readFile(path.join(publicDir, "index.html"), "utf8"),
    readFile(path.join(publicDir, "app.js"), "utf8"),
    readFile(path.join(publicDir, "styles.css"), "utf8"),
  ]);

  assert.match(html, /id="queueTabs"/);
  assert.match(html, /data-queue-tab="common"[^>]*aria-selected="true"[^>]*>常用/);
  assert.match(html, /data-queue-tab="secondary"[^>]*>不常用/);
  assert.match(html, /data-queue-tab="team-orders"[^>]*>组团订单/);
  assert.match(html, /id="teamOrderPanel"[^>]*class="team-order-console"[^>]*hidden/);
  assert.ok(
    html.indexOf('id="teamOrderPanel"') > html.indexOf('<section class="monitor-panel">'),
    "team-order panel must live inside automation monitor",
  );
  assert.equal((html.match(/class="team-order-console"/g) || []).length, 1);
  assert.match(script, /queueTab:\s*"common"/);
  assert.match(script, /QUEUE_TAB_KEYS\s*=\s*new Set\(\["common",\s*"secondary",\s*"team-orders"\]\)/);
  assert.match(script, /const teamOrdersActive = activeTab === "team-orders"/);
  assert.match(script, /\$\("queueMatrix"\)\.hidden = teamOrdersActive/);
  assert.match(script, /\$\("teamOrderPanel"\)\.hidden = !teamOrdersActive/);
  assert.match(script, /QUEUE_MODULE_GROUPS\s*=\s*{[\s\S]*common:\s*\[[\s\S]*水车水滴[\s\S]*挑水工水滴[\s\S]*普通居民订单[\s\S]*丝绸建材[\s\S]*经验保护[\s\S]*土地补种[\s\S]*主线任务/s);
  assert.match(script, /secondary:\s*\[[\s\S]*宫廷订单[\s\S]*顾客订单[\s\S]*公会土地[\s\S]*花架金币[\s\S]*珍珠采集[\s\S]*材料商城/s);
  assert.match(script, /QUEUE_MODULE_GROUPS\[activeTab\]/);
  assert.match(script, /queue-matrix-\$\{activeTab\}/);
  assert.match(script, /updateQueueTabs\(activeTab\)/);
  assert.match(styles, /\.queue-tabs\s*{/);
  assert.match(styles, /\.queue-tabs\s+button\.active/);
  assert.match(styles, /\.team-order-console\[hidden\]\s*{\s*display:\s*none/);
  assert.match(html, /仅显示最近 7 天的完成记录，硬盘归档与日志保持不变/);
  assert.doesNotMatch(html, /id="teamOrderCurrent"|id="teamOrderRecent"/);
  assert.doesNotMatch(html, /id="teamOrderPrevButton"|id="teamOrderNextButton"/);
  assert.match(styles, /\.team-order-day-group\s*{[^}]*grid-template-columns:\s*92px\s+minmax\(0,\s*1fr\)/s);
  assert.match(styles, /\.team-order-day-grid\s*{[^}]*grid-template-columns:\s*repeat\(4,\s*minmax\(0,\s*1fr\)\)/s);
  assert.match(styles, /\.queue-matrix\s+\.queue-card\s*{[\s\S]*grid-column:\s*span\s+3/s);
  assert.doesNotMatch(styles, /\.queue-matrix-common\s+\.queue-layout-common-4[\s\S]*grid-column:\s*span\s+6/s);
  assert.doesNotMatch(styles, /\.queue-matrix-secondary\s+\.queue-layout-secondary-5[\s\S]*grid-column:\s*span\s+(?:6|8)/s);
});

test("console monitor uses queue data without inline detail tab rendering code", async () => {
  const script = await readFile(path.join(publicDir, "app.js"), "utf8");

  assert.doesNotMatch(script, /renderTabs/);
  assert.doesNotMatch(script, /detailTabs/);
  assert.match(script, /function renderQueue\(\)/);
  assert.match(script, /state\.status\?\.queue/);
  assert.match(script, /\$\("queueMatrix"\)\.innerHTML/);
  assert.match(script, /doubleGoldRemainingText/);
  assert.doesNotMatch(script, /nextRunText"\)\.textContent = state\.status\?\.land\?\.nextMatureText/);
  assert.match(script, /row\?\.rule/);
  assert.match(script, /queue-empty/);
});

test("console monitor maps queue aliases and shows waterwheel and satin material data", async () => {
  const [script, styles] = await Promise.all([
    readFile(path.join(publicDir, "app.js"), "utf8"),
    readFile(path.join(publicDir, "styles.css"), "utf8"),
  ]);

  assert.match(script, /aliases:\s*\[\s*"水车水桶"\s*\]/);
  assert.match(script, /aliases:\s*\[\s*"丝绸\/建材"\s*\]/);
  assert.match(script, /waterDropText/);
  assert.match(script, /waterDropNextRestoreText/);
  assert.match(script, /waterwheelRemainingBucketCount/);
  assert.match(script, /waterwheelMaxBucketCount/);
  assert.match(script, /waterwheelNextBucketNo/);
  assert.match(script, /satinSilkText/);
  assert.match(script, /buildingMaterialText/);
  assert.match(script, /specialOrders\?\.satin/);
  assert.match(script, /specialOrders\?\.decorate/);
  assert.match(script, /completedCount/);
  assert.match(script, /dailyLimit/);
  assert.match(script, /formatOrderCompletion/);
  assert.match(script, /remainingText/);
  assert.match(script, /formatOrderCooldown/);
  assert.match(script, /function formatOrderCooldown\(order\)\s*{\s*if \(order\?\.isVideo\) return "视频订单";\s*if \(order\?\.dailyLimitReached/s);
  assert.match(script, /丝绸完成/);
  assert.match(script, /建材完成/);
  assert.match(script, /丝绸冷却/);
  assert.match(script, /建材冷却/);
  assert.match(script, /queue-stats/);
  assert.match(script, /queue-stat/);
  assert.match(styles, /\.queue-stats\s*{/);
  assert.match(styles, /\.queue-stat\s*{/);
  assert.match(styles, /@media\s*\(min-width:\s*1241px\)/);
  assert.doesNotMatch(styles, /html,\s*body\s*{[^}]*overflow:\s*hidden/s);
  assert.match(styles, /\.shell\s*{[^}]*height:\s*100vh/s);
  assert.match(styles, /\.queue-matrix\s*{[^}]*overflow-y:\s*auto/s);
});

test("console styles include responsive overflow guardrails across desktop and mobile", async () => {
  const styles = await readFile(path.join(publicDir, "styles.css"), "utf8");

  assert.match(styles, /body\s*{[^}]*overflow-x:\s*hidden/s);
  assert.match(styles, /\.topbar-actions\s*>\s*\*\s*{[^}]*min-width:\s*0/s);
  assert.match(styles, /\.task-grid\s*{[^}]*grid-template-columns:\s*repeat\(auto-fit,\s*minmax\(min\(150px,\s*100%\),\s*1fr\)\)/s);
  assert.match(styles, /\.queue-card\s*>\s*\*\s*{[^}]*min-width:\s*0/s);
  assert.match(styles, /\.queue-switch\s+span\s*{[^}]*white-space:\s*normal/s);
  assert.match(styles, /\.queue-stat\s+strong\s*{[^}]*overflow-wrap:\s*anywhere/s);
  assert.match(styles, /@media\s*\(max-width:\s*1500px\)/);
  assert.match(styles, /@media\s*\(max-width:\s*1180px\)/);
  assert.match(styles, /@media\s*\(max-width:\s*720px\)/);
});

test("console styles expand high-resolution layouts and avoid desktop monitor clipping", async () => {
  const styles = await readFile(path.join(publicDir, "styles.css"), "utf8");

  assert.match(styles, /\.shell\s*{[^}]*width:\s*min\(1840px,\s*calc\(100vw - 32px\)\)/s);

  const highResStart = styles.indexOf("@media (min-width: 1920px)");
  assert.ok(highResStart > 0, "expected a 1920px+ high-resolution layout media query");
  const highResEnd = styles.indexOf("@media (min-width: 2100px)", highResStart);
  assert.ok(highResEnd > highResStart, "expected a 2100px+ ultrawide layout after the 1920px+ rules");
  const highResRules = styles.slice(highResStart, highResEnd);

  assert.match(highResRules, /\.shell\s*{[^}]*width:\s*min\(1880px,\s*calc\(100vw - 48px\)\)/s);
  assert.match(highResRules, /\.dashboard-grid\s*{[^}]*grid-template-columns:\s*minmax\(320px,\s*clamp\(340px,\s*19vw,\s*420px\)\)\s+minmax\(0,\s*1fr\)/s);
  assert.match(highResRules, /\.monitor-panel\s*{[^}]*max-height:\s*none[^}]*overflow:\s*visible/s);
  assert.match(highResRules, /\.queue-matrix\s*{[^}]*overflow-y:\s*visible[^}]*padding-right:\s*0/s);
  assert.match(highResRules, /\.queue-card\s+em\s*{[^}]*-webkit-line-clamp:\s*4/s);

  const ultrawideRules = styles.slice(highResEnd);
  assert.match(ultrawideRules, /\.shell\s*{[^}]*width:\s*min\(2240px,\s*calc\(100vw - 64px\)\)/s);
  assert.match(ultrawideRules, /\.queue-matrix\s*{[^}]*grid-template-columns:\s*repeat\(12,\s*minmax\(0,\s*1fr\)\)/s);
  assert.doesNotMatch(ultrawideRules, /\.queue-matrix-common\s+\.queue-layout-common-4[\s\S]*grid-column:\s*span\s+8/s);
  assert.doesNotMatch(ultrawideRules, /\.queue-matrix-secondary\s+\.queue-layout-secondary-5[\s\S]*grid-column:\s*span\s+8/s);
});

test("console monitor renders six compact ordinary resident order slots", async () => {
  const [script, styles] = await Promise.all([
    readFile(path.join(publicDir, "app.js"), "utf8"),
    readFile(path.join(publicDir, "styles.css"), "utf8"),
  ]);
  const ordinarySlots = script.slice(
    script.indexOf("function renderOrdinaryResidentOrderSlots"),
    script.indexOf("function renderOrdinaryResidentQueueCard"),
  );
  const ordinaryCard = script.slice(
    script.indexOf("function renderOrdinaryResidentQueueCard"),
    script.indexOf("function renderMainTaskQueueCard"),
  );

  assert.match(script, /renderOrdinaryResidentQueueCard/);
  assert.match(script, /ordinaryResidentOrders/);
  assert.match(script, /readyCount/);
  assert.match(script, /pendingAutoSubmitActions/);
  assert.match(script, /updateProfileSettings/);
  assert.match(script, /api\/profiles\/\$\{encodeURIComponent\(profileId\)\}\/settings/);
  assert.match(script, /autoSubmitOrdinaryResidentOrdersForLevelUp/);
  assert.match(script, /pearlHireItemReserveCount/);
  assert.match(script, /pearlHireItemReserveInput/);
  assert.match(script, /teamOrderTriggerProtectionEnabled/);
  assert.match(script, /teamOrderProtectionToggle/);
  assert.match(script, /49\/99 组团触发保护/);
  assert.match(script, /珍珠雇佣卡保留量/);
  assert.match(script, /levelUpAutoSubmitEnabled/);
  assert.match(script, /ordinaryAutoSubmitToggle/);
  assert.match(script, /mainTaskStatusAfter/);
  assert.match(script, /ordinaryResidentOrderGateReason/);
  assert.match(script, /formatOrdinaryResidentGateReason/);
  assert.match(script, /const ORDINARY_RESIDENT_ORDER_SLOT_COUNT = 6/);
  assert.match(ordinarySlots, /Array\.from\(\{\s*length:\s*ORDINARY_RESIDENT_ORDER_SLOT_COUNT\s*\}/);
  assert.match(ordinarySlots, /order\.isVideo/);
  assert.match(ordinarySlots, /视频订单/);
  assert.match(ordinarySlots, /order\.refillPending/);
  assert.match(ordinarySlots, /等待补位/);
  assert.match(ordinarySlots, /等待服务端补位/);
  assert.match(ordinarySlots, /requirement\.name/);
  assert.match(ordinarySlots, /\$\{name\}\*\$\{need\}/);
  assert.match(ordinaryCard, /autoSubmitOrdinaryResidentOrdersForLevelUp/);
  assert.match(ordinaryCard, /levelUpAutoSubmitEnabled/);
  assert.match(ordinaryCard, /今日完成/);
  assert.match(ordinaryCard, /可完成/);
  assert.match(ordinaryCard, /放行原因/);
  assert.match(script, /等级提升主线未完成/);
  assert.match(ordinaryCard, /renderOrdinaryResidentOrderSlots\(ordinaryResidentOrders\.orders\)/);
  assert.doesNotMatch(ordinaryCard, /<small>/);
  assert.doesNotMatch(ordinaryCard, /renderQueueNote/);
  assert.doesNotMatch(ordinaryCard, /ruleText/);
  assert.doesNotMatch(ordinaryCard, /\["自动提交"/);
  assert.doesNotMatch(ordinaryCard, /\["主线 type"/);
  assert.doesNotMatch(ordinaryCard, /\["剩余"/);
  assert.match(styles, /\.queue-switch/);
  assert.match(styles, /\.queue-card\.blocked/);
  assert.match(styles, /\.ordinary-resident-order-slots\s*{[^}]*grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)/s);
  assert.match(styles, /\.ordinary-resident-order-slot/);
});

test("console task panel shows account level and experience above artifact links", async () => {
  const [html, script, styles] = await Promise.all([
    readFile(path.join(publicDir, "index.html"), "utf8"),
    readFile(path.join(publicDir, "app.js"), "utf8"),
    readFile(path.join(publicDir, "styles.css"), "utf8"),
  ]);

  assert.match(html, /id="accountLevelSummary"/);
  assert.match(script, /renderAccountLevelSummary/);
  assert.match(script, /accountLevel/);
  assert.match(script, /progressText/);
  assert.match(styles, /\.account-level-summary/);
  assert.ok(html.indexOf("accountLevelSummary") < html.indexOf("artifactLinks"));
});

test("console monitor shows actionable main task details instead of generic queue text", async () => {
  const script = await readFile(path.join(publicDir, "app.js"), "utf8");

  assert.match(script, /renderMainTaskQueueCard/);
  assert.match(script, /mainTaskStatus/);
  assert.match(script, /taskId/);
  assert.match(script, /taskType/);
  assert.match(script, /desc/);
  assert.match(script, /progressText/);
  assert.match(script, /remainingValue/);
  assert.match(script, /canReceive/);
  assert.match(script, /任务详情/);
  assert.match(script, /还差/);
  assert.match(script, /可领取/);
  assert.match(script, /当前主线任务是种植任务，自动化会等土地成熟\/空地出现后继续推进；当前不可领取/);
});

test("console surfaces login-state auto stop without marking credentials missing", async () => {
  const [html, script, styles] = await Promise.all([
    readFile(path.join(publicDir, "index.html"), "utf8"),
    readFile(path.join(publicDir, "app.js"), "utf8"),
    readFile(path.join(publicDir, "styles.css"), "utf8"),
  ]);

  assert.match(html, /id="automationStopBanner"/);
  assert.match(script, /getLoginStopInfo/);
  assert.match(script, /已自动停止：登录态失效/);
  assert.match(script, /账号可能在手机端登录，建议先验证账号，再重新启动循环。/);
  assert.match(script, /登录态/);
  assert.match(script, /已失效/);
  assert.match(script, /待验证/);
  assert.match(script, /手机端登录/);
  assert.match(script, /验证账号/);
  assert.match(styles, /\.automation-stop-banner/);
  assert.match(styles, /\.automation-stop-banner\.visible/);
});
