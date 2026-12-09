// 账号命令网关测试共用的构造辅助。
import { createAccountCommandGateway } from "./account-command-gateway.mjs";

export function createGateway(transport, options = {}) {
  const syncRef = options.syncRef || { current: { marker: options.marker || "initial" } };
  const contextRef = options.contextRef || { cycle: 1 };
  return createAccountCommandGateway({
    transport,
    token: options.token || "test-token",
    syncRef,
    contextRef,
    runAtRequestBoundary: options.runAtRequestBoundary
      || (async (_context, operation) => operation()),
    createExperienceClient: options.createExperienceClient
      || ((safeTransport) => safeTransport),
    ...options,
  });
}

export function createHarvestExperienceConfig() {
  return {
    compatible: true,
    reasons: [],
    monthCardExpAdd: 0,
    flowers: new Map(),
    flowerLevelExact: new Map([
      ["2300101", { id: "2300101", harvestExp: 10 }],
      ["2310801", { id: "2310801", harvestExp: 10 }],
    ]),
    flowerLevelCfg: new Map(),
    flowerArts: new Map(),
    mainTasks: new Map(),
    cyclicNotes: new Map(),
    flowerAdvanceSkillById: new Map(),
    teamOrder: { rewardBaseExperience: 8_000, orders: new Map() },
  };
}
