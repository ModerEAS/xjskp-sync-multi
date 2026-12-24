import assert from "node:assert/strict";
import test from "node:test";

import {
  COLLECTION_SCAN_AUTO_ONLY,
  COLLECTION_SCAN_EXTRA_TYPES,
  buildCollectionScanReport,
  runCollectionOnlyScan,
} from "./collection-scan.mjs";
import {
  DEFAULT_COLLECTION_MAX_CLAIMS_PER_ROUND,
  DEFAULT_COLLECTION_TYPES,
  createCollectionConfig,
} from "./collection-config.mjs";
import { resolveCollectionSettings } from "./collection-status.mjs";

const UID_MARKER = "UID_MARKER_NOT_LEAK";
const NICK_MARKER = "NICK_MARKER_NOT_LEAK";

function scanConfigRows() {
  return [
    { type: 11, lvl: 0, id: 0, exp: 0, rewards: [] },
    { type: 11, lvl: 1, id: 110001, exp: 100, rewards: [[1, 10]] },
    { type: 11, lvl: 2, id: 110002, exp: 300, rewards: [[1, 20]] },
    { type: 11, lvl: 3, id: 110003, exp: 600, rewards: [[1, 30]] },
    { type: 11, lvl: 4, id: 110004, exp: 1000, rewards: [[1, 40]] },
    { type: 12, lvl: 1, id: 120001, exp: 200, rewards: [[11, 500]] },
    { type: 12, lvl: 2, id: 120002, exp: 500, rewards: [[11, 500]] },
    { type: 13, lvl: 1, id: 130001, exp: 50, rewards: [[7, 5]] },
    { type: 13, lvl: 2, id: 130002, exp: 150, rewards: [[7, 5]] },
    { type: 14, lvl: 1, id: 140001, exp: 100, rewards: [[1002, 5]] },
    { type: 15, lvl: 1, id: 150001, exp: 100, rewards: [[1002, 5]] },
    { type: 16, lvl: 1, id: 160001, exp: 100, rewards: [[1002, 5]] },
  ];
}

function makeScanConfig() {
  return createCollectionConfig({ rows: scanConfigRows() });
}

function makeSync(collectRwdTot) {
  const sync = { $usrTot: { data: { id: UID_MARKER, nickname: NICK_MARKER } } };
  if (collectRwdTot !== undefined) sync.collectRwdTot = collectRwdTot;
  return sync;
}

function typeRow(report, type) {
  return report.types.find((row) => row.type === type);
}

test("collection-scan constants keep default lines 11/12/13 and never widen the configured claim types", () => {
  assert.equal(COLLECTION_SCAN_AUTO_ONLY, "collection-scan");
  assert.deepEqual([...DEFAULT_COLLECTION_TYPES], [11, 12, 13]);
  assert.deepEqual([...COLLECTION_SCAN_EXTRA_TYPES], [14, 15, 16]);
  assert.equal(DEFAULT_COLLECTION_MAX_CLAIMS_PER_ROUND, 5);
  assert.equal(resolveCollectionSettings({}).claimCollectionTierReward, false);
  const config = makeScanConfig();
  const report = buildCollectionScanReport(makeSync({ rwdMap: {} }), { config });
  assert.deepEqual(report.configuredTypes, [11, 12, 13]);
  assert.deepEqual(report.types.map((row) => row.type), [11, 12, 13]);
  assert.equal(report.configAvailable, true);
});

