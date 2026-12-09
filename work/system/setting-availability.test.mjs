import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import {
  SETTING_AVAILABILITY,
  getSettingAvailability,
  getSettingAvailabilityEntry,
  isSettingWired,
  listUnwiredSettingKeys,
} from "./setting-availability.mjs";
import {
  DEFAULT_PROFILE_SETTINGS,
  mergeProfileSettings,
  normalizeProfileSettings,
} from "./profile-store.mjs";
import { readAppSource, readQueueDashboardSource } from "../fixtures/public-source-bundle.mjs";

// 护栏测试：控制台「没接线的开关灰显不可选、接完线才让选」的机器保证。
// 判定依据只有一个：probe 字符串在自动化主循环 work/inspect-garden-dryrun.mjs 源码里出现的次数。
//   wired === false  ⇔  出现次数 === 0
// 一旦有人把某个功能真正接进主循环（import 并调用 run*ClaimRound / claim*Once 之类），
// probe 就会出现 ⇒ 本测试立刻变红 ⇒ 逼着人把 availability 里的 wired 改成 true，
// 用户才能真正点到那个开关。**不要**为了过测试去改 probe 或删断言。
const DRYRUN_PATH = "work/inspect-garden-dryrun.mjs";
// 判定口径不变：wired === false ⇔ probe 在「自动化主循环的源码」里出现 0 次。
// 但主循环已按业务域拆成多个模块（第一个模块 automation-settings-defaults.mjs 起），
// 设置读取/默认值/阈值这些「接线证据」不再全在 dryrun 单文件里。
// 所以「自动化主循环的源码」现在取「dryrun 本体 + 它直接 import 的本地模块」，
// 由 import 语句自动发现（不再手写模块清单，后续继续拆分也不会漏）。
// probe、计数函数、wired 判定规则一个字都没动。
const DRYRUN_PARTS = [await readFile(DRYRUN_PATH, "utf8")];
for (const match of DRYRUN_PARTS[0].matchAll(/from "(\.[^"]+)"/g)) {
  const specifier = match[1].split("?")[0];
  const localPath = path.posix.normalize(path.posix.join("work", specifier));
  if (!localPath.startsWith("work/") || !localPath.endsWith(".mjs")) continue;
  DRYRUN_PARTS.push(await readFile(localPath, "utf8"));
}
const dryrunSource = DRYRUN_PARTS.join("\n");

function countOccurrences(source, token) {
  if (typeof token !== "string" || token.length === 0) return 0;
  return source.split(token).length - 1;
}

test("护栏：每条 availability 的 wired 与 dryrun 源码里的接线证据严格一致", () => {
  const failures = [];
  for (const entry of SETTING_AVAILABILITY) {
    assert.equal(typeof entry.probe, "string", `${entry.key} 的 probe 必须是字符串`);
    assert.notEqual(entry.probe.length, 0, `${entry.key} 的 probe 不允许为空`);
    const count = countOccurrences(dryrunSource, entry.probe);
    if (entry.wired === false) {
      // 登记为「没接线」⇒ 源码里必须一次都找不到接线证据。
      if (count !== 0) {
        failures.push(
          `${entry.key}（${entry.label}）登记为 wired:false，但 ${DRYRUN_PATH} 里已出现接线证据 "${entry.probe}" ${count} 次`,
        );
      }
    } else {
      // 登记为「已接线」⇒ 源码里必须能找到接线证据（否则是谎报）。
      if (count === 0) {
        failures.push(
          `${entry.key}（${entry.label}）登记为 wired:true，但 ${DRYRUN_PATH} 里找不到接线证据 "${entry.probe}"`,
        );
      }
    }
  }
  assert.deepEqual(
    failures,
    [],
    `接线事实与源码不一致（接线完成/回退后必须同步改 work/system/setting-availability.mjs 的 wired）：\n${failures.join("\n")}`,
  );
});

test("availability 的键与 profile-store 设置白名单严格一一对应（防打错字、防漏登记）", () => {
  const whitelist = Object.keys(DEFAULT_PROFILE_SETTINGS);
  const registeredKeys = SETTING_AVAILABILITY.map((entry) => entry.key);

  assert.equal(
    new Set(registeredKeys).size,
    registeredKeys.length,
    "availability 表里有重复键",
  );
  for (const key of registeredKeys) {
    assert.ok(
      whitelist.includes(key),
      `availability 登记了 profile-store 白名单里不存在的键：${key}（打错字？）`,
    );
  }
  for (const key of whitelist) {
    assert.ok(
      registeredKeys.includes(key),
      `profile-store 白名单里的键 ${key} 没有在 availability 表登记：新增设置键必须同步登记「接线事实」`,
    );
  }
});

