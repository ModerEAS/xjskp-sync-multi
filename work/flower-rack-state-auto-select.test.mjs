import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { summarizeFlowerRackStatus } from "./flower-rack-state.mjs";
import {
  autoSelectFixture,
  autoSelectSync,
  matureRackMap,
} from "./flower-rack-state-test-support.mjs";

test("flower rack keeps the user's explicit target art and never overrides it by auto selection", () => {
  const nowMs = Date.parse("2026-06-16T02:00:00.000Z");
  const fixture = autoSelectFixture();
  const sync = autoSelectSync({ nowMs });

  const status = summarizeFlowerRackStatus(sync, {
    nowMs,
    ...fixture,
    targetArtId: 301001,
    settings: { flowerRackTargetArtId: 301001, flowerRackAutoSelectTargetArt: true },
  });

  // 用户选的是 301001（净收益更低），自动选择绝不能覆盖
  assert.equal(status.targetArt.artId, 301001);
  assert.equal(status.targetArt.targetArtSource, "profile");
  assert.equal(status.targetArt.enabled, true);
  assert.equal(status.sellPlanCount, 6);
  assert.equal(status.actions.at(-1).args.sellMap[1][0], 301001);
});

test("flower rack auto-selects the highest net-gold target art when the account has no explicit selection", () => {
  const nowMs = Date.parse("2026-06-16T02:00:00.000Z");
  const fixture = autoSelectFixture();
  const sync = autoSelectSync({ nowMs });

  const status = summarizeFlowerRackStatus(sync, {
    nowMs,
    ...fixture,
    settings: { flowerRackTargetArtId: null, flowerRackAutoSelectTargetArt: true },
  });

  assert.equal(status.targetArt.targetArtSource, "auto");
  assert.equal(status.targetArt.artId, 301000);
  assert.equal(status.targetArt.netGoldPerHour, (200 - 45) * 15);
  assert.equal(status.targetArt.autoSelectReason.includes("净收益最高"), true);
  assert.equal(status.sellPlanCount, 6);
  const sell = status.actions.find((action) => action.type === "sell");
  assert.equal(sell.args.sellMap[1][0], 301000);
  // 300101 库存 15 件 ⇒ 只够 1 组，不该被选中（301000 库存够 33 组）
  assert.match(status.reasonText, /库存够/);
});

test("flower rack auto selection reports vase ownership availability for the picked owned-vase recipe", () => {
  const nowMs = Date.parse("2026-06-16T02:00:00.000Z");
  const fixture = autoSelectFixture();
  const sync = autoSelectSync({ nowMs });

  const status = summarizeFlowerRackStatus(sync, {
    nowMs,
    ...fixture,
    settings: { flowerRackTargetArtId: null, flowerRackAutoSelectTargetArt: true },
  });

  assert.equal(status.targetArt.artId, 301000);
  assert.equal(status.targetArt.vaseOwned, true);
  assert.equal(status.targetArt.vaseOwnershipKnown, true);
  assert.equal(status.targetArt.availability?.vaseOwnershipKnown, true);
  assert.equal(status.targetArt.availability?.excludedByVaseCount, 0);
  assert.deepEqual(status.targetArt.excludedReasons, []);
});

test("flower rack auto selection skips a recipe whose vase is not owned and falls back to an owned one", () => {
  const nowMs = Date.parse("2026-06-16T02:00:00.000Z");
  const fixture = autoSelectFixture();
  // 301000 净收益最高，但配方要求 3008 花瓶（未拥有）；301001 需要 3001（已拥有）。
  fixture.flowerArtConfig.arts[301000].vaseId = 3008;
  const sync = autoSelectSync({ nowMs });

  const status = summarizeFlowerRackStatus(sync, {
    nowMs,
    ...fixture,
    settings: { flowerRackTargetArtId: null, flowerRackAutoSelectTargetArt: true },
  });

  assert.equal(status.targetArt.targetArtSource, "auto");
  assert.equal(status.targetArt.artId, 301001);
  assert.equal(status.targetArt.vaseOwned, true);
  assert.equal(status.targetArt.availability?.vaseOwnershipKnown, true);
  assert.deepEqual(status.targetArt.availability?.missingVaseIds, [3008]);
  const excluded = status.targetArt.excludedReasons?.find((row) => row.artId === 301000);
  assert.equal(excluded?.vaseId, 3008);
  assert.equal(excluded?.code, "vase-not-owned");
  assert.match(status.targetArt.autoSelectReason, /花瓶/);
  assert.match(status.targetArt.autoSelectReason, /3008/);
});