test("known ledgers report lvl/exp/recvIds and only reached-unclaimed non-zero tiers", () => {
  const config = makeScanConfig();
  const sync = makeSync({
    rwdMap: {
      11: { uid: UID_MARKER, type: 11, lvl: 2, exp: 350, recvIds: [110001], artCreateRwdList: ["SECRET_MARKER_NOT_LEAK"] },
      12: { type: 12, lvl: 2, exp: 500, recvIds: [120001, 120002] },
      13: { type: 13, lvl: 0, exp: 40, recvIds: [] },
      14: { type: 14, lvl: 1, exp: 999, recvIds: [] },
      16: { type: 16, lvl: 1, exp: 999, recvIds: [] },
      uidSecretKey: UID_MARKER,
    },
  });
  const report = buildCollectionScanReport(sync, { config });
  assert.equal(report.step, "collectionOnlyScan");
  assert.equal(report.autoOnly, "collection-scan");
  assert.equal(report.scanOnly, true);
  assert.equal(report.phase, "scan-observed");
  assert.deepEqual(report.reasons, []);
  assert.equal(report.syncValid, true);
  assert.equal(report.collectRwdTotPresent, true);
  assert.equal(report.rwdMapPresent, true);
  assert.equal(report.ledgerSource, "collectRwdTot.rwdMap");
  assert.deepEqual(report.rwdMapKeys, [11, 12, 13, 14, 16]);
  assert.equal(report.rwdMapKeyCount, 5);
  assert.equal(report.rwdMapNonNumericKeyCount, 1);
  assert.equal(report.type14Present, true);
  assert.equal(report.type15Present, false);
  assert.equal(report.type16Present, true);
  assert.equal(report.knownTypeCount, 3);
  assert.equal(report.allTypesKnown, true);
  assert.equal(report.totalEligiblePendingCount, 1);
  assert.equal(report.loginRequestCount, 1);
  assert.equal(report.readonlySyncRequestCount, 0);
  assert.equal(report.businessRequestCount, 0);
  assert.equal(report.recvRequestCount, 0);
  assert.equal(report.requestAttempted, false);
  assert.deepEqual(typeRow(report, 11), {
    type: 11,
    known: true,
    lvl: 2,
    exp: 350,
    recvIdsCount: 1,
    claimedIdCount: 1,
    tierConfigAvailable: true,
    eligiblePendingCount: 1,
    eligiblePendingIds: [110002],
    eligiblePendingTruncated: false,
    nextThresholdExp: 600,
    missingExp: 250,
  });
  assert.deepEqual(typeRow(report, 12), {
    type: 12,
    known: true,
    lvl: 2,
    exp: 500,
    recvIdsCount: 2,
    claimedIdCount: 2,
    tierConfigAvailable: true,
    eligiblePendingCount: 0,
    eligiblePendingIds: [],
    eligiblePendingTruncated: false,
    nextThresholdExp: null,
    missingExp: null,
  });
  assert.deepEqual(typeRow(report, 13), {
    type: 13,
    known: true,
    lvl: 0,
    exp: 40,
    recvIdsCount: 0,
    claimedIdCount: 0,
    tierConfigAvailable: true,
    eligiblePendingCount: 0,
    eligiblePendingIds: [],
    eligiblePendingTruncated: false,
    nextThresholdExp: 50,
    missingExp: 10,
  });
  assert.equal(report.types.some((row) => [14, 15, 16].includes(row.type)), false);
  const serialized = JSON.stringify(report);
  for (const marker of [UID_MARKER, NICK_MARKER, "SECRET_MARKER_NOT_LEAK", "uidSecretKey", "artCreateRwdList"]) {
    assert.equal(serialized.includes(marker), false, marker);
  }
});

test("claimed, unreached and id-0 placeholder tiers are excluded even when exp reaches the tier", () => {
  const config = makeScanConfig();
  const report = buildCollectionScanReport(
    makeSync({ rwdMap: { 11: { lvl: 3, exp: 600, recvIds: [110002] } } }),
    { config },
  );
  const row = typeRow(report, 11);
  assert.equal(row.known, true);
  assert.equal(row.exp, 600);
  assert.equal(row.recvIdsCount, 1);
  // 110001 未领且到档；110002 已领；110003 到档未领；110004 未到档；id 0 占位档不算。
  assert.deepEqual(row.eligiblePendingIds, [110001, 110003]);
  assert.equal(row.eligiblePendingCount, 2);
  assert.equal(row.nextThresholdExp, 1000);
  assert.equal(row.missingExp, 400);
  // 其它两线账本未知 => 合计不可知，不能把部分合计当总数。
  assert.equal(report.totalEligiblePendingCount, null);
});

test("missing collectRwdTot reports every line unknown/null instead of fake zero eligibility", () => {
  const config = makeScanConfig();
  const report = buildCollectionScanReport(makeSync(), { config });
  assert.equal(report.phase, "scan-blocked");
  assert.equal(report.collectRwdTotPresent, false);
  assert.equal(report.rwdMapPresent, false);
  assert.equal(report.ledgerSource, null);
  assert.deepEqual(report.rwdMapKeys, []);
  assert.equal(report.rwdMapKeyCount, 0);
  assert.equal(report.rwdMapNonNumericKeyCount, 0);
  assert.equal(report.type14Present, false);
  assert.equal(report.type15Present, false);
  assert.equal(report.type16Present, false);
  assert.equal(report.knownTypeCount, 0);
  assert.equal(report.allTypesKnown, false);
  assert.equal(report.totalEligiblePendingCount, null);
  assert.equal(report.reasons.includes("collect-rwd-tot-missing"), true);
  assert.equal(report.reasons.includes("rwd-map-missing"), true);
  for (const type of [11, 12, 13]) {
    const row = typeRow(report, type);
    assert.equal(row.type, type);
    assert.equal(row.known, false);
    assert.equal(row.lvl, null);
    assert.equal(row.exp, null);
    assert.equal(row.recvIdsCount, null);
    assert.equal(row.claimedIdCount, null);
    assert.equal(row.eligiblePendingCount, null);
    assert.deepEqual(row.eligiblePendingIds, []);
    assert.equal(row.eligiblePendingTruncated, false);
    assert.equal(row.nextThresholdExp, null);
    assert.equal(row.missingExp, null);
  }
  assert.equal(JSON.stringify(report).includes(UID_MARKER), false);
});

