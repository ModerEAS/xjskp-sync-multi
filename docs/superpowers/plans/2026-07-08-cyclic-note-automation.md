# Cyclic Note Automation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add "花笺集芳" current-task display and automatic reward receiving to `xjskp-sync-multi`, using only the current game client and static config behavior: active phase only, current 3 task slots only, no star refresh, no slot unlock, no direct finish, no gift, no activity box, no shop exchange.

**Architecture:** Add one pure state decoder for `actCyclicNote`, extend activity-state merging so a refreshed task list replaces stale data, call a guarded cycle handler near the end of `runGardenCycle`, and render the status through the existing automation queue card system. Backend produces the full `garden-status.json.cyclicNote` contract; the frontend only renders that contract.

**Tech Stack:** Node.js ESM, `node:test`, existing static config helpers (`flower-level-config.mjs`, `static-config-path.mjs`), existing sync merge helpers (`garden-state.mjs`), existing WebSocket request path in `inspect-garden-dryrun.mjs`, existing browser-free frontend tests in `system-public-app.test.mjs`.

## Global Constraints

- Work only under `xjskp-sync-multi`; do not copy or sync any change into `xjskp-auto-system` or `xjskp-auto-system-win10`.
- Treat `work/game-pkg-latest/tar/game.js` and current `work/g-data.*.text` as source truth for activity rules and static task config.
- The current static config evidence is: `c_act[4002].name === "花笺集芳"`, `c_act[4002].scoreId === [1107]`, `c_mainIcon[6007].menuId === "actCyclicNote"`, `c_open.act_cyclicNote.actionId === 4002`, `c_item[1107].name === "集芳笺"`, and current `c_actCyclicNote` contains 36 possible task rows but only current `ext.cyclicNote.taskList.slice(0, 3)` may be shown or received.
- Use the current task description template from `c_task_type.desc`; current data uses `${value}`, for example `去种植任意鲜花${value}次`.
- Do not call these interfaces anywhere in this feature: `gs.actCyclicNote.reRandomTask`, `gs.actCyclicNote.unlockTaskSlot`, `gs.actCyclicNote.directRecvTaskRwd`, `gs.actCyclicNote.giftBuy`, `gs.actCyclicNote.recv`, `gs.actCyclicNote.resetGiftCd`.
- `gs.actCyclicNote.recvTaskRwd` is a reward action and must go through the existing experience guard.
- No independent timer is added. Refresh frequency remains the existing automation cadence: every `runGardenCycle` after prior progress-producing actions, plus the existing control console 5 second status polling.
- If phase cannot be confirmed as `2`, the module must produce diagnostic status and no receive actions.
- Before each implementation task, run `git diff -- <target files>` and preserve unrelated dirty changes already present in the workspace.
- Follow TDD for each task: add or update failing tests first, run the targeted command and confirm the failure is for the intended missing behavior, implement the smallest change, then rerun the targeted command.
- Do not start the local console service during plan execution. If later verification requires starting it, its black console window must remain visible per `AGENTS.md`.

---

## File Structure

```text
xjskp-sync-multi/
  package.json
  work/
    cyclic-note-state.mjs                  # new pure decoder and action planner
    cyclic-note-state.test.mjs             # new focused tests for decoder/action planner
    garden-state.mjs                       # extend mergeActInfo for ext.cyclicNote.taskList
    garden-state.test.mjs                  # add taskList merge tests
    inspect-garden-dryrun.mjs              # add guarded cycle handler and status JSON wiring
    inspect-garden-cycle.test.mjs          # add cycle-level receive/guard/forbidden-interface tests
    system-public-app.test.mjs             # add frontend static-render tests
    system/public/app.js                   # render dynamic cyclic-note queue card
    system/public/styles.css               # add cyclic-note task-line styles used by app.js
```

## Data Contract

`work/cyclic-note-state.mjs` exports:

```js
export const CYCLIC_NOTE_ACTIVITY_TYPE = 4002;
export const CYCLIC_NOTE_SCORE_ITEM_ID = 1107;
export const CYCLIC_NOTE_MAX_TASK_SLOTS = 3;
export const CYCLIC_NOTE_IFACES = {
  enter: "gs.actCyclicNote.enter",
  recvTaskRwd: "gs.actCyclicNote.recvTaskRwd",
  reRandomTask: "gs.actCyclicNote.reRandomTask",
  unlockTaskSlot: "gs.actCyclicNote.unlockTaskSlot",
  directRecvTaskRwd: "gs.actCyclicNote.directRecvTaskRwd",
  giftBuy: "gs.actCyclicNote.giftBuy",
  recv: "gs.actCyclicNote.recv",
  resetGiftCd: "gs.actCyclicNote.resetGiftCd",
};
export function summarizeCyclicNoteStatus(syncValue, options = {});
export function getAutoReceiveCyclicNoteActions(status);
```

`summarizeCyclicNoteStatus` returns this stable shape:

```js
{
  exists: true,
  active: true,
  phase: 2,
  phaseText: "活动进行中",
  batchId: 123,
  tmpId: 4002,
  scoreItemId: 1107,
  scoreItemName: "集芳笺",
  score: 0,
  taskSlots: [
    {
      slotIndex: 1,
      taskId: 1003,
      quality: 1,
      desc: "去种植任意鲜花80次",
      current: 80,
      target: 80,
      progressText: "80/80",
      rewards: [{ itemId: 1107, name: "集芳笺", count: 1 }],
      rewardText: "集芳笺x1",
      status: "canReceive",
      statusText: "可领取"
    }
  ],
  pendingReceiveActions: [
    { batchId: 123, taskId: 1003, slotIndex: 1, rewardText: "集芳笺x1" }
  ],
  reason: "active",
  reasonText: "活动进行中"
}
```

Required status values are `inProgress`, `canReceive`, `received`, `empty`, and `unknown`. `taskSlots.length` and `pendingReceiveActions.length` must never exceed `3`.

## Task 1: Add Failing State-Module Tests

**Files:**

- `xjskp-sync-multi/work/cyclic-note-state.test.mjs`

**Steps:**

- [ ] Create `cyclic-note-state.test.mjs` with local fixtures for `actTot.map`, `c_actCyclicNote`, `c_task_type`, and `c_item` data injected through `options.cyclicNoteConfig` and `options.itemNameMap`.
- [ ] Test that phase `2` marks the activity active and exposes `batchId`, `tmpId`, `scoreItemId: 1107`, `scoreItemName: "集芳笺"`, `score`, and `reason: "active"`.
- [ ] Test that phases `0`, `1`, `3`, `4`, and `"unknown"` set `active: false` and produce no receive actions.
- [ ] Test that a `taskList` longer than 3 produces only 3 `taskSlots`.
- [ ] Test that progress equal to or greater than `value` sets `status: "canReceive"` when `recvMap[taskId]` is absent.
- [ ] Test that `recvMap[taskId]` present sets `status: "received"` and removes the receive action.
- [ ] Test that current config template `${value}` is rendered in `desc`.
- [ ] Test that rewards come from `c_actCyclicNote[taskId].reward` and render `集芳笺xN` for item `1107`.
- [ ] Test that `getAutoReceiveCyclicNoteActions` returns only current 3 visible ready slots.
- [ ] Test that missing `batchId`, missing task config, missing progress map, or missing `taskList` produces `unknown` or `empty` slots and no receive action.
- [ ] Run:

```powershell
cd xjskp-sync-multi
node --test work/cyclic-note-state.test.mjs
```

**Expected initial failure:** The import of `./cyclic-note-state.mjs` fails because the module does not exist, or the first asserted export is missing after the file is introduced.

## Task 2: Implement `cyclic-note-state.mjs`

**Files:**

- `xjskp-sync-multi/work/cyclic-note-state.mjs`
- `xjskp-sync-multi/package.json`

**Steps:**

