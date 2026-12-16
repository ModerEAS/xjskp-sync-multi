import {
  setAttributeIfChanged,
  setBooleanPropertyIfChanged,
  setTextIfChanged,
  setValueIfChanged,
  toggleClassIfChanged,
} from "./dom-patch.js";
import { createCyclicStoryRenderer } from "./cyclic-story-view.js";
import { createElement, createTextLeaf } from "./queue-dashboard-dom.js";
import {
  createTeamOrderSettings,
  patchTeamOrderSettings,
} from "./queue-dashboard-cards-secondary.js";
import {
  patchStopBanner,
  patchTabs,
  patchVisibility,
} from "./queue-dashboard-card-base.js";
import {
  COMMON_CARDS,
  SECONDARY_CARDS,
  createQueueCards,
  patchQueueCards,
} from "./queue-card-registry.js";

const TAB_KEYS = ["common", "secondary", "activities", "cyclic-note", "team-orders"];

export function createQueueDashboardRenderer(getNode, options = {}) {
  const document = getNode("queueMatrix").ownerDocument;
  const tabs = new Map([
    ["common", getNode("queueTabCommon")],
    ["secondary", getNode("queueTabSecondary")],
    ["activities", getNode("queueTabActivities")],
    ["cyclic-note", getNode("queueTabCyclicNote")],
    ["team-orders", getNode("queueTabTeamOrders")],
  ]);
  const shell = {
    queueMatrix: getNode("queueMatrix"),
    teamOrderPanel: getNode("teamOrderPanel"),
    cycle: getNode("queueCycleValue"),
    step: getNode("queueStepValue"),
    stopBanner: getNode("automationStopBanner"),
    stopTitle: getNode("automationStopTitle"),
    stopMessage: getNode("automationStopMessage"),
  };
  setAttributeIfChanged(shell.cycle, "data-queue-field", "cycle");
  setAttributeIfChanged(shell.step, "data-queue-field", "step");

  const common = createQueueCards(COMMON_CARDS, document, options);
  const secondary = createQueueCards(SECONDARY_CARDS, document, options);
  const cyclicStory = createCyclicStoryRenderer(document, "queue-layout-activities-1");
  setAttributeIfChanged(cyclicStory.root, "data-queue-card", "cyclic-story");
  const cyclicNoteHost = createElement(document, "div", ["queue-dynamic-items"]);
  cyclicNoteHost.id = "cyclicNoteHost";
  const empty = createTextLeaf(
    document,
    "div",
    "暂无自动化监控数据。可先执行“只查订单”或等待当前循环写入状态。",
    "queue-empty",
    ["queue-empty"],
  );
  shell.queueMatrix.append(
    ...Object.values(common).map((record) => record.root),
    ...Object.values(secondary).map((record) => record.root),
    cyclicStory.root,
    cyclicNoteHost,
    empty,
  );
  const teamOrderSettings = createTeamOrderSettings(document, getNode("teamOrderProtectionControl"));

  return {
    render(view, renderOptions = {}) {
      const activeTab = TAB_KEYS.includes(view.activeTab) ? view.activeTab : "common";
      patchTabs(tabs, activeTab);
      setTextIfChanged(shell.cycle, view.cycle);
      setTextIfChanged(shell.step, view.step);
      patchStopBanner(shell, view.stopInfo);
      setBooleanPropertyIfChanged(shell.queueMatrix, "hidden", activeTab === "team-orders");
      setBooleanPropertyIfChanged(shell.teamOrderPanel, "hidden", activeTab !== "team-orders");
      setAttributeIfChanged(shell.queueMatrix, "class", `queue-matrix queue-matrix-${activeTab}`);
      patchVisibility(common, activeTab === "common");
      patchVisibility(secondary, activeTab === "secondary");
      setBooleanPropertyIfChanged(
        cyclicStory.root,
        "hidden",
        activeTab !== "activities",
      );
      setBooleanPropertyIfChanged(
        cyclicNoteHost,
        "hidden",
        activeTab !== "cyclic-note" || !view.statusOk || !view.secondary.cyclicNoteVisible,
      );
      setBooleanPropertyIfChanged(empty, "hidden", activeTab === "team-orders" || view.statusOk);

      patchQueueCards(COMMON_CARDS, common, view.common, document, renderOptions);
      patchQueueCards(SECONDARY_CARDS, secondary, view.secondary, document, renderOptions);
      cyclicStory.render(view.cyclicStory);
      patchTeamOrderSettings(teamOrderSettings, view.teamOrderSettings, document, renderOptions);
    },
  };
}
