// 种植选择日志：把「这轮推荐种哪朵花、为什么」完整打一条结构化日志（排查种植决策用）。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（P2-③ 批），逻辑零改动。
// ⚠️ 本模块不含模块级可变状态，也不收 state（纯日志工具，只读同步包）。
//
// 本批唯一的「改动面」：签名行加 export（1 行）；函数体 72 行逐字未改。

import { logStructured } from "./automation-session-ws.mjs";
import { resolvePlantSelectionRuleText } from "./garden-land-plant-line.mjs";
import { getState } from "./garden-resource-status.mjs";
import { getCultivatedFlowerInventory } from "./garden-state.mjs";
import { decorateFlowerRows } from "./status-document-format.mjs";
import {
  formatMaturitySeconds,
  formatPlainSeconds,
} from "./status-format-html.mjs";
import {
  flowerName,
  formatDateTime,
  loadFlowerNameMap,
} from "./status-format.mjs";

export function logPlantSelectionParsed(syncValue, context = {}) {
  const { flowerNames: providedFlowerNames, ...logContext } = context;
  const flowerNames = providedFlowerNames || loadFlowerNameMap();
  const inventory = getCultivatedFlowerInventory(syncValue);
  const state = getState(syncValue);
  const selected = state.recommendation.plantFlower;
  const selectedInventory = selected
    ? inventory.find((item) => item.flowerId === selected.flowerId)
    : null;
  const fullEntry = {
    step: "plantSelectionParsed",
    rule: resolvePlantSelectionRuleText(),
    inventoryScope: "cultivation level > 1 only",
    inventorySource: "$usrTot.data.bag merged with $usrTot.itemAddChg.itemMap",
    ...logContext,
    selected: selected ? {
      flowerId: selected.flowerId,
      flowerName: flowerName(selected.flowerId, flowerNames),
      count: selected.count,
      lvl: selected.lvl,
      plantPriorityReason: selected.plantPriorityReason,
      palaceOrderNeed: selected.palaceOrderNeed,
      palaceOrderHave: selected.palaceOrderHave,
      palaceOrderMissing: selected.palaceOrderMissing,
      maturitySeconds: selectedInventory?.maturitySeconds ?? null,
      maturityRawCd: selectedInventory?.maturityRawCd ?? null,
      maturityTimeStep: selectedInventory?.maturityTimeStep ?? null,
      maturityText: formatMaturitySeconds(selectedInventory?.maturitySeconds),
      baseMaturityText: formatMaturitySeconds(selectedInventory?.maturityRawCd),
      advanceHarvestIntervalReductionSeconds: selectedInventory?.advanceHarvestIntervalReductionSeconds ?? 0,
      advanceHarvestIntervalReductionText: formatPlainSeconds(selectedInventory?.advanceHarvestIntervalReductionSeconds ?? 0),
      advanceEffects: selectedInventory?.advanceEffects || {},
      advanceSlots: selectedInventory?.advanceSlots || [],
      maturitySource: selectedInventory?.maturitySource || "-",
      cTimeText: formatDateTime(selected.cTime),
    } : null,
    inventorySortedTop20: decorateFlowerRows(inventory.slice(0, 20), flowerNames),
    candidateSortedTop10: state.candidates.slice(0, 10).map((item) => ({
      flowerId: item.flowerId,
      flowerName: flowerName(item.flowerId, flowerNames),
      count: item.count,
      lvl: item.lvl,
      plantPriorityReason: item.plantPriorityReason,
      palaceOrderNeed: item.palaceOrderNeed,
      palaceOrderHave: item.palaceOrderHave,
      palaceOrderMissing: item.palaceOrderMissing,
      cTimeText: formatDateTime(item.cTime),
    })),
  };
  logStructured(fullEntry, {
    step: "plantSelectionParsed",
    cycle: context.cycle ?? null,
    mode: context.mode ?? null,
    emptyLandCount: context.emptyLandCount ?? null,
    selected: fullEntry.selected ? {
      flowerId: fullEntry.selected.flowerId,
      flowerName: fullEntry.selected.flowerName,
      count: fullEntry.selected.count,
      lvl: fullEntry.selected.lvl,
      plantPriorityReason: fullEntry.selected.plantPriorityReason,
      palaceOrderMissing: fullEntry.selected.palaceOrderMissing,
      maturityText: fullEntry.selected.maturityText,
    } : null,
    candidateTop3: fullEntry.candidateSortedTop10.slice(0, 3).map((item) => ({
      flowerId: item.flowerId,
      flowerName: item.flowerName,
      count: item.count,
      lvl: item.lvl,
      plantPriorityReason: item.plantPriorityReason,
      palaceOrderMissing: item.palaceOrderMissing,
    })),
  });
}
