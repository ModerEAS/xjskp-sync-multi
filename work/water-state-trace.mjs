import { getWaterDropAuthority, getWaterDropStatus } from "./garden-resource-status.mjs";
import { buildWaterDropTimingProbe, hasOwnItemValue, readOwnItemValue } from "./garden-waterdrop-authority.mjs";

// 只增诊断：按固定检查点输出有限数值/布尔/枚举，不修改同步包、不发请求。
const WATER_STATE_TRACE_CHECKPOINTS = new Set([
  "group-returned",
  "group-assigned",
  "refresh-returned",
  "before-local-set-water-count",
  "after-local-set-water-count",
  "growth-returned",
  "growth-assigned",
  "first-water-returned",
  "first-water-assigned",
  "after-post-water-growth-merge",
  "fill-water-returned",
  "fill-water-assigned",
  "after-fill-water-merge",
  "final-growth-returned",
  "final-growth-merged",
  "gateway-merge-before",
  "gateway-merge-after",
  "before-summary",
  "after-reward-mainTask",
  "after-reward-dailyTask",
  "after-reward-benefitBox",
  "after-reward-dailySign",
  "after-reward-levelReward",
  "after-reward-collection",
  "after-reward-taskExtra",
  "after-reward-mailClaim",
  "after-reward-orderMilestones",
  "after-reward-cyclicStory-scheduled",
  "after-reward-cyclicStory",
  "after-reward-cyclicNote-scheduled",
  "after-reward-cyclicNote",
]);

export function waterStateTrace(checkpoint, cycle, syncValue) {
  if (!WATER_STATE_TRACE_CHECKPOINTS.has(checkpoint)) return;
  const localNowMs = Date.now();
  const status = getWaterDropStatus(syncValue);
  const probe = buildWaterDropTimingProbe({
    waterCountBefore: status.count,
    waterCountAfter: status.count,
    authority: getWaterDropAuthority(syncValue),
    responseValue: syncValue,
    responseSource: "sync-state",
    timeAuthority: syncValue?.$timeAuthority || null,
    localNowMs,
  });
  const rawBag = syncValue?.$usrTot?.data?.bag;
  const rawBag7Present = hasOwnItemValue(rawBag, 7);
  const rawBag7 = rawBag7Present ? readOwnItemValue(rawBag, 7) : null;
  console.log(JSON.stringify({
    step: "waterStateTrace",
    checkpoint,
    cycle: Math.max(0, Math.floor(Number(cycle) || 0)),
    computedWaterCount: status.count,
    localBaseWaterCount: status.baseCount,
    authorityTrust: probe.waterDropTrust,
    authorityCountKnown: probe.authorityWaterDropCountKnown,
    authorityCount: probe.authorityWaterDropCountKnown ? probe.authorityWaterDropCount : -1,
    authorityReason: probe.waterDropReason,
    clockCorrected: probe.usesCorrectedClock,
    clockOffsetMs: probe.clockOffsetMs,
    rawBag7Present,
    rawBag7Value: rawBag7 != null ? Math.max(0, Math.floor(rawBag7)) : -1,
    explicitWaterCountKnown: probe.responseExplicitCountKnown,
    explicitWaterDropCount: probe.responseExplicitCountKnown ? probe.responseExplicitWaterDropCount : -1,
    itemExt7Present: probe.responseHasItemExt7,
    waterLemsPresent: probe.responseHasLems,
    waterLemsAgeKnown: probe.responseLemsAgeKnown,
    waterLemsAgeMs: probe.responseLemsAgeKnown ? probe.responseLemsAgeMs : -1,
    responseExtForm: probe.responseExtForm,
    lemsValueForm: probe.responseLemsValueForm,
  }));
}
