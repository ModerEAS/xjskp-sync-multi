import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {
  createTeamOrderArchive,
  createTeamOrderRunId,
} from "./team-order-archive.mjs";
import {
  archiveOptions,
  createFakeTimers,
  readLedger,
  withTempDir,
} from "./team-order-archive-test-fixtures.mjs";

test("createTeamOrderRunId is stable and safe archive segments are enforced", async () => {
  const identity = {
    profileId: "profile-1",
    uid: "uid-1",
    startTime: 1_000,
    activeTime: 900,
  };
  const first = createTeamOrderRunId(identity);
  const second = createTeamOrderRunId({ ...identity });
  const createdTimeFallback = createTeamOrderRunId({
    profileId: "profile-1",
    uid: "uid-1",
    startTime: 1_000,
    createdTime: 900,
  });

  assert.equal(first, second);
  assert.equal(first, createdTimeFallback);
  assert.equal(
    first,
    createTeamOrderRunId({ ...identity, activeTime: 123_456 }),
  );
  assert.match(first, /^[a-f0-9]{24}$/);
  assert.notEqual(first, createTeamOrderRunId({ ...identity, uid: "uid-2" }));

  assert.throws(
    () => createTeamOrderArchive(archiveOptions("C:\\status", { profileId: "../profile" })),
    /Invalid profileId/,
  );
  assert.throws(
    () => createTeamOrderArchive(archiveOptions("C:\\status", { runId: "../run" })),
    /Invalid runId/,
  );
});

test("archives stay inside the caller supplied account status directory", async () => {
  await withTempDir("team-order-account-isolation-", async (rootDir) => {
    const firstStatusDir = path.join(rootDir, "profile-1");
    const secondStatusDir = path.join(rootDir, "profile-2");
    const firstRunId = createTeamOrderRunId({
      profileId: "profile-1",
      uid: "uid-1",
      startTime: 1_000,
      activeTime: 900,
    });
    const secondRunId = createTeamOrderRunId({
      profileId: "profile-2",
      uid: "uid-2",
      startTime: 1_000,
      activeTime: 900,
    });
    const first = createTeamOrderArchive(
      archiveOptions(firstStatusDir, { runId: firstRunId }),
    );
    const second = createTeamOrderArchive(
      archiveOptions(secondStatusDir, {
        profileId: "profile-2",
        uid: "uid-2",
        runId: secondRunId,
      }),
    );

    await Promise.all([
      first.start({ trigger: "resident-board-50", initialOrderNum: 1 }),
      second.start({ trigger: "resident-board-100", initialOrderNum: 9 }),
    ]);
    await Promise.all([first.finish({ finalStatus: "completed" }), second.flush()]);

    assert.equal(
      (await readLedger(firstStatusDir, firstRunId)).profileId,
      "profile-1",
    );
    assert.equal(
      (await readLedger(secondStatusDir, secondRunId)).profileId,
      "profile-2",
    );
    await assert.rejects(
      fs.access(path.join(firstStatusDir, "team-orders", `${secondRunId}.json`)),
    );
    await assert.rejects(
      fs.access(path.join(secondStatusDir, "team-orders", `${firstRunId}.json`)),
    );
  });
});

test("start append finish writes one durable ledger with paid renew disabled", async () => {
  await withTempDir("team-order-lifecycle-", async (statusDir) => {
    const options = archiveOptions(statusDir);
    const archive = createTeamOrderArchive(options);

    await archive.start({
      trigger: "resident-board-50",
      initialOrderNum: 1,
    });
    await archive.append({
      action: "submit",
      status: "success",
      flowerId: 23001,
      flowerName: "白百合",
      need: 15,
      inventoryBefore: 20,
      inventoryAfter: 5,
      orderNumBefore: 1,
      orderNumAfter: 2,
    });
    await archive.finish({
      finalStatus: "completed",
      finalOrderNum: 2,
      multiplier: 3,
      reward: { coin: 500 },
    });

    const ledger = await readLedger(statusDir, options.runId);
    assert.equal(ledger.events.length, 1);
    assert.equal(ledger.events[0].sequence, 1);
    assert.equal(ledger.events[0].timestampMs, Date.parse("2026-07-24T00:00:00.000Z"));
    assert.equal(ledger.initialOrderNum, 1);
    assert.equal(ledger.finalOrderNum, 2);
    assert.equal(ledger.finalStatus, "completed");
    assert.equal(ledger.paidRenew, false);
    assert.match(ledger.htmlFile, new RegExp(`^team-order-[A-Za-z0-9_-]+-${options.runId}\\.html$`));
    const html = await fs.readFile(
      path.join(statusDir, "team-orders", ledger.htmlFile),
      "utf8",
    );
    assert.match(
      html,
      /<dt>保护花跳过次数<\/dt><dd>0<\/dd>/,
    );
  });
});

