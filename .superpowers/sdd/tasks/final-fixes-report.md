# Final review fix report

Date: 2026-07-26
Review base: `ba342ff`
Branch: `codex/team-order-automation`
Conclusion: `DONE`

## 2026-07-27 final re-review correction

The first final re-review did not approve the 2026-07-26 fix wave. It found
two remaining load-bearing gaps:

1. `same-state-limit` did not stop later `handle()` calls, and challenges
   without confirmed server times did not retain their provisional safety
   record.
2. A successful `result-in-doubt` truth refresh could still execute the
   `storedOrder` selected from the stale pre-refresh input.

Both gaps were reproduced before production changes. Five focused tests
failed with the expected evidence:

```text
same-state request count after the limit: 9, expected 8
no-time pending request count: 9, expected 8
no-time stored request count after hard deadline: 2, expected 1
truth refresh count after hard deadline: 2, expected 1
recovery action: takeStoredOrder, expected submitOrder from refreshed truth
```

The correction now:

- retains one bounded provisional challenge safety record until a stable
  identity is known, a different stable identity is proven, or a genuine
  terminal state without a stored order is observed;
- checks hard timeout and same-state limits before every team mutation and
  before a `result-in-doubt` recovery refresh;
- recalculates the stored-order choice after refreshed truth is installed;
- keeps the 400-request test independent from the stricter eight-same-state
  limit by advancing state on every simulated mutation.

Focused correction tests are `5/5`; the complete runner file is `61/61`.

## 2026-07-27 independent correction review

The independent review of `4976625..1ad4ff2` found two additional
cross-lifecycle gaps and did not approve that range:

1. An exhausted `result-in-doubt` replaced every later handle input with the
   old pending sync before comparing identities. A proven new stable challenge
   or a genuine terminal input could therefore never clear the old run.
2. Confirmed-but-unchanged restore, store and settlement responses did not
   contribute to `sameStateCount`; `storeOrder` could also be attempted again
   on later handles despite the frozen once-per-challenge rule.

Five new tests reproduced these failures before implementation:

```text
new stable identity after exhausted pending: hard-timeout, expected server-ended
terminal input after exhausted pending: handled true, expected false
unchanged stored restore requests: 9, expected 8
unchanged settlement requests: 9, expected 8
storeOrder calls for one protected challenge: 2, expected 1
```

The runner now inspects the incoming stable identity or terminal truth before
restoring old pending state, centralizes confirmed-state accounting across all
mutation types, and stores the once-per-challenge `storeAttempted` flag in the
bounded safety record. The five new tests are `5/5`; the complete runner file
is `66/66`.

## Scope and safety boundary

- Fixed all 3 Critical and 3 Important findings in
  `final-review-findings.md`.
- Used only local fixtures, simulated request functions and temporary files.
- Did not start an account or Worker, access the network, or call a real
  `gs.orderTeam.*` endpoint.
- Added no paid renewal, `isCost:true`, `takeOrder(true,true)` or team-order
  flower-purchase path.
- Kept the 49/99 real-validation gate and all real/service acceptance items
  unchecked.
- Did not stage or overwrite `.superpowers/sdd/task-2-report.md` or
  `.superpowers/sdd/tasks/task-7-report.md`; both pre-existing dirty files
  remain outside every fix commit.

## Finding-by-finding TDD evidence

### Critical 1: 49/99 real-validation gate

RED:

```text
node --test --test-name-pattern "offline team capability readiness alone" work/order-state.test.mjs
fail 1: offline ready incorrectly produced teamOrderReady=true

node --test --test-name-pattern "evaluateTeamOrderCapability checks" work/team-order-state.test.mjs
fail 1: realValidated was undefined instead of false
```

GREEN:

- Offline compatibility and real validation are separate values.
- Production capability evaluation always returns `realValidated:false`.
- Only explicit future `{ready:true,realValidated:true}` can remove 49/99;
  there is no UI/manual approval path.
- Offline-ready, future-explicit and unrelated-version/config tests pass.

### Critical 2: sparse mutation response confirmation

RED:

```text
node --test --test-name-pattern "sparse (submit|refresh) response" work/team-order-runner.test.mjs
fail 2: bag-only changes allowed another mutation
```

GREEN:

- Submit and refresh use action-specific confirmation.
- Bag, inventory and need changes alone do not confirm progress.
- Sparse responses enter truth refresh, and the refreshed truth is merged
  before any later mutation.

### Critical 3: cross-handle safety budgets

RED:

