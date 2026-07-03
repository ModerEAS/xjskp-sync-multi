import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { createProfileStore } from "./system/profile-store.mjs";
import { createSystemServer } from "./system/server.mjs";

test("system API imports a profile, lists it, and triggers one-shot execution", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-api-"));
  const calls = [];
  try {
    const profileStore = createProfileStore({
      accountsDir: path.join(dir, "accounts"),
      protect: (value) => `p:${value}`,
      unprotect: (value) => value.slice(2),
      now: () => new Date("2026-06-29T10:00:00.000Z"),
    });
    const runner = {
      runtime: async () => ({ active: null, legacyProcesses: [] }),
      startLoop: async (profile) => {
        calls.push(["startLoop", profile.id]);
        return { pid: 9001, profileId: profile.id, mode: "loop" };
      },
      stop: async (profileId) => {
        calls.push(["stop", profileId]);
        return { stopped: true };
      },
      runOnce: async (profile, mode) => {
        calls.push(["runOnce", profile.id, mode]);
        if (mode === "orders") {
          const statusDir = path.join(dir, "runtime", "status", profile.id);
          await mkdir(statusDir, { recursive: true });
          await writeFile(path.join(statusDir, "garden-status.json"), JSON.stringify({
            summary: {
              accountLevel: {
                level: 40,
                currentExp: 123,
                requiredExp: 456,
                serverIdx: 726,
                serverText: "区服 726",
              },
            },
            automationQueue: { rows: [] },
          }), "utf8");
        }
        return { exitCode: 0, logPath: path.join(dir, "run.log") };
      },
    };

    const server = createSystemServer({ profileStore, runner, rootDir: dir });
    await server.listen(0);
    try {
      const base = `http://127.0.0.1:${server.port}`;
      const health = await (await fetch(`${base}/api/health`)).json();
      assert.equal(health.ok, true);
      assert.equal(health.rootDir, dir);
      assert.equal(health.port, server.port);
      assert.equal(health.pid, process.pid);

      const imported = await postJson(`${base}/api/profiles/import`, {
        label: "主号",
        credentialText: "CTOKEN=ct\nPC_USER_ID=2088\nPC_TOKEN=pc\nBABI_TOKEN=babi\nOPEN_ID=open",
      });
      assert.equal(imported.profile.id, "2088");
      assert.deepEqual(imported.profile.missingFields, []);
      assert.equal(imported.profile.settings.autoSubmitOrdinaryResidentOrdersForLevelUp, false);

      const profiles = await (await fetch(`${base}/api/profiles`)).json();
      assert.equal(profiles.profiles.length, 1);
      assert.equal(profiles.profiles[0].label, "主号");
      assert.equal(profiles.profiles[0].settings.autoSubmitOrdinaryResidentOrdersForLevelUp, false);
      assert.equal(JSON.stringify(profiles).includes("pc-token"), false);

      const defaultSettings = await (await fetch(`${base}/api/profiles/2088/settings`)).json();
      assert.deepEqual(defaultSettings.settings, {
        autoSubmitOrdinaryResidentOrdersForLevelUp: false,
        autoSubmitOrdinaryResidentOrders: false,
        flowerRackTargetArtId: null,
      });

      const savedSettings = await postJson(`${base}/api/profiles/2088/settings/`, {
        autoSubmitOrdinaryResidentOrdersForLevelUp: true,
        flowerRackTargetArtId: null,
      });
      assert.equal(savedSettings.profile.settings.autoSubmitOrdinaryResidentOrdersForLevelUp, true);
      assert.deepEqual(savedSettings.settings, {
        autoSubmitOrdinaryResidentOrdersForLevelUp: true,
        autoSubmitOrdinaryResidentOrders: true,
        flowerRackTargetArtId: null,
      });

      const flowerSettings = await postJson(`${base}/api/profiles/2088/settings/`, {
        flowerRackTargetArtId: 305101,
      });
      assert.equal(flowerSettings.settings.flowerRackTargetArtId, 305101);

      const missingFlowerTargetSettings = await fetch(`${base}/api/profiles/2088/settings/`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ autoSubmitOrdinaryResidentOrdersForLevelUp: false }),
      });
      assert.equal(missingFlowerTargetSettings.status, 400);
      const afterMissingFlowerTarget = await (await fetch(`${base}/api/profiles/2088/settings`)).json();
      assert.equal(afterMissingFlowerTarget.settings.flowerRackTargetArtId, 305101);
      assert.equal(afterMissingFlowerTarget.settings.autoSubmitOrdinaryResidentOrdersForLevelUp, true);

      const badSettings = await fetch(`${base}/api/profiles/2088/settings/`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ flowerRackTargetArtId: 123456 }),
      });
      assert.equal(badSettings.status, 400);
      const afterBadSettings = await (await fetch(`${base}/api/profiles/2088/settings`)).json();
      assert.equal(afterBadSettings.settings.flowerRackTargetArtId, 305101);

      const validated = await postJson(`${base}/api/profiles/2088/validate`, {});
      assert.equal(validated.profile.serverIdx, 726);

      const once = await postJson(`${base}/api/profiles/2088/once`, {});
      assert.equal(once.exitCode, 0);
      assert.deepEqual(calls, [["runOnce", "2088", "orders"], ["runOnce", "2088", "once"]]);

      const statusDir = path.join(dir, "runtime", "status", "2088");
      await mkdir(statusDir, { recursive: true });
      await writeFile(path.join(statusDir, "garden-status.json"), JSON.stringify({
        updatedAt: "2026-06-29 18:00:00",
        summary: {
          totalLand: 60,
          emptyCount: 0,
          growingCount: 60,
          matureCount: 0,
          waterDropText: "37/65",
          accountLevel: {
            level: 40,
            currentExp: 123,
            requiredExp: 456,
            progressText: "123/456",
          },
        },
        automationQueue: {
          nextMatureText: "3分钟8秒",
          rows: [{ area: "土地补种", pending: 0, status: "空" }],
        },
      }), "utf8");
      await writeFile(path.join(statusDir, "order-status.json"), JSON.stringify({
        ordinary: { readyCount: 2 },
      }), "utf8");

      const status = await (await fetch(`${base}/api/profiles/2088/status`)).json();
      assert.equal(status.summary.land.total, 60);
      assert.equal(status.summary.resources.waterDropText, "37/65");
      assert.equal(status.summary.orders.ordinaryReadyCount, 2);
      assert.equal(status.summary.accountLevel.progressText, "123/456（27.0%）");
    }
    finally {
      await server.close();
    }
  }
  finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("system API stop endpoint stops the runner before closing the local console", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-api-"));
  const calls = [];
  let server = null;
  try {
    const profileStore = createProfileStore({
      accountsDir: path.join(dir, "accounts"),
      protect: (value) => `p:${value}`,
      unprotect: (value) => value.slice(2),
    });
    const runner = {
      runtime: async () => ({ active: { profileId: "main", pid: 9001 }, legacyProcesses: [] }),
      startLoop: async () => ({ pid: 9001 }),
      stop: async (profileId = null) => {
        calls.push(["stop", profileId]);
        return { stopped: true };
      },
      runOnce: async () => ({ exitCode: 0 }),
    };

    server = createSystemServer({ profileStore, runner, rootDir: dir });
    await server.listen(0);
    const base = `http://127.0.0.1:${server.port}`;

    const stopped = await postJson(`${base}/api/system/stop`, {});

    assert.equal(stopped.stopped, true);
    assert.deepEqual(calls, [["stop", null]]);
  } finally {
    await server?.close().catch(() => {});
    await rm(dir, { recursive: true, force: true });
  }
});