test("commit writes the completed JSON and HTML once without active-challenge files", async () => {
  await withTempDir("team-order-one-shot-", async (statusDir) => {
    const renames = [];
    const fileSystem = {
      ...fs,
      async rename(fromPath, toPath) {
        renames.push({ fromPath, toPath });
        return fs.rename(fromPath, toPath);
      },
    };
    const options = archiveOptions(statusDir, { fileSystem });
    const archive = createTeamOrderArchive(options);
    const archiveDir = path.join(statusDir, "team-orders");

    await assert.rejects(fs.access(archiveDir));

    await archive.commit({
      initial: {
        trigger: "resident-board-50",
        initialOrderNum: 1,
        startedAt: "2026-07-24T00:00:00.000Z",
      },
      events: [{
        action: "submit",
        status: "success",
        flowerId: 23001,
        flowerName: "白百合",
        need: 15,
        inventoryBefore: 20,
        inventoryAfter: 5,
        orderNumBefore: 1,
        orderNumAfter: 2,
        timestampMs: Date.parse("2026-07-24T00:00:00.250Z"),
      }],
      result: {
        finalStatus: "completed",
        finalOrderNum: 2,
        serverOrderNum: 2,
        completedOrderCount: 1,
        multiplier: 1.2,
        reward: {
          raw: { 11: 2_000, 2: 1_600 },
          calculated: {
            displayed: { 11: 481_700, 2: 644_600 },
          },
          items: [
            {
              itemId: 2,
              itemName: "经验",
              rawAmount: 1_600,
              displayedAmount: 644_600,
            },
            {
              itemId: 11,
              itemName: "金币",
              rawAmount: 2_000,
              displayedAmount: 481_700,
            },
          ],
          displayText: "经验 644,600；金币 481,700",
        },
        stopReason: "server-ended",
        paidRenewAvailable: true,
        paidRenewSkipped: true,
      },
    });

    const ledger = await readLedger(statusDir, options.runId);
    const jsonTarget = path.join(archiveDir, `${options.runId}.json`);
    const htmlTarget = path.join(archiveDir, ledger.htmlFile);
    assert.deepEqual(
      renames.map(({ toPath }) => toPath).sort(),
      [htmlTarget, jsonTarget].sort(),
    );
    assert.equal(ledger.events.length, 1);
    assert.equal(ledger.events[0].timestamp, "2026-07-24T00:00:00.250Z");
    assert.equal(ledger.finishedAt, "2026-07-24T00:00:00.000Z");
    assert.equal(ledger.serverOrderNum, 2);
    assert.equal(ledger.completedOrderCount, 1);
    assert.equal(ledger.paidRenewAvailable, true);
    assert.equal(ledger.paidRenewSkipped, true);
    assert.equal(ledger.paidRenew, false);
    assert.deepEqual(ledger.orderDetails, [{
      sequence: 1,
      eventSequence: 1,
      timestamp: "2026-07-24T00:00:00.250Z",
      orderNum: 1,
      orderNumAfter: 2,
      flowerId: 23001,
      flowerName: "白百合",
      need: 15,
      inventoryBefore: 20,
      inventoryAfter: 5,
      flowerConsumed: 15,
      action: "submit",
      actionText: "提交订单",
      status: "success",
      statusText: "成功",
      submitted: true,
      description: "",
      descriptionText: "",
    }]);
    const html = await fs.readFile(htmlTarget, "utf8");
    assert.match(html, /完成订单数/);
    assert.match(html, />1</);
    assert.match(html, /检测到并已跳过/);
    assert.doesNotMatch(html, /每轮订单与提交明细/);
    assert.doesNotMatch(html, /<th>处理后库存<\/th>/);
    assert.match(
      html,
      /<dt>开始时间<\/dt><dd>2026-07-24 08:00:00<\/dd>/,
    );
    assert.match(html, /<td>2026-07-24 08:00:00<\/td>/);
    assert.match(html, /<dt>持续时间<\/dt><dd>0秒<\/dd>/);
    assert.doesNotMatch(html, /2026-07-24T00:00:00/);
    assert.match(html, /白百合/);
    assert.match(html, /经验 64,4600；金币 48,1700/);
    assert.doesNotMatch(html, /经验 644,600；金币 481,700/);
    assert.match(html, /<td>提交订单<\/td>/);
    assert.match(html, /<td>成功<\/td>/);
  });
});

