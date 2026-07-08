import assert from "node:assert/strict";
import test from "node:test";

import {
  CYCLIC_NOTE_IFACES,
  CYCLIC_NOTE_ACTIVITY_TYPE,
  CYCLIC_NOTE_SCORE_ITEM_ID,
  CYCLIC_NOTE_MAX_TASK_SLOTS,
  summarizeCyclicNoteStatus,
  getAutoReceiveCyclicNoteActions,
} from "./cyclic-note-state.mjs";

const DEFAULT_CYCLIC_NOTE_CONFIG = {
  actCyclicNote: {
    1001: { id: 1001, type: 1, group: 1, color: 1, value: 80, reward: [[1107, 1]] },
    1002: { id: 1002, type: 2, group: 2, color: 2, value: 40, reward: [[1107, 2]] },
    1003: { id: 1003, type: 3, group: 3, color: 3, value: 20, reward: [[1107, 3]] },
    1004: { id: 1004, type: 1, group: 4, color: 4, value: 60, reward: [[1107, 4]] },
  },
  taskType: {
    1: { desc: "去种植任意鲜花${value}次" },
    2: { desc: "去浇水${value}次" },
    3: { desc: "去收获${value}块土地" },
  },
};

test("CYCLIC_NOTE_IFACES exposes only supported enter and reward interfaces", () => {
  assert.equal(CYCLIC_NOTE_IFACES.enter, "gs.actCyclicNote.enter");
  assert.equal(CYCLIC_NOTE_IFACES.recvTaskRwd, "gs.actCyclicNote.recvTaskRwd");
});

const DEFAULT_ITEM_NAME_MAP = {
  1107: "集芳笺",
};

function makeSync({
  phase = 2,
  batchId = 80001,
  tmpType = CYCLIC_NOTE_ACTIVITY_TYPE,
  score = 7,
  taskList,
  progress,
  recvMap,
  includeProgress = true,
  includeTaskList = true,
} = {}) {
  const act = {
    batchId,
    tmpId: CYCLIC_NOTE_ACTIVITY_TYPE,
    tmpType,
    phase,
    score,
    ext: {},
  };
  const cyclicNote = {};
  if (includeTaskList && taskList !== undefined) {
    cyclicNote.taskList = taskList;
  }
  if (includeProgress) {
    if (progress !== undefined) {
      cyclicNote.progress = progress;
    }
  }
  if (recvMap !== undefined) {
    cyclicNote.recvMap = recvMap;
  }
  if (Object.keys(cyclicNote).length > 0) {
    act.ext = { cyclicNote };
  }
  return {
    actTot: {
      map: {
        [batchId]: act,
      },
    },
  };
}

test("summarizeCyclicNoteStatus marks phase 2 as active and exposes activity metadata", () => {
  const sync = makeSync({
    taskList: [1001],
    progress: { 1001: 80 },
  });

  const status = summarizeCyclicNoteStatus(sync, {
    cyclicNoteConfig: DEFAULT_CYCLIC_NOTE_CONFIG,
    itemNameMap: DEFAULT_ITEM_NAME_MAP,
  });

  assert.equal(status.exists, true);
  assert.equal(status.active, true);
  assert.equal(status.phase, 2);
  assert.equal(status.reason, "active");
  assert.equal(status.batchId, 80001);
  assert.equal(status.tmpId, CYCLIC_NOTE_ACTIVITY_TYPE);
  assert.equal(status.scoreItemId, CYCLIC_NOTE_SCORE_ITEM_ID);
  assert.equal(status.scoreItemName, "集芳笺");
  assert.equal(status.score, 7);
  assert.deepEqual(status.pendingReceiveActions.map((action) => action.taskId), [1001]);
});

test("summarizeCyclicNoteStatus supports nested d activity identity and batch fields", () => {
  const sync = {
    actTot: {
      map: {
        nested: {
          d: {
            batchId: 81002,
            tmpId: CYCLIC_NOTE_ACTIVITY_TYPE,
            tmpType: CYCLIC_NOTE_ACTIVITY_TYPE,
            phase: 2,
            score: 11,
            ext: {
              cyclicNote: {
                taskList: [1001],
                progress: { 1001: 80 },
              },
            },
          },
        },
      },
    },
  };

  const status = summarizeCyclicNoteStatus(sync, {
    cyclicNoteConfig: DEFAULT_CYCLIC_NOTE_CONFIG,
    itemNameMap: DEFAULT_ITEM_NAME_MAP,
  });

  assert.equal(status.exists, true);
  assert.equal(status.active, true);
  assert.equal(status.batchId, 81002);
  assert.equal(status.tmpId, CYCLIC_NOTE_ACTIVITY_TYPE);
  assert.equal(status.score, 11);
  assert.deepEqual(getAutoReceiveCyclicNoteActions(status).map((action) => action.taskId), [1001]);
});