test("flower rack auto selection picks nothing when every craftable recipe needs an unowned vase", () => {
  const nowMs = Date.parse("2026-06-16T02:00:00.000Z");
  const fixture = autoSelectFixture();
  fixture.flowerArtConfig.arts[301000].vaseId = 3008;
  fixture.flowerArtConfig.arts[301001].vaseId = 3009;
  const sync = autoSelectSync({ nowMs });

  const status = summarizeFlowerRackStatus(sync, {
    nowMs,
    ...fixture,
    settings: { flowerRackTargetArtId: null, flowerRackAutoSelectTargetArt: true },
  });

  assert.equal(status.targetArt.artId, null);
  assert.equal(status.targetArt.targetArtSource, "none");
  assert.equal(status.targetArt.enabled, false);
  assert.equal(status.sellPlanCount, 0);
  assert.equal(status.targetArt.availability?.vaseOwnershipKnown, true);
  assert.deepEqual(status.targetArt.availability?.missingVaseIds, [3008, 3009]);
  assert.deepEqual(
    status.targetArt.excludedReasons?.map((row) => [row.artId, row.code]),
    [[301000, "vase-not-owned"], [301001, "vase-not-owned"]],
  );
  assert.match(status.targetArt.autoSelectReason, /花瓶/);
});

test("flower rack auto selection fails closed when vaseTot ownership is missing", () => {
  const nowMs = Date.parse("2026-06-16T02:00:00.000Z");
  const fixture = autoSelectFixture();
  const sync = autoSelectSync({ nowMs, vaseTot: null });

  const status = summarizeFlowerRackStatus(sync, {
    nowMs,
    ...fixture,
    settings: { flowerRackTargetArtId: null, flowerRackAutoSelectTargetArt: true },
  });

  assert.equal(status.targetArt.artId, null);
  assert.equal(status.targetArt.targetArtSource, "none");
  assert.equal(status.targetArt.enabled, false);
  assert.equal(status.targetArt.availability?.vaseOwnershipKnown, false);
  assert.equal(status.targetArt.excludedReasons?.[0]?.code, "vase-ownership-unknown");
  assert.match(status.targetArt.autoSelectReason, /无法确认花瓶/);
});

test("flower rack explicit target art still tries when its vase is not owned", () => {
  const nowMs = Date.parse("2026-06-16T02:00:00.000Z");
  const fixture = autoSelectFixture();
  // 301001 在真实静态配置里也存在（getShelfConfig 校验显式 id 时用默认配置）；把配方改成未拥有的 3008 花瓶。
  fixture.flowerArtConfig.arts[301001].vaseId = 3008;
  const sync = autoSelectSync({ nowMs });

  const status = summarizeFlowerRackStatus(sync, {
    nowMs,
    ...fixture,
    settings: { flowerRackTargetArtId: 301001, flowerRackAutoSelectTargetArt: true },
  });

  // 显式选择的行为不变：不覆盖、不做花瓶拥有拦截，仍尝试制作与上架。
  assert.equal(status.targetArt.artId, 301001);
  assert.equal(status.targetArt.targetArtSource, "profile");
  assert.equal(status.targetArt.enabled, true);
  assert.equal(status.targetArt.vaseOwned, false);
  assert.equal(status.targetArt.vaseOwnershipKnown, true);
  const make = status.actions.find((action) => action.type === "makeFlowerArt");
  assert.equal(make?.args?.vaseId, 3008);
  assert.equal(make?.args?.num, 72);
  assert.equal(status.sellPlanCount, 6);
});

test("flower rack stays off and only collects when the auto selection finds nothing craftable", () => {
  const nowMs = Date.parse("2026-06-16T02:00:00.000Z");
  const fixture = autoSelectFixture();
  // 花材一件都做不出一组（12 件）
  const sync = autoSelectSync({ nowMs, flowerStock: { 23001: 5, 23002: 3 } });

  const status = summarizeFlowerRackStatus(sync, {
    nowMs,
    ...fixture,
    settings: { flowerRackTargetArtId: null, flowerRackAutoSelectTargetArt: true },
  });

  assert.equal(status.targetArt.targetArtSource, "none");
  assert.equal(status.targetArt.artId, null);
  assert.equal(status.targetArt.enabled, false);
  assert.equal(status.sellPlanCount, 0);
  assert.deepEqual(status.actions.map((action) => action.type), Array(6).fill("recvSellMoney"));
  assert.match(status.reasonText, /未设置上架花艺/);
  // 状态页要能看出"为什么没自动选上"
  assert.match(status.targetArt.autoSelectReason, /凑不满一组/);
});