```text
node --test --test-name-pattern "cross-handle" work/team-order-runner.test.mjs
fail 4: refresh, request, same-state and hard-deadline limits reset
```

GREEN:

- The long-lived runner retains one bounded current-challenge safety record
  plus an optional explicit in-doubt record.
- Stable identity is profile + user + server challenge times.
- Request total, same-state count, hard/server deadlines and rolling refresh
  timestamps survive repeated `handle()` calls.
- They clear only after proven identity change or genuine terminal settlement.

### Important 4: failed truth refresh

RED:

```text
node --test --test-name-pattern "failed truth refresh keeps" work/team-order-runner.test.mjs
fail 1: refresh failure returned request-timeout-resynced
```

GREEN:

- Unknown mutation results persist as `result-in-doubt`.
- Later handles perform truth refresh only and send no mutation until it
  succeeds.
- A new identity is accepted only after truth proves it; normal processing
  then resumes.

### Important 5: recoverable archive lifecycle

RED:

```text
node --test --test-name-pattern "recoverable.*archive unfinished|persisted recoverable ledger" work/team-order-runner.test.mjs
fail 2: recoverable exits wrote terminal archive metadata
```

GREEN:

- Protected, rejected and window/deferred exits append and flush without
  finishing the ledger.
- Genuine settlement, final hard limits, fatal/user stop and explicit abort
  remain terminal.
- Same-run recovery updates final order/reward; a later user stop becomes the
  top-level `user-stopped` result.

### Important 6: durable event ordering

RED:

```text
node --test --test-name-pattern "next mutation waits" work/team-order-runner.test.mjs
fail 1: the second mutation began while append was blocked

node --test --test-name-pattern "archive append failure isolates|archive append timeout uses" work/team-order-runner.test.mjs
fail 2: bounded archive failure details were not returned

node --test --test-name-pattern "persistent archive start failure" work/team-order-runner.test.mjs
fail 1: persistent start failure was not recorded
```

GREEN:

- Every next team mutation waits for preceding business-event JSON appends.
- Append failure/timeout is bounded, sanitized, recorded in `archiveErrors`
  and isolated before business continues.
- Archive start permits one transient retry; two consecutive failures isolate
  and record the archive before the next mutation.
- Existing append order, flush behavior and HTML coalescing remain intact.

## Final verification

Finding-focused tests:

```text
17 tests, 17 pass, 0 fail
```

Ten required team-order files:

```text
389 tests, 389 pass, 0 fail
```

Syntax gate:

```text
npm.cmd run check
exit 0
```

Full suite:

```text
npm.cmd test
581 tests, 581 pass, 0 fail
```

Safety scan:

```text
isCost\s*:\s*true                         0 matches
takeOrder\(true\s*,\s*true\)              0 matches
orderTeamBuyCost                          3 files
```

The three `orderTeamBuyCost` files are the one read-only static configuration
parser and two checked-in client bundles. The owned mutation path contains no
team-order buy/purchase call.

## Commits

- `fd887ab` `test(team-order): reproduce final review safety gaps`
- `cb7867b` `test(team-order): require offline capability gate default`
- `88e4170` `fix(team-order): close final safety findings`
- `1802e3c` `fix(team-order): bound archive start failures`

The documentation/report commit is listed in the handoff because a commit
cannot contain its own final hash.

## Changed files

- `xjskp-sync-multi-next/work/team-order-state.mjs`
- `xjskp-sync-multi-next/work/team-order-state.test.mjs`
- `xjskp-sync-multi-next/work/order-state.mjs`
- `xjskp-sync-multi-next/work/order-state.test.mjs`
- `xjskp-sync-multi-next/work/team-order-runner.mjs`
- `xjskp-sync-multi-next/work/team-order-runner.test.mjs`
- `xjskp-sync-multi-next/work/inspect-garden-dryrun.mjs`
- `xjskp-sync-multi-next/work/inspect-garden-cycle.test.mjs`
- `docs/specs/2026-07-24-team-order-automation/progress.md`
- `.superpowers/sdd/tasks/final-fixes-report.md`

## Self-review and remaining risk

- `git diff --check` is clean for the fix range.
- The fix range contains only the eight implementation/test files above plus
  this progress ledger and report.
- The protected user files are absent from the staged and committed range.
- Both rounds of follow-up review findings were reproduced and corrected;
  no unresolved offline regression remains in the verified suite.
- Real server response shapes, error codes, rate limits, order-number
  transitions, inventory deductions, reward settlement and device usability
  are deliberately unverified. Production therefore keeps
  `realValidated=false` and the 49/99 protection.
