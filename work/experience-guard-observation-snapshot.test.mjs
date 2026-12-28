import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { createPersistentExperienceLevelGuard } from "./experience-guard-state.mjs";
import { createGuardedServerFixture } from "./system-server-test-fixtures.mjs";

const PROFILE = "snapshot-sentinel-profile";
const REQUEST = "snapshot-sentinel-harvest";

function createSnapshotFixture(t, { withPending = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "experience-guard-snapshot-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const statePath = path.join(dir, `${PROFILE}.json`);
  let clock = Date.parse("2026-12-28T00:00:00.000Z");
  const create = (fileSystem = fs) => createPersistentExperienceLevelGuard({
    profileId: PROFILE,
    statePath,
    fileSystem,
    nowFn: () => clock++,
  });
  const guard = create();
  guard.observeAuthoritative({
    level: 19,
    currentExp: 800,
    requiredExp: 81_400,
    enabled: true,
  });
  const baselineRevision = guard.getState().stateRevision;
  if (withPending) {
    guard.beginProtectedAction({ requestId: REQUEST, iface: "gs.usrLand.harvest" });
  }
  return { statePath, pendingPath: guard.settlementPendingPath, baselineRevision, create };
}

test("observation snapshot pairs invalid state with the pending settlement captured by the same read", (t) => {
  const fixture = createSnapshotFixture(t);
  let clearAfterRead = false;
  const scriptedFs = {
    ...fs,
    readFileSync(target, ...args) {
      const value = fs.readFileSync(target, ...args);
      if (clearAfterRead && path.resolve(String(target)) === path.resolve(fixture.pendingPath)) {
        clearAfterRead = false;
        fs.rmSync(fixture.pendingPath, { force: true });
      }
      return value;
    },
  };
  const observer = fixture.create(scriptedFs);
  clearAfterRead = true;

  const snapshot = observer.getObservationSnapshot();

  assert.equal(fs.existsSync(fixture.pendingPath), false);
  assert.equal(snapshot.pendingSettlement?.requestId, REQUEST);
  assert.equal(snapshot.state.invalid, true);
  assert.equal(typeof snapshot.state.invalidReason, "string");
  assert.ok(snapshot.state.invalidReason.length > 0);
});

test("observation snapshot drops a bootstrap-only invalid view after pending is cleared before projection", (t) => {
  const fixture = createSnapshotFixture(t);
  let cleared = false;
  const scriptedFs = {
    ...fs,
    readFileSync(target, ...args) {
      const value = fs.readFileSync(target, ...args);
      if (!cleared && path.resolve(String(target)) === path.resolve(fixture.pendingPath)) {
        cleared = true;
        fs.rmSync(fixture.pendingPath, { force: true });
      }
      return value;
    },
  };
  const observer = fixture.create(scriptedFs);
  assert.equal(cleared, true);
  assert.equal(fs.existsSync(fixture.pendingPath), false);

  const snapshot = observer.getObservationSnapshot();

  assert.equal(snapshot.pendingSettlement, null);
  assert.equal(snapshot.state.invalid, false);
  assert.equal(snapshot.state.stateRevision, fixture.baselineRevision);
});

test("observation snapshot never clears or rewrites a persisted invalid state", (t) => {
  const fixture = createSnapshotFixture(t, { withPending: false });
  fs.rmSync(fixture.pendingPath, { force: true });
  const corrupt = "{sentinel-corrupt-state";
  fs.writeFileSync(fixture.statePath, corrupt, "utf8");
  const before = fs.readdirSync(path.dirname(fixture.statePath)).sort();

  const observer = fixture.create();
  const snapshot = observer.getObservationSnapshot();
  const again = observer.getObservationSnapshot();

  assert.equal(snapshot.pendingSettlement, null);
  assert.equal(snapshot.state.invalid, true);
  assert.equal(snapshot.state.invalidReason, "experience-guard-state-invalid-json");
  assert.equal(again.state.invalid, true);
  assert.equal(fs.readFileSync(fixture.statePath, "utf8"), corrupt);
  assert.deepEqual(fs.readdirSync(path.dirname(fixture.statePath)).sort(), before);
});

test("observation snapshot reads every guard artifact once and returns the complete GET projection", (t) => {
  const fixture = createSnapshotFixture(t);
  let recording = false;
  const readCounts = new Map();
  const scriptedFs = {
    ...fs,
    readFileSync(target, ...args) {
      if (recording) {
        const resolved = path.resolve(String(target));
        readCounts.set(resolved, (readCounts.get(resolved) || 0) + 1);
      }
      return fs.readFileSync(target, ...args);
    },
  };
  const observer = fixture.create(scriptedFs);
  recording = true;

  const snapshot = observer.getObservationSnapshot();

  assert.deepEqual(Object.keys(snapshot), [
    "state",
    "pendingRearm",
    "pendingSettlement",
    "pendingSettlementRecovery",
  ]);
  assert.equal(snapshot.pendingSettlement?.requestId, REQUEST);
  for (const artifactPath of [
    fixture.statePath,
    fixture.pendingPath,
    observer.rearmPath,
    observer.settlementRecoveryPath,
  ]) {
    assert.equal(readCounts.get(path.resolve(artifactPath)), 1, artifactPath);
  }
});

test("GET experience-guard keeps state and pendingSettlement coherent when pending clears between reads", async (t) => {
  const fixture = await createGuardedServerFixture({ localRequestToken: "test-local-token" });
  const originalReadFileSync = fs.readFileSync;
  try {
    const statePath = path.join(fixture.runtimeDir, "system", "experience-guards", "main.json");
    const guard = createPersistentExperienceLevelGuard({ profileId: "main", statePath });
    guard.observeAuthoritative({
      level: 19,
      currentExp: 800,
      requiredExp: 81_400,
      enabled: true,
    });
    guard.beginProtectedAction({ requestId: REQUEST, iface: "gs.usrLand.harvest" });
    const pendingPath = guard.settlementPendingPath;
    let pendingReads = 0;
    fs.readFileSync = function patchedReadFileSync(target, ...args) {
      const value = originalReadFileSync.call(this, target, ...args);
      if (path.resolve(String(target)) === path.resolve(pendingPath)) {
        pendingReads += 1;
        if (pendingReads === 2) fs.rmSync(pendingPath, { force: true });
      }
      return value;
    };

    const rsp = await fetch(`${fixture.base}/api/profiles/main/experience-guard`);
    const body = await rsp.json();

    assert.equal(rsp.status, 200);
    assert.equal(pendingReads, 2);
    assert.equal(fs.existsSync(pendingPath), false);
    assert.deepEqual(Object.keys(body), [
      "profileId",
      "state",
      "pendingRearm",
      "pendingSettlement",
      "pendingSettlementRecovery",
    ]);
    assert.equal(body.state.invalid, true);
    assert.equal(body.pendingSettlement?.requestId, REQUEST);
  } finally {
    fs.readFileSync = originalReadFileSync;
    await fixture.close();
  }
});