test("system server close stops the runner before clearing the local console lock", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-api-"));
  const calls = [];
  let server = null;
  try {
    const profileStore = createProfileStore({
      accountsDir: path.join(dir, "accounts"),
      protect: (value) => `p:${value}`,
      unprotect: (value) => value.slice(2),
    });
    const runner = {
      runtime: async () => ({ active: { profileId: "main", pid: 9001 }, legacyProcesses: [] }),
      startLoop: async () => ({ pid: 9001 }),
      stop: async (profileId = null) => {
        calls.push(["stop", profileId]);
        return { stopped: true };
      },
      runOnce: async () => ({ exitCode: 0 }),
    };

    server = createSystemServer({ profileStore, runner, rootDir: dir });
    await server.listen(0);

    await server.close();
    server = null;

    assert.deepEqual(calls, [["stop", null]]);
  } finally {
    await server?.close().catch(() => {});
    await rm(dir, { recursive: true, force: true });
  }
});

test("system API migrates legacy game-secrets and validates a profile with read-only orders", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-api-"));
  const calls = [];
  try {
    await mkdir(path.join(dir, "work"), { recursive: true });
    await writeFile(path.join(dir, "work", "game-secrets.json"), JSON.stringify({
      CTOKEN: "old:ctoken-secret",
      PC_USER_ID: "2088123456789012",
      PC_TOKEN: "old:pc-token-secret",
      BABI_TOKEN: "old:babi-token-secret",
      OPEN_ID: "old:open-id-secret",
    }), "utf8");

    const profileStore = createProfileStore({
      accountsDir: path.join(dir, "runtime", "accounts"),
      protect: (value) => `new:${value}`,
      unprotect: (value) => value.slice("new:".length),
      now: () => new Date("2026-06-30T05:00:00.000Z"),
    });
    const runner = {
      runtime: async () => ({ active: null, legacyProcesses: [] }),
      startLoop: async () => ({ pid: 9001 }),
      stop: async () => ({ stopped: true }),
      runOnce: async (profile, mode) => {
        calls.push(["runOnce", profile.id, mode, profile.env.PC_USER_ID]);
        const statusDir = path.join(dir, "runtime", "status", profile.id);
        await mkdir(statusDir, { recursive: true });
        await writeFile(path.join(statusDir, "garden-status.json"), JSON.stringify({
          summary: {
            accountLevel: {
              level: 35,
              currentExp: 99,
              requiredExp: 100,
              serverIdx: 726,
              serverText: "区服 726",
            },
          },
          automationQueue: { rows: [] },
        }), "utf8");
        return { exitCode: 0, logPath: path.join(dir, "orders.log") };
      },
    };

    const server = createSystemServer({
      profileStore,
      runner,
      rootDir: dir,
      legacyUnprotect: (value) => value.slice("old:".length),
    });
    await server.listen(0);
    try {
      const base = `http://127.0.0.1:${server.port}`;

      const legacyStatus = await (await fetch(`${base}/api/migration/legacy-credentials`)).json();
      assert.equal(legacyStatus.exists, true);
      assert.equal(legacyStatus.complete, true);
      assert.equal(legacyStatus.profileId, "2088123456789012");
      assert.equal(JSON.stringify(legacyStatus).includes("ctoken-secret"), false);

      const profilesAfterAutoMigration = await (await fetch(`${base}/api/profiles`)).json();
      assert.equal(profilesAfterAutoMigration.profiles[0].id, "2088123456789012");
      assert.equal(profilesAfterAutoMigration.profiles[0].hasCredentials, true);

      const migrated = await postJson(`${base}/api/migration/legacy-credentials`, {});
      assert.equal(migrated.profile.hasCredentials, true);

      const validated = await postJson(`${base}/api/profiles/2088123456789012/validate`, {});
      assert.equal(validated.result.exitCode, 0);
      assert.equal(validated.profile.lastValidatedAt, "2026-06-30T05:00:00.000Z");
      assert.equal(validated.profile.serverIdx, 726);
      assert.equal(validated.profile.serverText, "区服 726");
      assert.deepEqual(calls, [["runOnce", "2088123456789012", "orders", "2088123456789012"]]);
    } finally {
      await server.close();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

async function postJson(url, body) {
  const rsp = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await rsp.json();
  if (!rsp.ok) {
    throw new Error(JSON.stringify(json));
  }
  return json;
}
