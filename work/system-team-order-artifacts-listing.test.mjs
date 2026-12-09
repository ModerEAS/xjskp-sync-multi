import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

const artifactModule = await import("./system/team-order-artifacts.mjs").catch(() => ({}));
const { isSafeTeamOrderHtmlName, listTeamOrderArtifacts } = artifactModule;

test("listTeamOrderArtifacts returns newest files with bounded pagination", async (t) => {
  assert.equal(typeof listTeamOrderArtifacts, "function");
  const dir = await mkdtemp(path.join(tmpdir(), "team-order-artifacts-page-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const runIds = [
    "111111111111111111111111",
    "222222222222222222222222",
    "333333333333333333333333",
    "444444444444444444444444",
    "555555555555555555555555",
  ];
  for (let index = 1; index <= 5; index += 1) {
    const runId = runIds[index - 1];
    await writeFile(path.join(dir, `${runId}.json`), JSON.stringify({
      runId,
      profileId: "p1",
      startedAt: `2026-07-2${index}T00:00:00.000Z`,
      finishedAt: index === 5 ? null : `2026-07-2${index}T00:01:00.000Z`,
      finalStatus: index === 5 ? "running" : "completed",
      serverOrderNum: index + 10,
      completedOrderCount: index + 9,
      paidRenewAvailable: index === 4,
      paidRenewSkipped: index === 4,
      htmlFile: `team-order-2026072${index}T000000000Z-${runId}.html`,
    }), "utf8");
  }

  const page = await listTeamOrderArtifacts(dir, { page: 2, pageSize: 2 });

  assert.deepEqual(page.items.map((item) => item.runId), [
    "333333333333333333333333",
    "222222222222222222222222",
  ]);
  assert.equal(page.page, 2);
  assert.equal(page.pageSize, 2);
  assert.equal(page.total, 5);
  assert.equal(page.items[0].serverOrderNum, 13);
  assert.equal(page.items[0].completedOrderCount, 12);
  assert.equal(page.summary.recent.paidRenewAvailable, true);
  assert.equal(page.summary.recent.paidRenewSkipped, true);
  assert.deepEqual({
    current: page.summary?.current?.runId,
    recent: page.summary?.recent?.runId,
  }, {
    current: undefined,
    recent: "444444444444444444444444",
  });

  const bounded = await listTeamOrderArtifacts(dir, { page: -100, pageSize: 500 });
  assert.equal(bounded.page, 1);
  assert.equal(bounded.pageSize, 50);

  const defaults = await listTeamOrderArtifacts(dir, { page: null, pageSize: null });
  assert.equal(defaults.page, 1);
  assert.equal(defaults.pageSize, 20);
});

test("listTeamOrderArtifacts keeps a damaged ledger as a readError item", async (t) => {
  assert.equal(typeof listTeamOrderArtifacts, "function");
  const dir = await mkdtemp(path.join(tmpdir(), "team-order-artifacts-damaged-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(path.join(dir, "666666666666666666666666.json"), "{not-json", "utf8");

  const page = await listTeamOrderArtifacts(dir, { page: 1, pageSize: 20 });

  assert.equal(page.total, 1);
  assert.equal(page.items[0].runId, "666666666666666666666666");
  assert.equal(page.items[0].readError, true);
  assert.equal(page.items[0].htmlName, null);
});

test("listTeamOrderArtifacts keeps an unknown server order number unknown", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "team-order-artifacts-unknown-order-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const runId = "777777777777777777777777";
  await writeFile(path.join(dir, `${runId}.json`), JSON.stringify({
    runId,
    profileId: "p1",
    startedAt: "2026-07-24T00:00:00.000Z",
    finishedAt: "2026-07-24T00:01:00.000Z",
    finalStatus: "completed",
    serverOrderNum: null,
    completedOrderCount: null,
    htmlFile: `team-order-20260724T000000000Z-${runId}.html`,
  }), "utf8");

  const page = await listTeamOrderArtifacts(dir);

  assert.equal(page.items[0].serverOrderNum, null);
  assert.equal(page.items[0].completedOrderCount, null);
});
