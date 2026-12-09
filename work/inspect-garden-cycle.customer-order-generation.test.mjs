import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  assignCycleEnv,
  customerNpcConfigForTest,
  ifacesIgnoringLazySyncAndEnters,
  makeSync,
  makeTrustedTimeAuthority,
  raw,
  withDefaultExperienceLazySync,
  writeCycleTestSettings,
  cycleTestSettingsPath,
} from "./fixtures/cycle-test-helpers.mjs";

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：顾客订单生成触发与冷却。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("runGardenCycle generates customer orders before deciding there are no customer orders", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-customer-"));
  const oldEnv = { ...process.env };
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?customer-cycle-test=${Date.now()}`);
    const requestLog = [];
    const baseSync = makeSync({}, 0);
    baseSync.$usrTot.cntMap = {
      107: { type: 107, tdyCnt: 0 },
    };
    const authorityNowMs = Date.now();
    baseSync.$timeAuthority = {
      version: 1,
      lastAcceptedSample: {
        serverMs: authorityNowMs,
        correctedServerMs: authorityNowMs,
        requestStartedAtMs: authorityNowMs,
        responseAtMs: authorityNowMs,
        rttMs: 0,
        serverOffsetMs: 0,
        acceptedAtMs: authorityNowMs,
      },
      sampleMaxAgeMs: 120_000,
    };
    baseSync.videoDouble = {
      videoCnt: 1,
      eTime: "2099-01-01T00:00:00.000Z",
    };
    baseSync.$usrTot.data.bag[300101] = 3;
    const generatedOrderSync = {
      orderCustomerTot: {
        orderCustomer: {
          orderMap: {
            501: {
              artId: 300101,
              num: 3,
              cTime: "2026-06-16T00:00:00.000Z",
            },
          },
        },
      },
    };
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(baseSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({});
        if (iface === "gs.orderCustomer.genOrder") return raw(generatedOrderSync);
        if (iface === "gs.orderCustomer.finishOrder") return raw({});
        throw new Error(`unexpected iface ${iface}`);
      },
    };
    await runGardenCycle(
      withDefaultExperienceLazySync(ws),
      "test-token",
      baseSync,
      1,
      { orderCustomerNpcConfig: customerNpcConfigForTest([4, 8], "fixture:customer-cycle-test") },
    );

    assert.deepEqual(
      ifacesIgnoringLazySyncAndEnters(requestLog),
      [
        "gs.usrLand.refresh",
        "gs.usr.heartTick",
        "gs.orderCustomer.genOrder",
        "gs.orderCustomer.finishOrder",
      ],
    );
    assert.deepEqual(requestLog.find((item) => item.iface === "gs.orderCustomer.genOrder").args, { guestNpcIdList: [] });
    assert.deepEqual(requestLog.find((item) => item.iface === "gs.orderCustomer.finishOrder").args, { npcId: 501 });

    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.runHistory.customerOrderSubmissions[0].outcome, "completed");
    assert.equal(statusJson.runHistory.customerOrderSubmissions[0].outcomeText, "完成订单");
    const statusMd = fs.readFileSync(path.join(outDir, "garden-status.md"), "utf8");
    const statusHtml = fs.readFileSync(path.join(outDir, "garden-status.html"), "utf8");
    assert.doesNotMatch(statusHtml, /<details\b/);
    assert.doesNotMatch(statusHtml, /<summary\b/);
    assert.match(statusMd, /顾客订单处理记录/);
    assert.match(statusMd, /完成订单/);
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle keeps generating customer orders when existing orders do not fill the customer limit", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-customer-fill-"));
  const oldEnv = { ...process.env };
  const settingsPath = writeCycleTestSettings(outDir);
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?customer-fill-cycle-test=${Date.now()}`);
    const requestLog = [];
    const baseOrder = {
      artId: 399999,
      num: 1,
      cTime: "2026-06-16T00:00:00.000Z",
    };
    const baseSync = {
      ...makeSync({}, 0),
      $timeAuthority: makeTrustedTimeAuthority(),
      videoDouble: {
        videoCnt: 1,
        eTime: "2099-01-01T00:00:00.000Z",
      },
      $usrTot: {
        data: {
          bag: {
            23001: 1,
            23002: 1,
            23003: 1,
          },
        },
        cntMap: {
          107: { type: 107, tdyCnt: 0 },
        },
      },
      flowerArtTot: {
        flowerArt: {
          makeList: [],
        },
      },
      orderCustomerTot: {
        orderCustomer: {
          orderMap: {
            1: baseOrder,
          },
        },
      },
    };
    const generatedOrderSync = {
      orderCustomerTot: {
        orderCustomer: {
          orderMap: {
            1: baseOrder,
            4: baseOrder,
            6: baseOrder,
          },
        },
      },
    };
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(baseSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({});
        if (iface === "gs.orderCustomer.genOrder") return raw(generatedOrderSync);
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(
      withDefaultExperienceLazySync(ws),
      "test-token",
      baseSync,
      1,
      { orderCustomerNpcConfig: customerNpcConfigForTest([1, 4, 6], "fixture:customer-fill-cycle-test") },
    );

    assert.deepEqual(requestLog.find((item) => item.iface === "gs.orderCustomer.genOrder").args, { guestNpcIdList: [] });
    assert.equal(requestLog.some((item) => item.iface === "gs.orderCustomer.finishOrder"), false);
    assert.equal(requestLog.some((item) => item.iface === "gs.orderCustomer.rejectOrder"), false);
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle fails closed when customer NPC unlock state is missing", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-customer-infer-"));
  const oldEnv = { ...process.env };
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?customer-infer-cycle-test=${Date.now()}`);
    const requestLog = [];
    const baseOrder = {
      artId: 399999,
      num: 1,
      cTime: "2026-06-16T00:00:00.000Z",
    };
    const baseSync = {
      ...makeSync({}, 0),
      $timeAuthority: makeTrustedTimeAuthority(),
      videoDouble: {
        videoCnt: 1,
        eTime: "2099-01-01T00:00:00.000Z",
      },
      $usrTot: {
        data: {
          bag: {
            23001: 1,
            23002: 1,
            23003: 1,
          },
        },
        cntMap: {
          107: { type: 107, tdyCnt: 0 },
        },
      },
      flowerArtTot: {
        flowerArt: {
          makeList: [],
        },
      },
      orderCustomerTot: {
        orderCustomer: {
          orderMap: {
            2: baseOrder,
          },
        },
      },
    };
    const generatedOrderSync = {
      orderCustomerTot: {
        orderCustomer: {
          orderMap: {
            2: baseOrder,
          },
        },
      },
    };
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(baseSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({});
        if (iface === "gs.orderCustomer.genOrder") return raw(generatedOrderSync);
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(
      withDefaultExperienceLazySync(ws),
      "test-token",
      baseSync,
      1,
      {
        orderCustomerNpcConfig: {
          ...customerNpcConfigForTest([1, 2, 3], "fixture:customer-infer-cycle-test"),
          npcs: {
            1: { id: 1, maintaskId: 1 },
            2: { id: 2, maintaskId: 2 },
            3: { id: 3, maintaskId: 3 },
          },
        },
      },
    );

    assert.equal(requestLog.some((item) => item.iface === "gs.orderCustomer.genOrder"), false);
    assert.equal(requestLog.some((item) => item.iface === "gs.orderCustomer.finishOrder"), false);
    assert.equal(requestLog.some((item) => item.iface === "gs.orderCustomer.rejectOrder"), false);
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle skips customer order generation while nextGenTime is cooling down", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-customer-cooldown-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  Date.now = () => Date.parse("2026-06-16T10:00:00.000Z");
  const settingsPath = writeCycleTestSettings(outDir);
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?customer-cooldown-cycle-test=${Date.now()}`);
    const requestLog = [];
    const baseSync = {
      ...makeSync({}, 0),
      orderCustomerTot: {
        orderCustomer: {
          nextGenTime: "2026-06-16T10:05:00.000Z",
          orderMap: {},
        },
      },
    };
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(baseSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({});
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", baseSync, 1);

    assert.deepEqual(
      ifacesIgnoringLazySyncAndEnters(requestLog),
      [
        "gs.usrLand.refresh",
        "gs.usr.heartTick",
      ],
    );
    assert.equal(requestLog.some((item) => item.iface === "gs.orderCustomer.genOrder"), false);
  } finally {
    process.env = oldEnv;
    Date.now = oldNow;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