test("白名单里每个键要么 wired=true、要么登记为 wired=false，不允许漏掉没接线的键", () => {
  const byKey = new Map(SETTING_AVAILABILITY.map((entry) => [entry.key, entry]));
  for (const key of Object.keys(DEFAULT_PROFILE_SETTINGS)) {
    const entry = byKey.get(key);
    assert.ok(entry, `设置键 ${key} 未登记接线事实`);
    assert.equal(typeof entry.wired, "boolean", `${key} 的 wired 必须是布尔`);
    // 对外查询接口必须与表里登记一致（不会漏掉任何没接线的键）。
    assert.equal(isSettingWired(key), entry.wired === true, `isSettingWired(${key}) 与登记不一致`);
  }
  // listUnwiredSettingKeys 必须恰好等于表里 wired:false 的集合。
  const expectedUnwired = SETTING_AVAILABILITY
    .filter((entry) => entry.wired === false)
    .map((entry) => entry.key)
    .sort();
  assert.deepEqual([...listUnwiredSettingKeys()].sort(), expectedUnwired);
  // 未接线项必须有面向排障的 reason 文案；未接线项的默认值必须是 false。
  for (const key of listUnwiredSettingKeys()) {
    const entry = byKey.get(key);
    assert.equal(DEFAULT_PROFILE_SETTINGS[key], false, `未接线键 ${key} 的默认值必须 false`);
    assert.equal(typeof entry.reason, "string", `${key} 的 reason 必须是字符串`);
    assert.notEqual(entry.reason.length, 0, `${key} 的 reason 不允许为空`);
    assert.notEqual(entry.label.length, 0, `${key} 的 label 不允许为空`);
  }
});

test("getSettingAvailability 返回可序列化副本，未登记键默认按已接线处理", () => {
  const snapshot = getSettingAvailability();
  assert.equal(snapshot.length, SETTING_AVAILABILITY.length);
  assert.deepEqual(JSON.parse(JSON.stringify(snapshot)), snapshot);
  // 副本与内部常量隔离（服务端接口直接下发它，调用方改不到登记处）。
  assert.notEqual(snapshot[0], SETTING_AVAILABILITY[0]);
  snapshot[0].wired = !snapshot[0].wired;
  assert.equal(SETTING_AVAILABILITY[0].wired, true);
  // 未登记的键保持旧行为（可选），防止运行时把未知键误判为没接线。
  assert.equal(isSettingWired("__not_registered_setting__"), true);
  assert.equal(getSettingAvailabilityEntry("__not_registered_setting__"), null);
  assert.equal(getSettingAvailabilityEntry("claimMailRewards")?.wired, true);
});

test("未接线的键在 profile-store 的读/写两条路径里都被强制成 false", () => {
  for (const key of listUnwiredSettingKeys()) {
    // 无论文件里存的是什么（甚至显式 true），读出来的有效值都必须是 false。
    assert.equal(
      normalizeProfileSettings({ [key]: true })[key],
      false,
      `normalizeProfileSettings 必须把未接线键 ${key} 强制为 false`,
    );
    // 写入路径同样强制 false：不允许把 true 落到 profile 文件里（接线后会突然开始领东西）。
    assert.equal(
      mergeProfileSettings({}, { [key]: true })[key],
      false,
      `mergeProfileSettings 必须把未接线键 ${key} 强制为 false`,
    );
  }
  // 已接线的键不受影响（抽查默认开 / 默认关 / 枚举三类）。
  assert.equal(normalizeProfileSettings({ claimLevelSysReward: true }).claimLevelSysReward, true);
  assert.equal(normalizeProfileSettings({ claimMailRewards: true }).claimMailRewards, true);
  assert.equal(normalizeProfileSettings({ experienceGuardMode: "follow" }).experienceGuardMode, "follow");
  assert.equal(
    mergeProfileSettings({}, { claimLevelSysReward: true }).claimLevelSysReward,
    true,
  );
});

test("接线事实贯通服务端与前端：前端消费服务端 settingAvailability，不自己猜", async () => {
  const [serverSource, appSource, queueViewSource] = await Promise.all([
    readFile("work/system/server.mjs", "utf8"),
    // app.js / queue-dashboard-view.js 已按功能拆成 app-*.js / queue-dashboard-*.js，
    // 单个文件不再包含全部源码；这里按原文件顺序拼接后断言，断言内容保持不变。
    readAppSource(),
    readQueueDashboardSource(),
  ]);
  // 服务端：/api/profiles 响应附带 settingAvailability（只加不减，保持向后兼容）。
  assert.match(serverSource, /import \{ getSettingAvailability \} from "\.\/setting-availability\.mjs"/);
  assert.match(serverSource, /settingAvailability: getSettingAvailability\(\)/);
  // 前端：从服务端响应里取事实，并按 wired === false 判定；不允许写死键名清单。
  assert.match(appSource, /profilesData\?\.settingAvailability/);
  assert.match(appSource, /entry\.wired !== false/);
  assert.match(appSource, /尚未接线，暂不可选/);
  // 卡片：未更线的开关灰显 + 强制显示为关闭 + 写明原因。
  assert.match(queueViewSource, /view\.unwired\?\.\[item\.settingKey\]/);
  assert.match(
    queueViewSource,
    /setBooleanPropertyIfChanged\(\s*item\.toggle,\s*"disabled",\s*view\.disabled === true \|\| Boolean\(unwiredNotice\),\s*\)/,
  );
  assert.match(
    queueViewSource,
    /setBooleanPropertyIfChanged\(item\.toggle, "checked", !unwiredNotice && view\[name\] === true\)/,
  );
});
