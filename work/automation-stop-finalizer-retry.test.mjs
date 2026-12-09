import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {
  clearAutomationStopRequest,
  readAutomationStopRequest,
  writeAutomationStopRequest,
} from "./automation-stop.mjs";
import {
  createTeamOrderArchive,
  createTeamOrderRunId,
} from "./team-order-archive.mjs";
import { runGardenCycle } from "./inspect-garden-dryrun.mjs";
import * as automation from "./inspect-garden-dryrun.mjs";

test("session archive lifecycle retains only the current identity across repeated rotations", async () => {
  const archiveCalls = {
    instances: 0,
    commit: 0,
  };
  const syncForIdentity = (index) => ({
    orderTeamTot: {
      orderTeam: {
        status: 2,
        startTime: 1_800_000_000_000 + index * 1_000,
        activeTime: 1_800_000_000_125 + index * 1_000,
        orderNum: 161,
        flowerId: 23_001,
      },
    },
    $usrTot: {
      data: {
        id: "uid-main",
        bag: {},
      },
    },
  });
  const syncValues = Array.from({ length: 6 }, (_, index) => syncForIdentity(index));
  const runtime = automation.createTeamOrderSessionRuntime(syncValues[0], {
    profileId: "main",
    teamOrderConfig: {
      durationSeconds: 50,
      maxOrderNum: 160,
      refreshPerSecond: 4,
      orders: new Map(),
    },
    createTeamOrderArchive() {
      archiveCalls.instances++;
      return {
        async commit() {
          archiveCalls.commit++;
        },
      };
    },
  });

  for (const syncValue of syncValues) {
    const completed = await runtime.handle(syncValue, {
      trigger: "cycle",
      config: runtime.config,
      capability: { ready: true },
      experienceGuard: { blocked: false },
    });
    assert.equal(completed.finalReason, "order-max-reached");
  }

  assert.deepEqual(archiveCalls, {
    instances: 6,
    commit: 6,
  });
  assert.deepEqual(runtime.archiveLifecycleState(), {
    activeIdentityCount: 1,
    pendingFinishCompensationCount: 0,
    retainedArchiveStateCount: 1,
  });

  await runtime.handle(syncValues[0], {
    trigger: "cycle",
    config: runtime.config,
    capability: { ready: true },
    experienceGuard: { blocked: false },
  });
  assert.deepEqual(archiveCalls, {
    instances: 7,
    commit: 7,
  });
});

test("active/create time differences cannot split one stable challenge identity", async () => {
  const archiveCalls = {
    instances: 0,
    commit: [],
  };
  const startTime = 1_800_000_000_000;
  const collidingTime = 1_800_000_000_125;
  const completedSync = {
    orderTeamTot: {
      orderTeam: {
        status: 2,
        startTime,
        activeTime: collidingTime,
        createdTime: 1_800_000_000_050,
        orderNum: 161,
        flowerId: 23_001,
      },
    },
    $usrTot: {
      data: {
        id: "uid-main",
        bag: {},
      },
    },
  };
  const newSyncWithSameRunId = {
    orderTeamTot: {
      orderTeam: {
        status: 2,
        startTime,
        activeTime: "",
        createdTime: collidingTime,
        orderNum: 1,
        flowerId: 23_001,
      },
    },
    $usrTot: {
      data: {
        id: "uid-main",
        bag: { 23_001: 15 },
      },
    },
  };
  const completedRunId = createTeamOrderRunId({
    profileId: "main",
    uid: "uid-main",
    startTime,
    activeTime: collidingTime,
    createdTime: 1_800_000_000_050,
  });
  const newRunId = createTeamOrderRunId({
    profileId: "main",
    uid: "uid-main",
    startTime,
    activeTime: null,
    createdTime: collidingTime,
  });
  assert.equal(newRunId, completedRunId);

  const runtime = automation.createTeamOrderSessionRuntime(completedSync, {
    profileId: "main",
    teamOrderConfig: {
      durationSeconds: 50,
      maxOrderNum: 160,
      refreshPerSecond: 4,
      orders: new Map([[1, { orderNum: 1, flowerNum: 15 }]]),
    },
    createTeamOrderArchive() {
      const wrapperId = ++archiveCalls.instances;
      return {
        async commit(value) {
          archiveCalls.commit.push({
            wrapperId,
            reason: value.result.stopReason,
            finalStatus: value.result.finalStatus,
          });
        },
      };
    },
  });

  const completed = await runtime.handle(completedSync, {
    trigger: "cycle",
    config: runtime.config,
    capability: { ready: true },
    experienceGuard: { blocked: false },
  });
  assert.equal(completed.finalReason, "order-max-reached");

  await runtime.finalizeUserStop(newSyncWithSameRunId);

  assert.equal(archiveCalls.instances, 1);
  assert.deepEqual(archiveCalls.commit, [
    { wrapperId: 1, reason: "order-max-reached", finalStatus: "completed" },
  ]);
  assert.deepEqual(runtime.archiveLifecycleState(), {
    activeIdentityCount: 1,
    pendingFinishCompensationCount: 0,
    retainedArchiveStateCount: 1,
  });
});