- [ ] Add `cyclic-note-state.mjs` and export the constants and functions listed in the Data Contract.
- [ ] Add config loading using `findConfigTable`, `decodeConfigRows`, and `getDefaultStaticConfigPath`; load `c_actCyclicNote`, `c_task_type`, and `c_item`.
- [ ] Keep a module-level cache keyed by config path, matching the style in `material-shop-state.mjs` and `main-task-state.mjs`.
- [ ] Normalize injected config for tests from either arrays, plain objects, or `Map` instances.
- [ ] Locate the current activity from `syncValue.actTot.map` by `tmpType === 4002` or `tmpId === 4002`. If more than one exists, use the one whose normalized phase is `2`; otherwise use the first `4002` activity for diagnostic output.
- [ ] Normalize phase from explicit server activity fields only. Accept numeric phase from `act.phase`, `act.d?.phase`, `act.status`, or `act.d?.status`; if no numeric phase is present, return `"unknown"` and no receive action.
- [ ] Read current task ids only from `act.ext?.cyclicNote?.taskList` or `act.d?.ext?.cyclicNote?.taskList`, then slice to the first 3 ids.
- [ ] Read progress from these explicit paths, in order: `act.ext?.cyclicNote?.progress`, `act.d?.ext?.cyclicNote?.progress`, `act.taskRcd?.progress`, `act.d?.taskRcd?.progress`.
- [ ] Read receive maps from these explicit paths, in order: `act.ext?.cyclicNote?.recvMap`, `act.d?.ext?.cyclicNote?.recvMap`, `act.taskRcd?.recvMap`, `act.d?.taskRcd?.recvMap`.
- [ ] Do not add additional progress or receive-map paths unless the decoded `gs.actCyclicNote.enter` response or current client code proves that path.
- [ ] Use `displayProgress = Math.min(current, target)` when both values are known.
- [ ] Render `${value}` in task descriptions using the task row `value`.
- [ ] Render rewards as an array of `{ itemId, name, count }` and `rewardText`, using `c_item` names or injected item names.
- [ ] Set `score` from `act.score`, `act.d?.score`, or `0`; do not use `act.bag[1107]` as task progress.
- [ ] Ensure missing config or progress never creates receive actions.
- [ ] Add `node --check work/cyclic-note-state.mjs` to the `check` script in `package.json`.
- [ ] Run:

```powershell
cd xjskp-sync-multi
node --test work/cyclic-note-state.test.mjs
npm run check
```

**Expected final result:** `cyclic-note-state.test.mjs` passes. `npm run check` includes and passes the new state module.

## Task 3: Add Failing Activity Merge Tests

**Files:**

- `xjskp-sync-multi/work/garden-state.test.mjs`

**Steps:**

- [ ] Add a test where `base.actTot.map[batch].ext.cyclicNote.taskList` is `[1001, 1002, 1003]` and update sends `[2001, 2002, 2003]`; assert the merged task list is exactly `[2001, 2002, 2003]`.
- [ ] Add a test where update sends `taskList: []`; assert the merged task list is exactly `[]`.
- [ ] Add a test where update has `ext.cyclicNote` without `taskList`; assert the old list is preserved and other cyclic-note fields are merged.
- [ ] Run:

```powershell
cd xjskp-sync-multi
node --test work/garden-state.test.mjs
```

**Expected initial failure:** At least the replace or clear assertion fails because the current `mergePlainObject` path preserves stale nested values.

## Task 4: Implement Cyclic-Note Task-List Merge Semantics

**Files:**

- `xjskp-sync-multi/work/garden-state.mjs`

**Steps:**

- [ ] Update only `mergeActInfo` so `out.ext.cyclicNote` follows the same narrow pattern as the existing `cyclicStory.orderInfo` handling.
- [ ] Merge `baseAct.ext?.cyclicNote` and `updateAct.ext?.cyclicNote` into `out.ext.cyclicNote`.
- [ ] If `updateAct.ext.cyclicNote` has its own `taskList` property, set `out.ext.cyclicNote.taskList` to `updateAct.ext.cyclicNote.taskList || []`.
- [ ] If update does not have its own `taskList` and base has one, preserve the base list.
- [ ] Do not change merge behavior for other `ext` fields.
- [ ] Run:

```powershell
cd xjskp-sync-multi
node --test work/garden-state.test.mjs
```

**Expected final result:** The new merge tests pass together with existing garden-state tests.

## Task 5: Add Failing Cycle Handler Tests

**Files:**

- `xjskp-sync-multi/work/inspect-garden-cycle.test.mjs`

**Steps:**