test("partial ledger keeps known lines readable while missing lines stay unknown and total stays null", () => {
  const config = makeScanConfig();
  const report = buildCollectionScanReport(
    makeSync({ rwdMap: { 11: { lvl: 0, exp: 0, recvIds: [] } } }),
    { config },
  );
  assert.equal(report.phase, "scan-observed");
  assert.equal(report.collectRwdTotPresent, true);
  assert.equal(report.rwdMapPresent, true);
  assert.equal(report.knownTypeCount, 1);
  assert.equal(report.allTypesKnown, false);
  assert.equal(report.totalEligiblePendingCount, null);
  assert.deepEqual(report.rwdMapKeys, [11]);
  assert.equal(typeRow(report, 11).known, true);
  assert.equal(typeRow(report, 11).eligiblePendingCount, 0);
  for (const type of [12, 13]) {
    const row = typeRow(report, type);
    assert.equal(row.known, false);
    assert.equal(row.eligiblePendingCount, null);
    assert.deepEqual(row.eligiblePendingIds, []);
  }
  assert.equal(report.reasons.includes("ledger-missing:12"), true);
  assert.equal(report.reasons.includes("ledger-missing:13"), true);
});

test("invalid sync or ledger structures fail closed without throwing", () => {
  const config = makeScanConfig();
  for (const [label, sync] of [["null", null], ["array", []], ["string", "oops"]]) {
    const report = buildCollectionScanReport(sync, { config });
    assert.equal(report.phase, "scan-blocked", label);
    assert.equal(report.syncValid, false, label);
    assert.equal(report.totalEligiblePendingCount, null, label);
    assert.equal(report.reasons.includes("sync-invalid"), true, label);
    for (const type of [11, 12, 13]) assert.equal(typeRow(report, type).known, false, label);
  }
  for (const [label, collectRwdTot] of [
    ["collectRwdTot-string", "bad"],
    ["rwdMap-array", { rwdMap: [] }],
    ["rwdMap-string", { rwdMap: "bad" }],
    ["rwdMap-null", { rwdMap: null }],
  ]) {
    const report = buildCollectionScanReport(makeSync(collectRwdTot), { config });
    assert.equal(typeRow(report, 11).known, false, label);
    assert.equal(report.totalEligiblePendingCount, null, label);
    assert.equal(report.rwdMapPresent, false, label);
    assert.equal(report.knownTypeCount, 0, label);
    assert.ok(report.reasons.length > 0, label);
  }
  const invalidEntries = [
    ["entry-null", { 11: null }, "ledger-missing:11"],
    ["entry-array", { 11: [] }, "ledger-invalid:11"],
    ["recvIds-not-array", { 11: { lvl: 1, exp: 100, recvIds: "110001" } }, "ledger-invalid:11"],
    ["exp-text", { 11: { lvl: 1, exp: "not-a-number", recvIds: [] } }, "ledger-invalid:11"],
    ["exp-infinity", { 11: { lvl: 1, exp: Infinity, recvIds: [] } }, "ledger-invalid:11"],
    ["exp-nan", { 11: { lvl: 1, exp: NaN, recvIds: [] } }, "ledger-invalid:11"],
  ];
  for (const [label, rwdMap, reason] of invalidEntries) {
    const report = buildCollectionScanReport(makeSync({ rwdMap }), { config });
    const row = typeRow(report, 11);
    assert.equal(row.known, false, label);
    assert.equal(row.lvl, null, label);
    assert.equal(row.exp, null, label);
    assert.equal(row.recvIdsCount, null, label);
    assert.equal(row.eligiblePendingCount, null, label);
    assert.deepEqual(row.eligiblePendingIds, [], label);
    assert.equal(report.reasons.includes(reason), true, label + ": " + report.reasons.join(","));
    assert.equal(report.totalEligiblePendingCount, null, label);
  }
});

test("known ledger with non-finite or missing lvl stays known and accepts numeric strings via existing helpers", () => {
  const config = makeScanConfig();
  const report = buildCollectionScanReport(
    makeSync({ rwdMap: { 11: { exp: "100", recvIds: [] } } }),
    { config },
  );
  const row = typeRow(report, 11);
  assert.equal(row.known, true);
  assert.equal(row.lvl, null);
  assert.equal(row.exp, 100);
  assert.equal(row.recvIdsCount, 0);
  assert.deepEqual(row.eligiblePendingIds, [110001]);
  assert.equal(row.nextThresholdExp, 300);
  assert.equal(row.missingExp, 200);
});