test("flower rack auto selection steps down when the best art would starve live resident orders", () => {
  const nowMs = Date.parse("2026-06-16T02:00:00.000Z");
  const fixture = autoSelectFixture();
  // 普通居民订单还要 390 个 23001；库存 400 ⇒ 做 1 组(12) 后剩 388 < 390，会饿死订单
  const sync = autoSelectSync({
    nowMs,
    orderMap: {
      1: { boxId: 1, npcId: 1, dialogId: 1, flowers: [[23001, 390]], cTime: new Date(nowMs).toISOString(), cdTime: new Date(nowMs).toISOString() },
    },
  });

  const status = summarizeFlowerRackStatus(sync, {
    nowMs,
    ...fixture,
    settings: { flowerRackTargetArtId: null, flowerRackAutoSelectTargetArt: true },
  });

  assert.equal(status.targetArt.targetArtSource, "auto");
  assert.equal(status.targetArt.artId, 301001);
  assert.match(status.targetArt.autoSelectReason, /订单/);
  assert.equal(status.sellPlanCount, 6);
});

test("flower rack does nothing when auto selection is disabled in account settings", () => {
  const nowMs = Date.parse("2026-06-16T02:00:00.000Z");
  const fixture = autoSelectFixture();
  const sync = autoSelectSync({ nowMs });

  const status = summarizeFlowerRackStatus(sync, {
    nowMs,
    ...fixture,
    settings: { flowerRackTargetArtId: null, flowerRackAutoSelectTargetArt: false },
  });

  assert.equal(status.targetArt.artId, null);
  assert.equal(status.targetArt.targetArtSource, "none");
  assert.equal(status.targetArt.enabled, false);
  assert.equal(status.sellPlanCount, 0);
  assert.match(status.reasonText, /未设置上架花艺/);
});

test("flower rack auto selection is off by default so an unset account keeps the legacy no-shelf behavior", () => {
  // 用户硬指令「没有测试完的不要进入生产环境」⇒ flowerRackAutoSelectTargetArt 默认 false。
  // 关闭时的行为必须与旧版本完全相同：不制作、不上架、只收到期金币（零副作用）。
  const nowMs = Date.parse("2026-06-16T02:00:00.000Z");
  const fixture = autoSelectFixture();
  const sync = autoSelectSync({ nowMs });
  const makeCount = (status) => status.actions.filter((action) => action.type === "makeFlowerArt").length;

  const withSettings = summarizeFlowerRackStatus(sync, { nowMs, ...fixture, settings: {} });
  const noSettings = summarizeFlowerRackStatus(sync, { nowMs, ...fixture });

  for (const status of [withSettings, noSettings]) {
    assert.equal(status.targetArt.artId, null);
    assert.equal(status.targetArt.targetArtSource, "none");
    assert.equal(status.targetArt.enabled, false);
    assert.equal(status.sellPlanCount, 0);
    assert.equal(status.madeCount, 0);
    assert.equal(makeCount(status), 0);
    assert.deepEqual(status.actions.map((action) => action.type), Array(6).fill("recvSellMoney"));
    assert.match(status.reasonText, /未设置上架花艺/);
  }
});

test("flower rack auto selection reads flowerRackAutoSelectTargetArt from runtime settings file", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-flower-rack-auto-"));
  try {
    const nowMs = Date.parse("2026-06-16T02:00:00.000Z");
    const fixture = autoSelectFixture();
    const sync = autoSelectSync({ nowMs });
    const settingsPath = path.join(dir, "profile.json");

    // 默认（设置文件里没有该键 / 未设置花艺）⇒ 自动选择关闭，行为 == 现状：不上架。
    await writeFile(settingsPath, JSON.stringify({ flowerRackTargetArtId: null }), "utf8");
    const defaultStatus = summarizeFlowerRackStatus(sync, { nowMs, ...fixture, settingsPath });
    assert.equal(defaultStatus.targetArt.artId, null);
    assert.equal(defaultStatus.targetArt.targetArtSource, "none");
    assert.equal(defaultStatus.sellPlanCount, 0);

    // 显式开启 ⇒ 自动挑一个净收益最高的上架。
    await writeFile(settingsPath, JSON.stringify({
      flowerRackTargetArtId: null,
      flowerRackAutoSelectTargetArt: true,
    }), "utf8");
    const autoStatus = summarizeFlowerRackStatus(sync, { nowMs, ...fixture, settingsPath });
    assert.equal(autoStatus.targetArt.targetArtSource, "auto");
    assert.equal(autoStatus.targetArt.artId, 301000);

    // 显式关闭 ⇒ 不做自动选（即便有可做候选）。
    await writeFile(settingsPath, JSON.stringify({
      flowerRackTargetArtId: null,
      flowerRackAutoSelectTargetArt: false,
    }), "utf8");
    const offStatus = summarizeFlowerRackStatus(sync, { nowMs, ...fixture, settingsPath });
    assert.equal(offStatus.targetArt.artId, null);
    assert.equal(offStatus.targetArt.targetArtSource, "none");
  }
  finally {
    await rm(dir, { recursive: true, force: true });
  }
});