for (const phase of [0, 1, 3, 4, "unknown"]) {
  test(`summarizeCyclicNoteStatus treats phase ${phase} as inactive`, () => {
    const sync = makeSync({
      phase,
      taskList: [1001],
      progress: { 1001: 80 },
    });

    const status = summarizeCyclicNoteStatus(sync, {
      cyclicNoteConfig: DEFAULT_CYCLIC_NOTE_CONFIG,
      itemNameMap: DEFAULT_ITEM_NAME_MAP,
    });

    assert.equal(status.active, false);
    assert.equal(getAutoReceiveCyclicNoteActions(status).length, 0);
  });
}

test("summarizeCyclicNoteStatus slices taskList to at most CYCLIC_NOTE_MAX_TASK_SLOTS", () => {
  const sync = makeSync({
    taskList: [1001, 1002, 1003, 1004, 1001],
    progress: {
      1001: 80,
      1002: 40,
      1003: 20,
      1004: 60,
    },
  });

  const status = summarizeCyclicNoteStatus(sync, {
    cyclicNoteConfig: DEFAULT_CYCLIC_NOTE_CONFIG,
    itemNameMap: DEFAULT_ITEM_NAME_MAP,
  });

  assert.equal(status.taskSlots.length, CYCLIC_NOTE_MAX_TASK_SLOTS);
  assert.deepEqual(status.taskSlots.map((slot) => slot.slotIndex), [1, 2, 3]);
});

test("summarizeCyclicNoteStatus marks task canReceive when progress reaches value", () => {
  const sync = makeSync({
    taskList: [1001, 1002],
    progress: { 1001: 80, 1002: 42 },
  });

  const status = summarizeCyclicNoteStatus(sync, {
    cyclicNoteConfig: DEFAULT_CYCLIC_NOTE_CONFIG,
    itemNameMap: DEFAULT_ITEM_NAME_MAP,
  });

  const slot = status.taskSlots[0];
  assert.equal(slot.status, "canReceive");
  assert.equal(slot.statusText, "可领取");
  assert.equal(slot.quality, 1);
  assert.equal(slot.qualityText, "1星");
  assert.equal(slot.current, 80);
  assert.equal(slot.target, 80);
  assert.equal(slot.progressText, "80/80");
});

test("summarizeCyclicNoteStatus marks task as received when recvMap has taskId", () => {
  const sync = makeSync({
    taskList: [1001],
    progress: { 1001: 80 },
    recvMap: { 1001: 1 },
  });

  const status = summarizeCyclicNoteStatus(sync, {
    cyclicNoteConfig: DEFAULT_CYCLIC_NOTE_CONFIG,
    itemNameMap: DEFAULT_ITEM_NAME_MAP,
  });

  assert.equal(status.taskSlots.length, 1);
  assert.equal(status.taskSlots[0].status, "received");
  assert.equal(status.taskSlots[0].statusText, "已领取");
  assert.equal(getAutoReceiveCyclicNoteActions(status).length, 0);
});

test("summarizeCyclicNoteStatus renders in-progress task status and quality text", () => {
  const sync = makeSync({
    taskList: [1002],
    progress: { 1002: 3 },
  });

  const status = summarizeCyclicNoteStatus(sync, {
    cyclicNoteConfig: DEFAULT_CYCLIC_NOTE_CONFIG,
    itemNameMap: DEFAULT_ITEM_NAME_MAP,
  });

  assert.equal(status.taskSlots[0].status, "inProgress");
  assert.equal(status.taskSlots[0].statusText, "进行中");
  assert.equal(status.taskSlots[0].quality, 2);
  assert.equal(status.taskSlots[0].qualityText, "2星");
});

test("summarizeCyclicNoteStatus renders template desc with task value", () => {
  const sync = makeSync({
    taskList: [1001],
    progress: { 1001: 4 },
  });

  const status = summarizeCyclicNoteStatus(sync, {
    cyclicNoteConfig: DEFAULT_CYCLIC_NOTE_CONFIG,
    itemNameMap: DEFAULT_ITEM_NAME_MAP,
  });

  assert.equal(status.taskSlots[0].desc, "去种植任意鲜花80次");
});

