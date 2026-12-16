// 前端静态源码的「快照读取器」。
//
// 背景：work/system-public-app.test.mjs 等测试是「按源码文本」断言的；
// work/system/public/ 下的前端文件按功能拆分成多个模块后，单个文件的文本
// 不再包含全部被断言内容。这里按「原文件中的先后顺序」把原文件与它拆分出的
// 兄弟模块拼成一个字符串，再交给原有断言 —— 断言内容一个字都不改。
//
// 顺序约定：拆分模块在前、原文件本体在最后；这样任何「在原文件里 A 在前、
// B 在后」的 indexOf/slice 断言在拼接后仍然成立。
import { readFile } from "node:fs/promises";

// app.js 及其拆分模块（按原 app.js 中的出现顺序，app.js 本体在最后）。
export const APP_SOURCE_FILES = [
  "work/system/public/app-config.js",
  "work/system/public/app-ui-copy.js",
  "work/system/public/app-event-wiring.js",
  "work/system/public/app-settings-change-handler.js",
  "work/system/public/app-refresh.js",
  "work/system/public/app-action-log.js",
  "work/system/public/app-alipay-login.js",
  "work/system/public/app-experience-guard.js",
  "work/system/public/app-messages.js",
  "work/system/public/app-profile-settings.js",
  "work/system/public/app-account-actions.js",
  "work/system/public/app-render.js",
  "work/system/public/app-settings-view.js",
  "work/system/public/app-queue-views.js",
  "work/system/public/app-queue-views-secondary.js",
  "work/system/public/app-queue-views-status.js",
  "work/system/public/app-team-order-views.js",
  "work/system/public/app-utils.js",
  "work/system/public/app.js",
];

// queue-dashboard-view.js 及其拆分模块（原文件顺序，本体在最后）。
// 注册表排在最前：它登记了每张卡的 key / 标题 / 尺寸，卡片各自的 build / patch 在后面的模块里。
export const QUEUE_DASHBOARD_SOURCE_FILES = [
  "work/system/public/queue-card-registry.js",
  "work/system/public/queue-dashboard-cards-reward.js",
  "work/system/public/queue-dashboard-cards-common.js",
  "work/system/public/queue-dashboard-card-experience-guard.js",
  "work/system/public/queue-dashboard-cards-secondary.js",
  "work/system/public/queue-dashboard-card-base.js",
  "work/system/public/queue-dashboard-dom.js",
  "work/system/public/queue-dashboard-view.js",
];

// styles.css 及其拆分出的分段文件（按 @import 的加载顺序，主文件在最后）。
export const STYLES_SOURCE_FILES = [
  "work/system/public/styles-tokens.css",
  "work/system/public/styles-base.css",
  "work/system/public/styles-account-layout.css",
  "work/system/public/styles-guard-summary.css",
  "work/system/public/styles-queue-cards.css",
  "work/system/public/styles-queue-cards-detail.css",
  "work/system/public/styles-settings.css",
  "work/system/public/styles-team-orders.css",
  "work/system/public/styles-dialogs.css",
  "work/system/public/styles-responsive.css",
  "work/system/public/styles-action-log.css",
  "work/system/public/styles.css",
];

export async function readSourceBundle(files) {
  const parts = await Promise.all(files.map((file) => readFile(file, "utf8")));
  return parts.join("\n");
}

export function readAppSource() {
  return readSourceBundle(APP_SOURCE_FILES);
}

export function readQueueDashboardSource() {
  return readSourceBundle(QUEUE_DASHBOARD_SOURCE_FILES);
}

export function readStylesSource() {
  return readSourceBundle(STYLES_SOURCE_FILES);
}
