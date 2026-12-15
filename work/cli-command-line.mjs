// 一次性命令线：ACTION=orders-status / plant-one / plant-empty|plant-all-empty 三条命令的业务实现。
//
// 来源：从 work/inspect-garden-dryrun.mjs 的 mainInternal 里逐字搬出（P2-④ 批），逻辑零改动。
// 主文件只留下「登录 → 前同步 → 主循环 → 分发给命令 → 汇总输出」，命令实现都在这里。
//
// ⚠️ 本模块不含模块级可变状态：orders-status 要用状态宿主（logOrderStatusParsed / writeStatusDocuments 都要它），
//    由调用方通过 state 注入；两个种植命令不碰状态宿主、不读 state。
//    state 不给默认值，漏传当场 TypeError。
//
// 环境变量口径（搬动时逐字保留，勿改）：
//   · LAND_ID             plant-one 指定地块；缺省取第一块空地
//   · FLOWER_ID           plant-one / plant-empty 指定花；缺省取推荐花
//   · LAND_IDS            plant-empty / plant-all-empty 指定地块列表（逗号分隔）；缺省取全部空地
//   · NO_PLANT_FALLBACK=1 关掉「plantBatch 失败后逐块 plant」的兜底
//   · ACTION              决定走哪条命令（本模块内部也直接读它来打日志 mode）
//
// 三个命令的返回约定：
//   · runOrdersStatusCommand：无返回值；自己落 ordersStatus 状态文档、等延迟、关会话（与原分支一致）
//   · runPlantOneCommand / runPlantEmptyCommand：返回 { syncValue, land, recommendation }，
//     供主文件后面的 SUMMARY_ONLY / dryRun 汇总输出用（原地块也是把这三个变量写回外层的）。

import { summarizeLand } from "./automation-experience-guard-line.mjs";
import { waitForAutomationDelay } from "./automation-session-ws.mjs";
import { washResponse } from "./game-protocol-codec.mjs";
import { debugLandRaw } from "./game-ws-session-line.mjs";
import { refreshInventoryBeforePlant } from "./garden-land-refresh-line.mjs";
import {
  mergeGameSync as mergeLandSync,
  summarizePlantCandidates,
} from "./garden-state.mjs";
import { logOrderStatusParsed } from "./order-status-log.mjs";
import { logPlantSelectionParsed } from "./plant-selection-log.mjs";
import { writeStatusDocuments } from "./status-document-store.mjs";

export async function runOrdersStatusCommand(ws, gsToken, syncValue, options, state) {
  const orderRaw = await ws.request("gs.orderFlower.enter", {}, gsToken);
  const orderRsp = washResponse(orderRaw);
  if (orderRsp.errMsg) throw new Error(`Order flower enter failed: ${JSON.stringify(orderRsp.errMsg)}`);
  if (orderRsp.value) syncValue = mergeLandSync(syncValue, orderRsp.value);
  console.log(JSON.stringify({ step: "orderFlowerEnter", dsName: orderRsp.dsName, err: null }));
  logOrderStatusParsed(syncValue, { iface: "gs.orderFlower.enter" }, state);
  writeStatusDocuments(syncValue, { step: "ordersStatus", cycle: "orders-status" }, state);
  await waitForAutomationDelay(100, options);
  ws.close();
  return;
}

export async function runPlantOneCommand(ws, gsToken, syncValue, plantContext, options) {
  let land = plantContext.land;
  let candidates = plantContext.candidates;
  let recommendation = plantContext.recommendation;

  const landId = Number(process.env.LAND_ID || recommendation.emptyLandIds[0]);
  if (!landId) throw new Error("No empty land available for plant-one");

  syncValue = await refreshInventoryBeforePlant(ws, gsToken, syncValue, "plantOneInventoryRefreshBeforePlant");
  land = summarizeLand(syncValue);
  candidates = summarizePlantCandidates(syncValue);
  recommendation = {
    harvestLandIds: land.mature.map((item) => item.landId),
    emptyLandIds: land.empty,
    plantFlower: candidates[0] || null,
    candidateTop5: candidates.slice(0, 5),
  };
  logPlantSelectionParsed(syncValue, {
    mode: "plant-one",
    targetLandId: landId,
    emptyLandCount: recommendation.emptyLandIds.length,
  });

  const flowerId = Number(process.env.FLOWER_ID || recommendation.plantFlower?.flowerId);
  if (!flowerId) throw new Error("No plant candidate available for plant-one");

  console.log(JSON.stringify({ step: "plantOnePlan", landId, flowerId }));
  const plantRaw = await ws.request("gs.usrLand.plant", { landId, flowerId }, gsToken);
  const plant = washResponse(plantRaw);
  debugLandRaw("plantOne", plantRaw, plant.value);
  if (plant.errMsg) throw new Error(`Plant failed: ${JSON.stringify(plant.errMsg)}`);
  syncValue = mergeLandSync(syncValue, plant.value);
  console.log(JSON.stringify({ step: "plantOne", dsName: plant.dsName, err: null }));

  const verifyRaw = await ws.request("gs.usrLand.refresh", {}, gsToken);
  const verify = washResponse(verifyRaw);
  if (verify.errMsg) throw new Error(`Verify refresh failed: ${JSON.stringify(verify.errMsg)}`);
  syncValue = mergeLandSync(syncValue, verify.value);
  const verifyLand = summarizeLand(syncValue);
  const planted = verifyLand.rows.find((row) => row.landId === landId);
  console.log(JSON.stringify({
    step: "plantOneVerify",
    planted,
    emptyCount: verifyLand.empty.length,
    growingCount: verifyLand.growing.length,
    matureCount: verifyLand.mature.length,
  }, null, 2));
  land = verifyLand;
  candidates = summarizePlantCandidates(syncValue);
  recommendation = {
    harvestLandIds: land.mature.map((item) => item.landId),
    emptyLandIds: land.empty,
    plantFlower: candidates[0] || null,
    candidateTop5: candidates.slice(0, 5),
  };
  return { syncValue, land, recommendation };
}