test("summarizeCyclicNoteStatus renders rewards from c_actCyclicNote and c_item names", () => {
  const sync = makeSync({
    taskList: [1002],
    progress: { 1002: 40 },
  });

  const status = summarizeCyclicNoteStatus(sync, {
    cyclicNoteConfig: DEFAULT_CYCLIC_NOTE_CONFIG,
    itemNameMap: DEFAULT_ITEM_NAME_MAP,
  });

  assert.deepEqual(status.taskSlots[0].rewards, [{ itemId: 1107, name: "集芳笺", count: 2 }]);
  assert.equal(status.taskSlots[0].rewardText, "集芳笺x2");
});

test("summarizeCyclicNoteStatus normalizes injected Map item names", () => {
  const sync = makeSync({
    taskList: [1002],
    progress: { 1002: 40 },
  });
  const configWithMapNames = {
    actCyclicNote: new Map(Object.entries(DEFAULT_CYCLIC_NOTE_CONFIG.actCyclicNote).map(([id, row]) => [Number(id), row])),
    taskType: new Map(Object.entries(DEFAULT_CYCLIC_NOTE_CONFIG.taskType).map(([id, row]) => [Number(id), row])),
    itemNames: new Map([[CYCLIC_NOTE_SCORE_ITEM_ID, "集芳笺"]]),
  };

  const status = summarizeCyclicNoteStatus(sync, {
    cyclicNoteConfig: configWithMapNames,
  });

  assert.deepEqual(status.taskSlots[0].rewards, [{ itemId: 1107, name: "集芳笺", count: 2 }]);
  assert.equal(status.taskSlots[0].rewardText, "集芳笺x2");
});

test("getAutoReceiveCyclicNoteActions returns only current 3 visible ready slots", () => {
  const sync = makeSync({
    taskList: [1001, 1002, 1003, 1004],
    progress: { 1001: 80, 1002: 40, 1003: 20, 1004: 60 },
  });

  const status = summarizeCyclicNoteStatus(sync, {
    cyclicNoteConfig: DEFAULT_CYCLIC_NOTE_CONFIG,
    itemNameMap: DEFAULT_ITEM_NAME_MAP,
  });
  const actions = getAutoReceiveCyclicNoteActions(status);

  assert.equal(actions.length, 3);
  assert.deepEqual(actions.map((action) => action.taskId), [1001, 1002, 1003]);
});

test("summarizeCyclicNoteStatus handles missing batchId as unknown/empty and blocks receive actions", () => {
  const sync = {
    actTot: {
      map: {},
    },
  };

  const status = summarizeCyclicNoteStatus(sync, {
    cyclicNoteConfig: DEFAULT_CYCLIC_NOTE_CONFIG,
    itemNameMap: DEFAULT_ITEM_NAME_MAP,
  });

  assert.equal(status.active, false);
  assert.equal(getAutoReceiveCyclicNoteActions(status).length, 0);
  assert.ok(status.reason === "unknown" || status.reasonText === "活动ID不可用");
});

test("summarizeCyclicNoteStatus handles missing task config / progress / taskList as no-receive", () => {
  const missingTaskConfigStatus = summarizeCyclicNoteStatus(
    makeSync({
      taskList: [10099],
      progress: { 10099: 80 },
    }),
    { cyclicNoteConfig: DEFAULT_CYCLIC_NOTE_CONFIG, itemNameMap: DEFAULT_ITEM_NAME_MAP },
  );
  assert.equal(missingTaskConfigStatus.taskSlots.length, 1);
  assert.equal(missingTaskConfigStatus.taskSlots[0].status, "unknown");
  assert.equal(missingTaskConfigStatus.taskSlots[0].statusText, "状态未知");
  assert.equal(getAutoReceiveCyclicNoteActions(missingTaskConfigStatus).length, 0);

  const missingProgressStatus = summarizeCyclicNoteStatus(
    makeSync({
      taskList: [1001],
      includeProgress: false,
    }),
    { cyclicNoteConfig: DEFAULT_CYCLIC_NOTE_CONFIG, itemNameMap: DEFAULT_ITEM_NAME_MAP },
  );
  assert.equal(missingProgressStatus.taskSlots.length, 1);
  assert.equal(missingProgressStatus.taskSlots[0].status, "inProgress");
  assert.equal(getAutoReceiveCyclicNoteActions(missingProgressStatus).length, 0);

  const missingTaskListStatus = summarizeCyclicNoteStatus(
    makeSync({
      includeTaskList: false,
      progress: { 1001: 80 },
    }),
    { cyclicNoteConfig: DEFAULT_CYCLIC_NOTE_CONFIG, itemNameMap: DEFAULT_ITEM_NAME_MAP },
  );
  assert.equal(missingTaskListStatus.taskSlots.length, 0);
  assert.equal(getAutoReceiveCyclicNoteActions(missingTaskListStatus).length, 0);
});