- [ ] Add a local `makeCyclicNoteSync` fixture with `actTot.map[batchId]` for `tmpType: 4002`, phase `2`, `ext.cyclicNote.taskList`, progress, and `recvMap`.
- [ ] Add a request-log fixture that returns decoded raw payloads through the existing `raw(value)` helper for `gs.usrLand.refresh`, `gs.usr.heartTick`, `gs.actCyclicNote.enter`, `gs.actCyclicNote.recvTaskRwd`, and `gs.usr.lazySync`.
- [ ] Test the receive order for one ready task: `gs.actCyclicNote.enter` before `gs.actCyclicNote.recvTaskRwd`, and another `gs.actCyclicNote.enter` after a successful receive.
- [ ] Test that when the post-receive `enter` response contains a new ready task, the same cycle does not call a second `recvTaskRwd` for that new task.
- [ ] Test that a `recvTaskRwd` error records one failed action, stops the cyclic-note handler for the cycle, and does not call further `recvTaskRwd`.
- [ ] Test that inactive phase, missing `batchId`, or missing task config does not call `gs.actCyclicNote.recvTaskRwd`.
- [ ] Test that an experience guard stop before `gs.actCyclicNote.recvTaskRwd` prevents the receive request and rejects the cycle with the existing `experience-guard` classification.
- [ ] Add a forbidden-interface trap in the request fixture. The test must fail immediately if any of these interface names are requested: `reRandomTask`, `unlockTaskSlot`, `directRecvTaskRwd`, `giftBuy`, `recv`, `resetGiftCd`.
- [ ] Run:

```powershell
cd xjskp-sync-multi
node --test work/inspect-garden-cycle.test.mjs
```

**Expected initial failure:** The request log does not contain `gs.actCyclicNote.enter` or `gs.actCyclicNote.recvTaskRwd`, and status summary fields for cyclic note are absent.

## Task 6: Implement Guarded Cycle Handler and Summary Wiring

**Files:**

- `xjskp-sync-multi/work/inspect-garden-dryrun.mjs`

**Steps:**

- [ ] Import `CYCLIC_NOTE_IFACES`, `summarizeCyclicNoteStatus`, and `getAutoReceiveCyclicNoteActions` from `./cyclic-note-state.mjs`.
- [ ] Add `CYCLIC_NOTE_IFACES.recvTaskRwd` to `EXPERIENCE_REWARD_IFACES`.
- [ ] Add `async function refreshCyclicNoteStatus(ws, gsToken, syncValue, batchId, cycle, step)` that calls `requestSync(ws, gsToken, CYCLIC_NOTE_IFACES.enter, { batchId }, "Cyclic note enter failed")`, merges `enter.value` through `mergeGameSync`, logs `cyclicNoteStatusRefresh` or `cyclicNoteEnterAfterRecv`, and returns the merged sync.
- [ ] Add `async function autoHandleCyclicNote(ws, gsToken, syncValue, cycle)` inside `inspect-garden-dryrun.mjs`.
- [ ] In `autoHandleCyclicNote`, call `summarizeCyclicNoteStatus(syncValue)` first. If inactive, missing, missing batch, or unknown, log `cyclicNoteSkip` and return zero counts.
- [ ] For active status, call `refreshCyclicNoteStatus` once, summarize again, and freeze `const actions = getAutoReceiveCyclicNoteActions(status).slice(0, 3)`.
- [ ] Log `cyclicNoteActionPlan` with `batchId`, `actionCount`, and action task ids.
- [ ] For each frozen action, call `requestSync(ws, gsToken, CYCLIC_NOTE_IFACES.recvTaskRwd, { batchId, taskId }, "Cyclic note task reward failed")`.
- [ ] After each successful receive, merge the receive response with `mergeGameSync`, log `cyclicNoteRecvTaskRwdDone`, call `refreshCyclicNoteStatus` again with `step: "cyclicNoteEnterAfterRecv"`, and continue only through the originally frozen actions.
- [ ] On receive failure, log `cyclicNoteRecvTaskRwdFailed` with `batchId`, `taskId`, `slotIndex`, `iface`, `reason`, and `message`; return with `failedCount: 1` and no more cyclic-note receives in that cycle.
- [ ] Insert the handler in `runGardenCycle` after `autoSubmitMainTasks` and before `if (syncRef.current) syncValue = mergeExperienceSync(syncValue, syncRef.current)`.
- [ ] Add `cyclicNoteActionCount`, `cyclicNoteReceivedCount`, `cyclicNoteFailedCount`, `cyclicNoteActions`, and `cyclicNoteFailedActions` into the extra object passed to `printSummary("cycleSummary", cycle, syncValue, summaryExtra)`.
- [ ] Keep thrown `ExperienceGuardStopError` behavior unchanged so the existing top-level stop path writes the protected status.
- [ ] Run:

```powershell
cd xjskp-sync-multi
node --test work/inspect-garden-cycle.test.mjs
```

**Expected final result:** The new cycle tests pass without forbidden interface calls.

## Task 7: Add Failing Status JSON and Queue Tests

**Files:**

- `xjskp-sync-multi/work/inspect-garden-cycle.test.mjs`

**Steps:**

- [ ] Add a test that intercepts status JSON writes by setting `STATUS_DOC_DIR` to a temporary directory, runs one cycle with active cyclic-note state, reads `garden-status.json`, and asserts `cyclicNote.active === true`.
- [ ] Assert `garden-status.json.cyclicNote.autoReceiveRule` states active phase only and forbids refresh, unlock, direct finish, gift, box, and shop actions.
- [ ] Assert `garden-status.json.cyclicNote.pendingReceiveActions` contains only current ready slots and never more than 3 actions.
- [ ] Assert `garden-status.json.automationQueue.rows` contains one row with `area: "花笺集芳"` only when active.
- [ ] Assert the summary contains `cyclicNoteActionCount`, `cyclicNoteReceivedCount`, and `cyclicNoteFailedCount`.
- [ ] Add a non-active status-write test and assert `automationQueue.rows` does not contain `花笺集芳`.
- [ ] Run:

```powershell
cd xjskp-sync-multi
node --test work/inspect-garden-cycle.test.mjs
```

**Expected initial failure:** `garden-status.json.cyclicNote` is missing and no automation queue row exists.

## Task 8: Implement Status JSON and Queue Row

**Files:**

- `xjskp-sync-multi/work/inspect-garden-dryrun.mjs`

**Steps:**

- [ ] In `writeStatusDocuments`, compute `const cyclicNoteStatus = summarizeCyclicNoteStatus(syncValue)` alongside the existing status modules.
- [ ] Compute `const cyclicNoteActions = getAutoReceiveCyclicNoteActions(cyclicNoteStatus)` for status display.
- [ ] Build a `cyclicNoteAutomationRow` only when `cyclicNoteStatus.active === true`.
- [ ] Append the row to `automationRows` only in the active case. The row must use:

```js
{
  area: "花笺集芳",
  pending: cyclicNoteActions.length,
  status: cyclicNoteStatus.active
    ? `可领取 ${cyclicNoteActions.length} / 当前任务 ${cyclicNoteStatus.taskSlots.length}`
    : cyclicNoteStatus.reasonText,
  rule: "活动进行期仅领取当前3个槽位中已完成未领取任务；不刷新星级、不解锁、不立即完成",
  state: cyclicNoteActions.length ? "pending" : "idle",
  cyclicNote: cyclicNoteStatus
}
```

- [ ] Add `statusJson.cyclicNote` with `autoReceiveRule`, `pendingReceiveActions`, and the full status fields.
- [ ] Add the three cyclic-note summary counters from `context.summary` into `statusJson.summary`.
- [ ] Run:

```powershell
cd xjskp-sync-multi
node --test work/inspect-garden-cycle.test.mjs
```

**Expected final result:** Active status JSON contains `cyclicNote` and one queue row. Non-active status JSON contains diagnostic `cyclicNote` but no queue row.

## Task 9: Add Failing Frontend Tests

**Files:**

- `xjskp-sync-multi/work/system-public-app.test.mjs`

**Steps:**