test("missing tier config or unavailable config keeps ledger known but marks eligibility unknown", () => {
  const onlyOtherTypes = createCollectionConfig({
    rows: scanConfigRows().filter((row) => row.type !== 11),
  });
  const sync = makeSync({ rwdMap: { 11: { lvl: 1, exp: 100, recvIds: [] } } });
  const partialConfig = buildCollectionScanReport(sync, { config: onlyOtherTypes });
  assert.equal(partialConfig.phase, "scan-observed");
  assert.equal(partialConfig.configAvailable, true);
  const row = typeRow(partialConfig, 11);
  assert.equal(row.known, true);
  assert.equal(row.exp, 100);
  assert.equal(row.tierConfigAvailable, false);
  assert.equal(row.eligiblePendingCount, null);
  assert.deepEqual(row.eligiblePendingIds, []);
  assert.equal(row.nextThresholdExp, null);
  assert.equal(row.missingExp, null);
  assert.equal(partialConfig.reasons.includes("tiers-missing:11"), true);
  assert.equal(partialConfig.totalEligiblePendingCount, null);

  const noConfig = buildCollectionScanReport(sync, { config: null });
  assert.equal(noConfig.configAvailable, false);
  assert.equal(typeRow(noConfig, 11).known, true);
  assert.equal(typeRow(noConfig, 11).tierConfigAvailable, false);
  assert.equal(typeRow(noConfig, 11).eligiblePendingCount, null);
  assert.equal(noConfig.totalEligiblePendingCount, null);
  assert.equal(noConfig.reasons.includes("config-unavailable"), true);
});

test("scan only trusts collectRwdTot roots and never reports bare top-level rwdMap as known", () => {
  const config = makeScanConfig();
  const dollar = buildCollectionScanReport({
    $usrTot: { data: { id: UID_MARKER } },
    $collectRwdTot: { rwdMap: { 11: { lvl: 1, exp: 100, recvIds: [] } } },
  }, { config });
  assert.equal(dollar.collectRwdTotPresent, true);
  assert.equal(dollar.rwdMapPresent, true);
  assert.equal(dollar.ledgerSource, "$collectRwdTot.rwdMap");
  assert.equal(typeRow(dollar, 11).known, true);
  assert.deepEqual(typeRow(dollar, 11).eligiblePendingIds, [110001]);
  assert.equal(JSON.stringify(dollar).includes(UID_MARKER), false);

  const bare = buildCollectionScanReport({
    rwdMap: { 11: { lvl: 2, exp: 999, recvIds: [] } },
  }, { config });
  assert.equal(bare.collectRwdTotPresent, false);
  assert.equal(bare.rwdMapPresent, false);
  assert.equal(bare.phase, "scan-blocked");
  assert.equal(typeRow(bare, 11).known, false);
  assert.deepEqual(bare.rwdMapKeys, []);
  assert.equal(bare.totalEligiblePendingCount, null);
  assert.equal(bare.reasons.includes("collect-rwd-tot-missing"), true);

  const mixed = buildCollectionScanReport({
    collectRwdTot: { rwdMap: [] },
    rwdMap: { 11: { lvl: 2, exp: 999, recvIds: [] } },
  }, { config });
  assert.equal(mixed.collectRwdTotPresent, true);
  assert.equal(mixed.rwdMapPresent, false);
  assert.equal(typeRow(mixed, 11).known, false);
  assert.equal(mixed.totalEligiblePendingCount, null);
});

test("runCollectionOnlyScan logs one whitelist summary and returns the same object without any request", () => {
  const config = makeScanConfig();
  const logs = [];
  const result = runCollectionOnlyScan({
    syncValue: makeSync({ rwdMap: { 11: { lvl: 1, exp: 100, recvIds: [] } } }),
    config,
    log: (entry) => logs.push(entry),
  });
  assert.equal(logs.length, 1);
  assert.deepEqual(logs[0], result);
  assert.equal(result.step, "collectionOnlyScan");
  assert.equal(result.autoOnly, "collection-scan");
  assert.equal(result.scanOnly, true);
  assert.equal(result.requestAttempted, false);
  assert.equal(result.businessRequestCount, 0);
  assert.equal(result.readonlySyncRequestCount, 0);
  assert.equal(result.recvRequestCount, 0);
  assert.equal(result.loginRequestCount, 1);
  assert.deepEqual(typeRow(result, 11).eligiblePendingIds, [110001]);
});
