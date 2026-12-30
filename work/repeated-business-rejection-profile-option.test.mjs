import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import { DEFAULT_PROFILE_SETTINGS as WORKER_DEFAULTS } from "./automation-settings-defaults.mjs";
import { normalizeProfileSettings as normalizeWorker } from "./automation-settings-normalize.mjs";
import { isBusinessRejectionBreakerEnabledForProfile } from "./automation-settings-readers.mjs";
import { DEFAULT_PROFILE_SETTINGS as ADMIN_DEFAULTS, PROFILE_SETTINGS_CANONICAL_KEYS, PROFILE_SETTING_INPUT_KEYS } from "./system/profile-settings-defaults.mjs";
import { mergeProfileSettings, normalizeProfileSettings as normalizeAdmin } from "./system/profile-settings-merge.mjs";
import { canonicalizeProfileSettingsPatch } from "./system/profile-settings-protocol.mjs";
import { SETTING_AVAILABILITY } from "./system/setting-availability.mjs";

const KEY = "businessRejectionBreakerEnabled";
const READER_PATH = fileURLToPath(new URL("./automation-settings-readers.mjs", import.meta.url));
const MAIN_PATH = fileURLToPath(new URL("./inspect-garden-dryrun.mjs", import.meta.url));

function tempSettings(t, raw) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rbrb-profile-option-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "settings.json");
  if (raw !== undefined) fs.writeFileSync(file, typeof raw === "string" ? raw : JSON.stringify(raw));
  return file;
}

// 模拟控制台启动的新 worker：独立 Node 进程只有该进程的环境，不共享父进程导入缓存。
function readFreshProcess(settingsPath, legacyEnv) {
  const script = `import { isBusinessRejectionBreakerEnabledForProfile as enabled } from ${JSON.stringify(pathToFileURL(READER_PATH).href)}; process.stdout.write(JSON.stringify({ enabled: enabled() }));`;
  const result = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    encoding: "utf8",
    timeout: 15000,
    env: {
      ...process.env,
      PROFILE_SETTINGS_PATH: settingsPath,
      PROFILE_ID: "synthetic-worker",
      ...(legacyEnv === undefined ? {} : { AUTO_BUSINESS_REJECTION_BREAKER: legacyEnv }),
    },
  });
  assert.equal(result.status, 0, `新 worker 读取设置失败：${result.stderr}`);
  return JSON.parse(result.stdout).enabled;
}

test("新 opt-in 键在两套默认值里均为 false，并被正式设置协议与可用性表接纳", () => {
  assert.equal(WORKER_DEFAULTS[KEY], false);
  assert.equal(normalizeWorker().businessRejectionBreakerEnabled, false);
  assert.equal(ADMIN_DEFAULTS[KEY], false);
  assert.ok(PROFILE_SETTINGS_CANONICAL_KEYS.includes(KEY));
  assert.ok(PROFILE_SETTING_INPUT_KEYS.includes(KEY));
  const entry = SETTING_AVAILABILITY.find((item) => item.key === KEY);
  assert.ok(entry, "新设置键必须在可用性表登记");
  assert.equal(entry.wired, true);
});

test("worker 与 admin 规范化只在严格布尔 true 时开启，其余全部回退 false", () => {
  for (const invalid of [undefined, null, false, "true", "false", 1, 0, {}, [], "1"]) {
    assert.equal(normalizeWorker({ [KEY]: invalid }).businessRejectionBreakerEnabled, false);
    assert.equal(normalizeAdmin({ [KEY]: invalid }).businessRejectionBreakerEnabled, false);
  }
  assert.equal(normalizeWorker({ [KEY]: true }).businessRejectionBreakerEnabled, true);
  assert.equal(normalizeAdmin({ [KEY]: true }).businessRejectionBreakerEnabled, true);
  // 新独立开关只改自己，不改变任何既有默认值（尤其视频/分享奖励）。
  assert.deepEqual(normalizeWorker({ [KEY]: true }), { ...normalizeWorker({}), [KEY]: true });
  assert.deepEqual(normalizeAdmin({ [KEY]: true }), { ...normalizeAdmin({}), [KEY]: true });
});

test("官方设置 merge 对 opt-in 只接受 JSON 布尔，拒绝字符串/数字且不产生部分写入", () => {
  const baseline = { ...ADMIN_DEFAULTS };
  assert.equal(mergeProfileSettings(baseline, { [KEY]: true })[KEY], true);
  assert.equal(mergeProfileSettings({ ...ADMIN_DEFAULTS, [KEY]: true }, { [KEY]: false })[KEY], false);
  for (const invalid of ["true", "false", 1, 0, null, {}, []]) {
    assert.throws(
      () => mergeProfileSettings(baseline, { [KEY]: invalid }),
      (error) => error.code === "INVALID_PROFILE_SETTINGS" && error.statusCode === 400 && error.message === `Invalid ${KEY}`,
    );
  }
  assert.deepEqual(canonicalizeProfileSettingsPatch({ [KEY]: true }), { [KEY]: true });
  assert.deepEqual(canonicalizeProfileSettingsPatch({ [KEY]: false }), { [KEY]: false });
  assert.throws(() => canonicalizeProfileSettingsPatch({ [KEY]: "true" }), (error) => error.statusCode === 400);
});

test("正式启动的新 worker 仅因自己 settings 文件为 true 而启用，显式 false/缺失/非法文件不受旧 env 影响", (t) => {
  const target = tempSettings(t, { [KEY]: true, pearlHireItemReserveCount: 5 });
  const other = tempSettings(t, { [KEY]: false });
  const missing = path.join(path.dirname(target), "absent-settings.json");
  const invalid = tempSettings(t, { [KEY]: "true" });
  assert.equal(readFreshProcess(target, undefined), true, "测试号设置文件 true 必须能启用新 worker");
  assert.equal(readFreshProcess(target, "0"), true);
  assert.equal(readFreshProcess(other, "1"), false, "显式 false 不得被旧全局 env 开启");
  assert.equal(readFreshProcess(missing, "1"), false, "没有 settings 文件时旧 env 也不得开启");
  assert.equal(readFreshProcess(invalid, "1"), false, "字符串 true 不是严格布尔 true");
});

test("主文件启用值来自 profile 设置 getter，不再用旧全局开关", () => {
  const getterSource = fs.readFileSync(READER_PATH, "utf8");
  assert.match(getterSource, /export function isBusinessRejectionBreakerEnabledForProfile\(/);
  const mainSource = fs.readFileSync(MAIN_PATH, "utf8");
  const start = mainSource.indexOf("const repeatedBusinessRejectionBreaker =");
  assert.ok(start >= 0);
  const creation = mainSource.slice(start, mainSource.indexOf("});", start) + 3);
  assert.match(creation, /enabled:\s*isBusinessRejectionBreakerEnabledForProfile\(\)/);
  assert.doesNotMatch(creation, /process\.env\.AUTO_BUSINESS_REJECTION_BREAKER\b/);
});
