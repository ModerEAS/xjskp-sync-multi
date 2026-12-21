import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { createAutomationState } from "./automation-state.mjs";
import { ITEM_IDS } from "./garden-state.mjs";
import { makeLandEntries, makeSync } from "./fixtures/cycle-test-helpers.mjs";
import { writeStatusDocuments } from "./status-document-store.mjs";
import { clearActionLogCache, readProfileActionLog } from "./system/action-log-service.mjs";

const FAKE_ID = "9000000000000123";
const FAKE_UID = "7000000000000888";
const FAKE_NICK = "FakeNicknameAlpha";
const FAKE_HOME = "C:\\Users\\fakeuser";
const FAKE_PATH = FAKE_HOME + "\\secret-config.json";
const FAKE_TOKEN = "fake-token-value-123456";

function buildSync() {
  const sync = makeSync(Object.fromEntries(makeLandEntries(1001, 16, {})), 100);
  sync.$usrTot.data.bag[ITEM_IDS.WATER_DROP] = 7;
  return sync;
}

function assertNoFakeContent(text, label) {
  for (const forbidden of [FAKE_ID, FAKE_UID, FAKE_NICK, FAKE_HOME, FAKE_PATH, FAKE_TOKEN]) {
    assert.ok(!text.includes(forbidden), label + " leaked: " + forbidden);
  }
  assert.ok(!/[A-Za-z]:\\\\/.test(text), label + " leaked a drive path");
}

 test("writeStatusDocuments redacts HTML/Markdown/JSON before writing while keeping structure", async () => {
  const keys = ["STATUS_DOC_DIR", "STATUS_HTML_PATH", "STATUS_MD_PATH", "STATUS_JSON_PATH", "PROFILE_ID"];
  const prev = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "xjskp-status-redact-"));
  try {
    process.env.STATUS_DOC_DIR = dir;
    delete process.env.STATUS_HTML_PATH;
    delete process.env.STATUS_MD_PATH;
    delete process.env.STATUS_JSON_PATH;
    process.env.PROFILE_ID = FAKE_ID;
    const state = createAutomationState();
    const result = writeStatusDocuments(buildSync(), {
      step: "redactionRound",
      cycle: 1,
      nowMs: 1_800_000_000_000,
      log: false,
      summary: {
        plantedFlowerBreakdown: [{
          nickname: FAKE_NICK,
          uid: FAKE_UID,
          historyAccountId: FAKE_ID,
          configSourcePath: FAKE_PATH,
          token: FAKE_TOKEN,
        }],
      },
    }, state);
    assert.ok(result.artifactCompletion.complete, "status artifacts should still be written");
    const html = fs.readFileSync(path.join(dir, "garden-status.html"), "utf8");
    const md = fs.readFileSync(path.join(dir, "garden-status.md"), "utf8");
    const jsonText = fs.readFileSync(path.join(dir, "garden-status.json"), "utf8");
    assertNoFakeContent(html, "status html");
    assertNoFakeContent(md, "status md");
    assertNoFakeContent(jsonText, "status json");
    const json = JSON.parse(jsonText);
    assert.ok(json.summary && typeof json.summary === "object");
    assert.equal(typeof json.summary.plantedCount, "number");
    assert.ok(json.accountLevel && typeof json.accountLevel === "object");
    assert.ok(Array.isArray(json.summary.plantedFlowerBreakdown));
    assert.equal(json.summary.plantedFlowerBreakdown.length, 1);
    const row = json.summary.plantedFlowerBreakdown[0];
    assert.ok(String(row.historyAccountId).includes("0123"));
    assert.notEqual(row.historyAccountId, FAKE_ID);
    assert.ok(String(row.configSourcePath).includes("本机目录"));
    assert.equal(row.token, "[已脱敏]");
    assert.ok(String(row.uid).includes("0888"));
    const selection = json.customerOrders && json.customerOrders.flowerCurrencySelection;
    if (selection && selection.historyAccountId) assert.notEqual(selection.historyAccountId, FAKE_ID);
    assert.match(html, /<!doctype html>/i);
    assert.ok(html.includes("<table"), "html page should keep tables");
    assert.ok(html.length > 5000, "html page should keep its content");
    assert.ok(md.includes("|"), "markdown should keep tables");
    assert.ok(md.length > 1000, "markdown should keep its content");
    assert.ok(html.includes("****0123"), "html should show a masked account rather than a blank page");
  } finally {
    for (const key of keys) {
      if (prev[key] === undefined) delete process.env[key];
      else process.env[key] = prev[key];
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("action log raw is redacted at the service boundary while keeping action and counts", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "xjskp-actionlog-redact-"));
  try {
    const line = JSON.stringify({
      step: "pearlRecvOneKey", cycle: 3, receivedCount: 5,
      accountId: FAKE_ID, uid: FAKE_UID, nickname: FAKE_NICK,
      path: FAKE_PATH, token: FAKE_TOKEN,
    });
    fs.writeFileSync(path.join(dir, "auto-plant-20261222-010000.log"), line + "\n", "utf8");
    clearActionLogCache();
    const result = await readProfileActionLog({ profileId: FAKE_ID, logDir: dir, now: () => Date.now() });
    assert.equal(result.entries.length, 1);
    const entry = result.entries[0];
    assert.match(entry.raw, /"step": "pearlRecvOneKey"/);
    assert.match(entry.raw, /"receivedCount": 5/);
    assertNoFakeContent(entry.raw, "action-log raw");
  } finally {
    clearActionLogCache();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});