export async function runPlantEmptyCommand(ws, gsToken, syncValue, plantContext, options) {
  let land = plantContext.land;
  let candidates = plantContext.candidates;
  let recommendation = plantContext.recommendation;

  const landIds = (process.env.LAND_IDS
    ? process.env.LAND_IDS.split(",").map((item) => Number(item.trim())).filter(Boolean)
    : recommendation.emptyLandIds
  );
  if (!landIds.length) {
    console.log(JSON.stringify({
      step: "plantEmptySkip",
      reason: "no-empty-land",
      emptyCount: 0,
      growingCount: land.growing.length,
      matureCount: land.mature.length,
    }));
  } else {
    syncValue = await refreshInventoryBeforePlant(ws, gsToken, syncValue, "plantEmptyInventoryRefreshBeforePlant");
    land = summarizeLand(syncValue);
    candidates = summarizePlantCandidates(syncValue);
    recommendation = {
      harvestLandIds: land.mature.map((item) => item.landId),
      emptyLandIds: land.empty,
      plantFlower: candidates[0] || null,
      candidateTop5: candidates.slice(0, 5),
    };
    logPlantSelectionParsed(syncValue, {
      mode: process.env.ACTION,
      targetLandCount: landIds.length,
      emptyLandCount: recommendation.emptyLandIds.length,
    });
    const flowerId = Number(process.env.FLOWER_ID || recommendation.plantFlower?.flowerId);
    if (!flowerId) throw new Error("No plant candidate available for plant-empty");

    console.log(JSON.stringify({ step: "plantEmptyPlan", landCount: landIds.length, flowerId, firstLandId: landIds[0], lastLandId: landIds[landIds.length - 1] }));
    let plantedBy = "plantBatch";
    let plantRaw = await ws.request("gs.usrLand.plantBatch", { landIds, flowerId }, gsToken);
    let plant = washResponse(plantRaw);
    if (plant.errMsg && process.env.NO_PLANT_FALLBACK !== "1") {
      plantedBy = "plant";
      for (const landId of landIds) {
        const oneRaw = await ws.request("gs.usrLand.plant", { landId, flowerId }, gsToken);
        const one = washResponse(oneRaw);
        if (one.errMsg) throw new Error(`Plant failed on land ${landId}: ${JSON.stringify(one.errMsg)}`);
        syncValue = mergeLandSync(syncValue, one.value);
      }
    } else {
      if (plant.errMsg) throw new Error(`Plant batch failed: ${JSON.stringify(plant.errMsg)}`);
      syncValue = mergeLandSync(syncValue, plant.value);
    }
    console.log(JSON.stringify({ step: "plantEmpty", plantedBy, landCount: landIds.length, flowerId }));

    const verifyRaw = await ws.request("gs.usrLand.refresh", {}, gsToken);
    const verify = washResponse(verifyRaw);
    if (verify.errMsg) throw new Error(`Verify refresh failed: ${JSON.stringify(verify.errMsg)}`);
    syncValue = mergeLandSync(syncValue, verify.value);
    const verifyLand = summarizeLand(syncValue);
    const plantedRows = verifyLand.rows.filter((row) => landIds.includes(row.landId));
    console.log(JSON.stringify({
      step: "plantEmptyVerify",
      requestedCount: landIds.length,
      plantedCount: plantedRows.filter((row) => !row.empty && row.flowerId === flowerId).length,
      emptyCount: verifyLand.empty.length,
      growingCount: verifyLand.growing.length,
      matureCount: verifyLand.mature.length,
      flowerId,
      sample: plantedRows.slice(0, 5),
    }, null, 2));
    land = verifyLand;
    candidates = summarizePlantCandidates(syncValue);
    recommendation = {
      harvestLandIds: land.mature.map((item) => item.landId),
      emptyLandIds: land.empty,
      plantFlower: candidates[0] || null,
      candidateTop5: candidates.slice(0, 5),
    };
  }
  return { syncValue, land, recommendation };
}