test("paid renewal audit fields survive commit and render confirmed yuanbao spend", async () => {
  await withTempDir("team-order-paid-renew-audit-", async (statusDir) => {
    const options = archiveOptions(statusDir);
    const archive = createTeamOrderArchive(options);
    await archive.commit({
      initial: {
        trigger: "resident-board-50",
        initialOrderNum: 1,
        startedAt: "2026-07-24T00:00:00.000Z",
      },
      events: [{
        action: "paid-renew",
        status: "success",
        reason: "server-confirmed",
        costItemId: 1,
        costAmount: 60,
        balanceBefore: 120,
        balanceAfter: 60,
        remainingNumBefore: 1,
        remainingNumAfter: 0,
        confirmationEvidence: [
          "remaining-num-decreased",
          "yuanbao-cost-debited",
        ],
        serverConfirmed: true,
      }],
      result: {
        finalStatus: "completed",
        stopReason: "server-ended",
        paidRenewAvailable: true,
        paidRenewSkipped: false,
        paidRenewPurchasedCount: 1,
        paidRenewConfirmedCost: 60,
      },
    });

    const ledger = await readLedger(statusDir, options.runId);
    assert.equal(ledger.paidRenewPurchasedCount, 1);
    assert.equal(ledger.paidRenewConfirmedCost, 60);
    assert.equal(ledger.paidRenew, true);
    assert.deepEqual({
      costItemId: ledger.events[0].costItemId,
      costAmount: ledger.events[0].costAmount,
      balanceBefore: ledger.events[0].balanceBefore,
      balanceAfter: ledger.events[0].balanceAfter,
      remainingNumBefore: ledger.events[0].remainingNumBefore,
      remainingNumAfter: ledger.events[0].remainingNumAfter,
      confirmationEvidence: ledger.events[0].confirmationEvidence,
      serverConfirmed: ledger.events[0].serverConfirmed,
    }, {
      costItemId: 1,
      costAmount: 60,
      balanceBefore: 120,
      balanceAfter: 60,
      remainingNumBefore: 1,
      remainingNumAfter: 0,
      confirmationEvidence: [
        "remaining-num-decreased",
        "yuanbao-cost-debited",
      ],
      serverConfirmed: true,
    });
    const html = await fs.readFile(
      path.join(statusDir, "team-orders", ledger.htmlFile),
      "utf8",
    );
    assert.match(html, /<dt>自动购买次数<\/dt><dd>1<\/dd>/);
    assert.match(html, /<dt>已确认元宝消耗<\/dt><dd>60<\/dd>/);
    assert.match(html, /<td>付费续单<\/td>/);
  });
});

