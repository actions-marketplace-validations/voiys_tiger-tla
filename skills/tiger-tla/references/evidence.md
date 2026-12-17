# Evidence, anti-theater & quality gates (`evidence`)

Parent skill: [../SKILL.md](../SKILL.md). Exit 0 from a model checker can mean "your design is sound" or "your `.cfg` forgot the invariant, `Init` is empty, an action never fires, or the invariant is a tautology." Run these gates before making any safety or speedup claim.

## Gate 1: Inspect `.cfg` and state counts

Before trusting exit 0, verify:
- Every intended `INVARIANT` and `PROPERTY` appears in `.cfg` (never blindly rely on `--auto-cfg`).
- `distinct` and `depth` are non-trivial (`distinct = 1` or `depth = 0` usually means `Next` is always disabled or `Init` is empty).
- Every `INVARIANT` is listed under `INVARIANT`, NOT bare `PROPERTY P` (bare state predicate under `PROPERTY` checks `Init` only; see [progress.md](progress.md)).

## Gate 2: Vacuity, dead actions & positive witnesses (`ttla quality`)

Run:

```sh
ttla quality --observation GoalReached --observation RetryFired Spec.tla
```

(`ttla --vacuity --observation GoalReached Spec.tla` runs the same checks.)

`ttla quality` catches four classes of silent theater and exits **24 (`E5014`)** if any fails:
1. **Empty `Init`** (0 initial states).
2. **Dead or stutter-only `Next` actions** (an action disjunct that never fires or never changes any variable).
3. **Vacuous invariants** (e.g. `P => Q` where `P` is never true in any reachable state, or `\A x \in S : P(x)` where `S` is always `{}`).
4. **Unreachable `--observation <Op>` predicates.** Always pass at least one positive witness predicate that MUST become true in a healthy run (`ReachedCommit`, `LockAcquired`, `CrashRecovered`). You can also use `_POSSIBLE` in `.cfg` or a temporary `INVARIANT ~GoalReached` check (which must FAIL with exit 12 and print a witness trace reaching `GoalReached`).

For terminating flows with `CHECK_DEADLOCK FALSE`, add an explicit non-terminal liveness/enabledness sanity check:
- `~done => ENABLED Next` (or confirm via `ttla quality` that only intended terminal states have 0 outgoing transitions).

## Gate 3: Oracle-only mutation testing (`ttla mutate --oracle-only`)

Aggregate mutation score counts mutants killed by deadlocks or `ASSUME` failures. A tautology like `Inv == x = x` can still get an 80%+ aggregate score if mutating a guard makes the system deadlock!

Always gate on **oracle kills only** (kills by `INVARIANT`, `PROPERTY`, or `Assert`):

```sh
ttla mutate --oracle-only --min-score 80 --max-mutants 64 Spec.tla
```

- Exits **24 (`E5014`)** if `oracle_score_pct < min_score` or if 0 valid mutants were evaluated.
- Errored and timed-out mutants stay in the denominator (`total_tested`), so broken mutants never inflate the score.
- Inspect every **surviving mutant**:
  - If removing a guard or flipping `<` to `<=` survives, either your invariant is too weak or that guard is genuinely redundant.
  - Run an **ablation check** when an invariant has multiple conjuncts: temporarily drop one conjunct and verify which mutants survive (a per-invariant kill matrix proves each clause earns its keep).
- In `ttla suite` manifests (`SUITE.json` or `SUITE.toml`), set `"oracle_only": true` alongside `"min_mutation_score": 80` and `"vacuity": true` + `"observations": ["GoalReached"]`.

## Gate 4: Named negative controls (bug-injection tests)

Whenever you claim a spec catches a real failure mode (e.g., stale callback race, split brain, double charge), pair the clean spec with a **named negative control** (a deliberately broken variant or `/tmp` override `.cfg`) that MUST fail with the exact expected verdict (`invariant` / `property`) and violated invariant name:

```json
{
  "name": "lock-suite",
  "cases": [
    { "name": "safe", "spec": "Lock.tla", "expect": "ok", "vacuity": true, "observations": ["TwoHoldersPossibleNever"], "min_mutation_score": 80, "oracle_only": true },
    { "name": "bug-no-fence", "spec": "LockBugNoFence.tla", "expect": "invariant", "expect_violated": "MutualExclusion" }
  ]
}
```

Keep calibration or diagnostic `.cfg` experiments isolated in `/tmp` so you never accidentally commit a weakened `.cfg`.

## Honest reporting rules

Every verification summary must state:
1. **Exact constants and bounds** checked (e.g. `Procs = {p1, p2, p3}`, `MaxRetries = 2`).
2. **Checked vs unchecked properties** (safety invariants, action properties, temporal properties, deadlock setting).
3. **Omissions and abstractions** (what the real system does that the model assumes away: network partitions, disk corruption, clock skew, unbounded retries).
4. **Proof scope:** finite BFS proves only the checked constants. Claim unbounded safety only when `ttla --prove` returns `proved` or `--symbolic` returns `symbolic_proved: true` (see [prove.md](prove.md)).