- [ ] Add a static test that `QUEUE_MODULE_GROUPS` does not contain a fixed `"花笺集芳"` entry in the `common` or `secondary` arrays.
- [ ] Add a static test requiring `renderQueue` to call a helper named `getQueueModulesForTab`.
- [ ] Add a static test requiring a renderer named `renderCyclicNoteQueueCard`.
- [ ] Add a static test requiring active gating based on `state.gardenData?.cyclicNote?.active === true` or a queue row whose area is `"花笺集芳"`.
- [ ] Add a static test requiring task rendering to slice `taskSlots` to 3.
- [ ] Add a static test requiring no forbidden cyclic-note action names appear in frontend controls or API calls.
- [ ] Run:

```powershell
cd xjskp-sync-multi
node --test work/system-public-app.test.mjs
```

**Expected initial failure:** The dynamic module builder and cyclic-note renderer are absent.

## Task 10: Implement Frontend Dynamic Card

**Files:**

- `xjskp-sync-multi/work/system/public/app.js`
- `xjskp-sync-multi/work/system/public/styles.css`

**Steps:**

- [ ] Leave `QUEUE_MODULE_GROUPS` without a static `"花笺集芳"` entry.
- [ ] Add `function getQueueModulesForTab(activeTab, byArea)` that starts from the existing group and dynamically inserts a cyclic-note module into the `secondary` tab when `shouldShowCyclicNoteQueueCard(byArea)` is true.
- [ ] Implement `shouldShowCyclicNoteQueueCard(byArea)` so it returns true only when `state.gardenData?.cyclicNote?.active === true` or `byArea.has("花笺集芳")`.
- [ ] Update `renderQueue` to call the dynamic module builder instead of reading `QUEUE_MODULE_GROUPS[activeTab]` directly.
- [ ] Add `renderCyclicNoteQueueCard(row, layoutClass)` that reads `row.cyclicNote` first, then falls back to `state.gardenData?.cyclicNote`.
- [ ] In the card, show the title, pending count, phase/status text, and up to 3 task lines with quality, desc, progressText, rewardText, and statusText.
- [ ] Use existing `escapeHtml`, `valueOrDash`, and queue-card patterns; do not add buttons, links, or controls for cyclic-note actions.
- [ ] Add `.cyclic-note-task-list` and `.cyclic-note-task-line` styles to keep three dense task lines readable; keep card dimensions stable and avoid nested cards.
- [ ] Run:

```powershell
cd xjskp-sync-multi
node --test work/system-public-app.test.mjs
```

**Expected final result:** The frontend tests pass and no fixed inactive cyclic-note card exists.

## Task 11: Run Focused and Full Verification

**Files:**

- Verification only, unless failures identify required corrections in previously edited files.

**Steps:**

- [ ] Run the required focused tests:

```powershell
cd xjskp-sync-multi
node --test work/cyclic-note-state.test.mjs work/garden-state.test.mjs work/inspect-garden-cycle.test.mjs work/system-public-app.test.mjs
```

- [ ] Run syntax checks:

```powershell
cd xjskp-sync-multi
npm run check
```

- [ ] Run the full package test suite:

```powershell
cd xjskp-sync-multi
npm test
```

- [ ] If all verification passes, report changed files and test results.
- [ ] If a test fails, keep the failure output, identify whether it is from cyclic-note changes or pre-existing unrelated dirt, and fix only cyclic-note-owned failures.

**Expected final result:** All required focused tests, `npm run check`, and `npm test` pass from `xjskp-sync-multi`.

## Acceptance Checklist

- [ ] Active phase `2` shows "花笺集芳" in the automation monitor.
- [ ] Inactive phases do not show a persistent "花笺集芳" card in the automation monitor.
- [ ] The task list shows no more than 3 current slots.
- [ ] Each task line shows quality, concise description, progress, reward, and status.
- [ ] Completed unreceived tasks call only `gs.actCyclicNote.recvTaskRwd`.
- [ ] Each successful receive is followed by `gs.actCyclicNote.enter`.
- [ ] The same cycle does not recursively receive newly refreshed ready tasks.
- [ ] Experience guard blocks `recvTaskRwd`.
- [ ] Missing activity, missing batch, missing config, missing progress, or unknown phase never calls reward interfaces.
- [ ] Forbidden cyclic-note interfaces are not called.
- [ ] `ext.cyclicNote.taskList` replacement, clearing, and sparse preservation semantics are tested.
- [ ] No changes are made outside `xjskp-sync-multi` for this feature.
