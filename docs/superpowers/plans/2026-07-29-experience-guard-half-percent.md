# 0.5% Experience Guard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the fixed remaining-experience reference with an actual protection line equal to 0.5% of the current level requirement, and display that rule consistently in the control console.

**Architecture:** Export one pure threshold calculator from `experience-settlement.mjs`. Reuse it in direct-action decisions, status summaries, and historical team-order admission so all paths apply the same rounded integer reserve. Keep the existing action prediction formulas, cold-start bypass, historical maximum ×2 rule, and active-team atomic execution.

**Tech Stack:** Node.js ESM, `node:test`, static HTML/JavaScript control console.

## Global Constraints

- Modify only `xjskp-sync-multi-next` and the existing experience-guard documentation.
- Do not modify `xjskp-sync-multi`.
- Do not call real game interfaces.
- Do not upgrade dependencies.
- The threshold is fixed at 0.5%; do not add a user setting.
- No-history team cold start with 49/99 protection disabled still bypasses experience admission.
- An admitted or recovered active team order must never be interrupted by this threshold.

---

### Task 1: Pure 0.5% threshold and action boundary

**Files:**
- Modify: `xjskp-sync-multi-next/work/experience-settlement.mjs`
- Modify: `xjskp-sync-multi-next/work/experience-settlement.test.mjs`

**Interfaces:**
- Produces: `EXPERIENCE_GUARD_REMAINING_RATE = 0.005`
- Produces: `calculateExperienceGuardThreshold(requiredExp) -> { thresholdPercent, thresholdRemainingExp, protectionLimitExp }`
- Updates: `evaluateExperienceAction({ account, estimate })`

- [x] Add tests proving a 100,000 requirement reserves 500 experience, equality at 99.5% blocks, and one point below the line is allowed.
- [x] Run the focused tests and observe the old boundary failure.
- [x] Implement the shared calculator with `Math.ceil(requiredExp * 0.005)`.
- [x] Make action admission require `currentExp + maxExp < protectionLimitExp`.
- [x] Run the focused tests and confirm they pass.

### Task 2: Status, team admission, and console copy

**Files:**
- Modify: `xjskp-sync-multi-next/work/inspect-garden-dryrun.mjs`
- Modify: `xjskp-sync-multi-next/work/team-order-experience-history.mjs`
- Modify: `xjskp-sync-multi-next/work/team-order-experience-history.test.mjs`
- Modify: `xjskp-sync-multi-next/work/inspect-garden-cycle.test.mjs`
- Modify: `xjskp-sync-multi-next/work/system/public/app.js`

**Interfaces:**
- Status fields: `thresholdPercent`, `thresholdRemainingExp`, `protectionLimitExp`, `remainingToProtectionExp`, `thresholdReached`.
- Team admission input: `minimumRemainingExp`.

- [x] Add failing status and team-admission tests for the calculated 0.5% reserve.
- [x] Reuse the pure calculator in `summarizeExperienceGuard`.
- [x] Add the reserve to historical team-order `requiredExperienceSpace`.
- [x] Preserve cold-start bypass and active-team uninterrupted execution.
- [x] Replace console/status text mentioning fixed 2000 with “0.5%经验保护门槛”.
- [x] Run focused integration tests and confirm they pass.

### Task 3: Documentation and verification

**Files:**
- Modify: `docs/specs/2026-07-28-experience-settlement-guard/spec.md`
- Modify: `docs/specs/2026-07-28-experience-settlement-guard/acceptance.md`
- Modify: `docs/specs/2026-07-28-experience-settlement-guard/progress.md`
- Modify: `docs/specs/2026-07-28-experience-settlement-guard/notes.md`
- Modify: `docs/specs/2026-07-28-experience-settlement-guard/experience-matrix.md`

**Interfaces:**
- Documents the same fixed 0.5% rule used by runtime code.

- [x] Replace fixed-2000 compatibility wording with the actual 0.5% protection rule.
- [x] Run focused experience, history, cycle, and console tests.
- [x] Run `npm run check`.
- [x] Run `npm test`.
- [x] Record exact results and retain real-account validation as not performed.

**Verification (2026-07-29):**
- Focused experience/history/cycle/order-state/console tests: 225/225 passed.
- `npm run check`: passed.
- `npm test`: 667/667 passed.
- Real-account and real-game-interface validation: not performed.

### Task 4: Re-review remediation

**Files:**
- Modify: `xjskp-sync-multi-next/work/experience-settlement.mjs`
- Modify: `xjskp-sync-multi-next/work/experience-settlement.test.mjs`
- Modify: `xjskp-sync-multi-next/work/inspect-garden-dryrun.mjs`
- Modify: `xjskp-sync-multi-next/work/inspect-garden-cycle.test.mjs`
- Modify: `xjskp-sync-multi-next/work/system/public/app.js`
- Modify: `xjskp-sync-multi-next/work/system-public-app.test.mjs`
- Modify: existing experience-settlement documentation

**Constraints:**
- A known zero-experience action cannot be blocked by the 99.5% line.
- The no-history/user-authorized team-order cold start must bypass the generic
  request guard for the exact 49/99 crossing resident-order request only.
- A predicted experience-boundary rejection skips that experience action and
  keeps non-experience modules running.
- An unexpected actual experience settlement remains fatal and fail-closed.

- [x] Add failing tests for zero-experience admission and cold-start request propagation.
- [x] Add failing tests proving a blocked experience action does not terminate the cycle or disable console start controls.
- [x] Implement the narrow request-context bypass and non-fatal experience-action skip.
- [x] Update console wording and the current-client evidence baseline to 390.0.28.
- [x] Run focused tests, `npm run check`, and the full `npm test`.

**Re-review verification (2026-07-29):**
- Focused experience/cycle/console tests: 178/178 passed.
- `npm run check`: passed.
- `npm test`: 669/669 passed.
- Real-account and real-game-interface validation: not performed.