test("inventory shortage stays separate from errors in the completed archive summary", async () => {
  await withTempDir("team-order-shortage-summary-", async (statusDir) => {
    const options = archiveOptions(statusDir);
    const archive = createTeamOrderArchive(options);
    await archive.commit({
      initial: {
        trigger: "resident-board-50",
        initialOrderNum: 1,
        startedAt: "2026-07-24T00:00:00.000Z",
      },
      events: [
        {
          action: "submit",
          status: "success",
          flowerId: 23001,
          flowerName: "白百合",
          need: 15,
          inventoryBefore: 20,
          inventoryAfter: 5,
          flowerConsumed: 15,
          orderNumBefore: 1,
          orderNumAfter: 2,
        },
        {
          action: "inventory-shortage",
          status: "failure",
          inventoryShortage: true,
          flowerId: 23002,
          flowerName: "粉玫瑰",
          need: 30,
          inventoryBefore: 10,
          inventoryAfter: 10,
          orderNumBefore: 2,
          orderNumAfter: 2,
        },
        {
          action: "refresh",
          status: "success",
          flowerId: 23002,
          flowerName: "粉玫瑰",
          need: 30,
          inventoryBefore: 10,
          inventoryAfter: 18,
          orderNumBefore: 2,
          orderNumAfter: 2,
        },
      ],
      result: {
        finalStatus: "completed",
        finalOrderNum: 3,
        serverOrderNum: 3,
        completedOrderCount: 2,
        multiplier: 1,
        reward: null,
        stopReason: "server-ended",
      },
    });

    const ledger = await readLedger(statusDir, options.runId);
    const html = await fs.readFile(
      path.join(statusDir, "team-orders", ledger.htmlFile),
      "utf8",
    );
    assert.match(html, /<dt>成功提交<\/dt><dd>1<\/dd>/);
    assert.match(html, /<dt>库存不足<\/dt><dd>1<\/dd>/);
    assert.match(html, /<dt>刷新次数<\/dt><dd>1<\/dd>/);
    assert.match(html, /<dt>失败次数<\/dt><dd>0<\/dd>/);
    assert.match(html, /<dt>累计消耗鲜花<\/dt><dd>15<\/dd>/);
    assert.equal(ledger.orderDetails.length, 3);
    assert.equal(ledger.orderDetails[1].actionText, "库存不足");
    assert.equal(ledger.orderDetails[1].statusText, "失败");
    assert.equal(ledger.orderDetails[1].descriptionText, "库存不足");
    assert.doesNotMatch(html, /<th>处理结果<\/th>/);
    assert.match(
      html,
      /<th>操作<\/th><th>状态<\/th><th>说明<\/th>/,
    );
    assert.match(html, /<td>刷新订单<\/td>/);
    assert.match(html, /<td>库存不足<\/td>/);
    assert.doesNotMatch(html, /<td>inventory-shortage<\/td>/);
    assert.doesNotMatch(html, /<td>insufficient-inventory<\/td>/);
  });
});

test("structured business errors keep their code parameters and sync schema", async () => {
  await withTempDir("team-order-structured-error-", async (statusDir) => {
    const options = archiveOptions(statusDir);
    const archive = createTeamOrderArchive(options);
    await archive.commit({
      initial: {
        trigger: "structured-error",
        initialOrderNum: 64,
        startedAt: "2026-08-03T03:15:51.000Z",
      },
      events: [{
        action: "failure",
        status: "server-rejected",
        reason: "submit",
        error: {
          code: 301,
          param: { iid: 23_090 },
          schema: "G.ISyncData",
        },
      }],
      result: {
        finalStatus: "completed",
        finalOrderNum: 64,
        serverOrderNum: 64,
        completedOrderCount: 63,
        multiplier: 1,
        reward: null,
        stopReason: "server-ended",
      },
    });

    const ledger = await readLedger(statusDir, options.runId);
    assert.deepEqual(ledger.events[0].error, {
      code: 301,
      param: { iid: 23_090 },
      schema: "G.ISyncData",
    });
  });
});