test("finalizer retries every retained one-shot commit after consecutive failures", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "automation-stop-ledger-recovery-"));
  const commitAttempts = Object.create(null);
  const archiveCalls = {
    commit: [],
  };
  const syncForIdentity = (index) => ({
    orderTeamTot: {
      orderTeam: {
        status: 2,
        startTime: 1_800_000_000_000 + index * 1_000,
        activeTime: 1_800_000_000_125 + index * 1_000,
        orderNum: 1,
        flowerId: 23_001,
      },
    },
    $usrTot: {
      data: {
        id: "uid-main",
        bag: { 23_001: 15 },
      },
    },
  });
  const syncValues = [0, 1, 2].map(syncForIdentity);
  const runIds = syncValues.map((syncValue) => createTeamOrderRunId({
    profileId: "main",
    uid: "uid-main",
    startTime: syncValue.orderTeamTot.orderTeam.startTime,
    activeTime: syncValue.orderTeamTot.orderTeam.activeTime,
  }));
  const [runA, runB, runC] = runIds;

  try {
    const runtime = automation.createTeamOrderSessionRuntime(syncValues[0], {
      profileId: "main",
      statusDir: dir,
      teamOrderConfig: {
        durationSeconds: 50,
        maxOrderNum: 160,
        refreshPerSecond: 4,
        orders: new Map([[1, { orderNum: 1, flowerNum: 15 }]]),
      },
      createTeamOrderArchive(options) {
        const archive = createTeamOrderArchive(options);
        return {
          commit(value) {
            const attempt = (commitAttempts[options.runId] || 0) + 1;
            commitAttempts[options.runId] = attempt;
            archiveCalls.commit.push({ runId: options.runId, attempt });
            if (
              attempt === 1
              || (options.runId === runB && attempt === 2)
            ) {
              throw new Error(`controlled commit failure ${options.runId}:${attempt}`);
            }
            return archive.commit(value);
          },
        };
      },
    });

    runtime.requestStop("user-stop");
    for (const syncValue of syncValues.slice(0, 2)) {
      const stopped = await runtime.handle(syncValue, {
        trigger: "cycle",
        config: runtime.config,
        capability: { ready: true },
        experienceGuard: { blocked: false },
      });
      assert.equal(stopped.finalReason, "user-stop");
    }

    await runtime.finalizeUserStop(syncValues[2]);

    assert.deepEqual(
      runIds.map((runId) => commitAttempts[runId]),
      [2, 3, 2],
    );
    assert.equal(
      archiveCalls.commit.some(({ runId, attempt }) => runId === runC && attempt === 1),
      true,
    );

    const ledgers = await Promise.all(runIds.map(async (runId) => JSON.parse(
      await fs.readFile(path.join(dir, "team-orders", `${runId}.json`), "utf8"),
    )));
    for (const ledger of ledgers) {
      assert.equal(ledger.finalStatus, "user-stopped");
      assert.equal(ledger.stopReason, "用户停止");
      assert.equal(typeof ledger.finishedAt, "string");
      assert.equal(
        ledger.events.filter((event) => event.reason === "user-stopped").length,
        1,
      );
    }
    assert.deepEqual(runtime.archiveLifecycleState(), {
      activeIdentityCount: 1,
      pendingFinishCompensationCount: 0,
      retainedArchiveStateCount: 1,
    });
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
