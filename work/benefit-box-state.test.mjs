import assert from "node:assert/strict";
import test from "node:test";

import {
  BENEFIT_BOX_IFACES,
  getAutoReceiveBenefitBoxActions,
  loadBenefitBoxConfig,
  summarizeBenefitBoxStatus,
} from "./benefit-box-state.mjs";

const NOW = Date.parse("2026-12-03T23:30:00+08:00");
const ONE_HOUR_MS = 60 * 60 * 1000;

function makeSync(benefitBox) {
  return { benefitBoxTot: { benefitBox } };
}

test("benefit box config exposes the official hourly cadence and cap", () => {
  const config = loadBenefitBoxConfig();
  assert.equal(config.available, true);
  assert.equal(config.boxMax, 8);
  assert.equal(config.boxCdSeconds, 3600);
  assert.deepEqual(config.rewardTypes, [1, 12, 16, 22, 26]);
});

test("benefit box uses the official hourly cadence when config is missing", () => {
  const status = summarizeBenefitBoxStatus(makeSync({ drawCnt: 1, resetCntTime: NOW }), {
    configPath: "missing-config.json",
    nowMs: NOW,
  });
  assert.equal(status.boxMax, 8);
  assert.equal(status.boxCdSeconds, 3600);
  assert.equal(status.configAvailable, false);
});

test("benefit box reports nothing to claim when no box has accumulated", () => {
  const status = summarizeBenefitBoxStatus(
    makeSync({ drawCnt: 0, resetCntTime: new Date(NOW - 10 * 60 * 1000).toISOString() }),
    { nowMs: NOW },
  );
  assert.equal(status.availableCount, 0);
  assert.equal(status.canReceive, false);
  assert.equal(status.status, "waiting");
  assert.equal(status.pendingCount, 0);
  assert.equal(Math.round(status.secondsToNextBox), 50 * 60);
  assert.deepEqual(getAutoReceiveBenefitBoxActions(status), []);
});

test("benefit box claims immediately once one hour has elapsed", () => {
  const status = summarizeBenefitBoxStatus(
    makeSync({ drawCnt: 0, resetCntTime: new Date(NOW - ONE_HOUR_MS - 5000).toISOString() }),
    { nowMs: NOW },
  );
  assert.equal(status.availableCount, 1);
  assert.equal(status.canReceive, true);
  assert.equal(status.status, "ready");
  const actions = getAutoReceiveBenefitBoxActions(status);
  assert.equal(actions.length, 1);
  assert.equal(actions[0].iface, BENEFIT_BOX_IFACES.draw);
  assert.deepEqual(actions[0].args, {});
});

test("benefit box accumulates several hours but never exceeds the cap", () => {
  const threeHoursAgo = summarizeBenefitBoxStatus(
    makeSync({ drawCnt: 0, resetCntTime: new Date(NOW - 3 * ONE_HOUR_MS).toISOString() }),
    { nowMs: NOW },
  );
  assert.equal(threeHoursAgo.availableCount, 3);
  assert.equal(threeHoursAgo.pendingCount, 3);

  const capped = summarizeBenefitBoxStatus(
    makeSync({ drawCnt: 0, resetCntTime: new Date(NOW - 20 * ONE_HOUR_MS).toISOString() }),
    { nowMs: NOW },
  );
  assert.equal(capped.availableCount, 8);
  assert.equal(capped.cappedAtMax, true);
  assert.equal(capped.nextBoxAtMs, null);
});

test("benefit box keeps the server count when the cadence has not elapsed", () => {
  const status = summarizeBenefitBoxStatus(
    makeSync({ drawCnt: 2, resetCntTime: new Date(NOW - 30 * 60 * 1000).toISOString() }),
    { nowMs: NOW },
  );
  assert.equal(status.drawCnt, 2);
  assert.equal(status.availableCount, 2);
  assert.equal(status.pendingCount, 2);
});

test("benefit box reports unknown state instead of claiming without data", () => {
  const status = summarizeBenefitBoxStatus({}, { nowMs: NOW });
  assert.equal(status.known, false);
  assert.equal(status.canReceive, false);
  assert.equal(status.status, "unknown");
  assert.deepEqual(getAutoReceiveBenefitBoxActions(status), []);
});

test("benefit box ignores a reset timestamp in the future", () => {
  const status = summarizeBenefitBoxStatus(
    makeSync({ drawCnt: 0, resetCntTime: new Date(NOW + ONE_HOUR_MS).toISOString() }),
    { nowMs: NOW },
  );
  assert.equal(status.availableCount, 0);
  assert.equal(status.canReceive, false);
});

test("benefit box action list can be capped per cycle", () => {
  const status = summarizeBenefitBoxStatus(
    makeSync({ drawCnt: 5, resetCntTime: new Date(NOW - 20 * 60 * 1000).toISOString() }),
    { nowMs: NOW },
  );
  assert.equal(status.pendingCount, 5);
  assert.equal(getAutoReceiveBenefitBoxActions(status, { maxActions: 3 }).length, 3);
});