test("each append atomically writes JSON and schedules one 225ms HTML refresh", async () => {
  await withTempDir("team-order-atomic-", async (statusDir) => {
    const writes = [];
    const renames = [];
    const fileSystem = {
      ...fs,
      async writeFile(filePath, content, encoding) {
        writes.push({ filePath, content: String(content), encoding });
        return fs.writeFile(filePath, content, encoding);
      },
      async rename(fromPath, toPath) {
        renames.push({ fromPath, toPath });
        return fs.rename(fromPath, toPath);
      },
    };
    const fakeTimers = createFakeTimers();
    const options = archiveOptions(statusDir, { fileSystem, ...fakeTimers });
    const archive = createTeamOrderArchive(options);
    await archive.start({ trigger: "startup", initialOrderNum: 1 });
    writes.length = 0;
    renames.length = 0;

    await archive.append({ action: "submit", status: "success", orderNumBefore: 1 });
    await archive.append({ action: "refresh", status: "success", orderNumBefore: 2 });

    const jsonTarget = path.join(statusDir, "team-orders", `${options.runId}.json`);
    const jsonRenames = renames.filter(({ toPath }) => toPath === jsonTarget);
    assert.equal(jsonRenames.length, 2);
    assert.notEqual(jsonRenames[0].fromPath, jsonRenames[1].fromPath);
    assert.ok(jsonRenames.every(({ fromPath }) => fromPath.endsWith(".tmp")));
    const jsonSnapshots = writes
      .filter(({ filePath }) => filePath.endsWith(".tmp") && filePath.includes(`${options.runId}.json.`))
      .map(({ content }) => JSON.parse(content));
    assert.deepEqual(jsonSnapshots.map((ledger) => ledger.events.length), [1, 2]);
    assert.equal(fakeTimers.timers.length, 1);
    assert.equal(fakeTimers.timers[0].delay, 225);

    fakeTimers.timers[0].callback();
    await archive.flush();
    const htmlWrites = writes.filter(({ content }) => content.startsWith("<!doctype html>"));
    assert.ok(htmlWrites.some(({ content }) => content.includes("提交订单")));
    assert.ok(htmlWrites.some(({ content }) => content.includes("刷新订单")));
  });
});

test("finish and flush are idempotent and force the final HTML after queued appends", async () => {
  await withTempDir("team-order-final-flush-", async (statusDir) => {
    const fakeTimers = createFakeTimers();
    const options = archiveOptions(statusDir, fakeTimers);
    const archive = createTeamOrderArchive(options);
    await archive.start({ trigger: "startup", initialOrderNum: 1 });

    const appendPromise = archive.append({
      action: "submit",
      status: "success",
      orderNumBefore: 1,
      orderNumAfter: 2,
    });
    const finishPromise = archive.finish({
      finalStatus: "completed",
      finalOrderNum: 2,
      stopReason: "server-ended",
    });
    await Promise.all([appendPromise, finishPromise]);
    const firstLedger = await readLedger(statusDir, options.runId);
    const firstFinishedAt = firstLedger.finishedAt;

    await archive.finish({
      finalStatus: "ignored-second-finish",
      finalOrderNum: 99,
    });
    await archive.flush();
    await archive.flush();

    const ledger = await readLedger(statusDir, options.runId);
    assert.equal(ledger.events.length, 1);
    assert.equal(ledger.finishedAt, firstFinishedAt);
    assert.equal(ledger.finalStatus, "completed");
    assert.equal(ledger.finalOrderNum, 2);
    const html = await fs.readFile(
      path.join(statusDir, "team-orders", ledger.htmlFile),
      "utf8",
    );
    assert.match(html, /completed/);
    assert.match(html, /server-ended/);
    assert.match(html, /提交订单/);
  });
});

test("starting the same runId resumes its JSON ledger and appends in sequence", async () => {
  await withTempDir("team-order-resume-", async (statusDir) => {
    const options = archiveOptions(statusDir);
    const first = createTeamOrderArchive(options);
    await first.start({ trigger: "startup", initialOrderNum: 4 });
    await first.append({
      action: "restore",
      status: "success",
      orderNumBefore: 4,
      orderNumAfter: 4,
    });
    await first.flush();
    const before = await readLedger(statusDir, options.runId);

    const second = createTeamOrderArchive(
      archiveOptions(statusDir, {
        runId: options.runId,
        now: () => new Date("2026-07-24T00:00:10.000Z"),
      }),
    );
    await second.start({ trigger: "must-not-replace", initialOrderNum: 99 });
    await second.append({
      action: "submit",
      status: "success",
      orderNumBefore: 4,
      orderNumAfter: 5,
    });
    await second.finish({ finalStatus: "completed", finalOrderNum: 5 });

    const ledger = await readLedger(statusDir, options.runId);
    assert.equal(ledger.trigger, "startup");
    assert.equal(ledger.initialOrderNum, 4);
    assert.equal(ledger.htmlFile, before.htmlFile);
    assert.deepEqual(
      ledger.events.map(({ sequence, action }) => [sequence, action]),
      [
        [1, "restore"],
        [2, "submit"],
      ],
    );
  });
});

