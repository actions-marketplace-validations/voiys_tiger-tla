# Modeling real code in TLA+ (`model`)

Parent skill: [../SKILL.md](../SKILL.md). Use this guide when translating real code, state machines, or PlusCal algorithms into a clean, faithful `.tla` + `.cfg` pair.

## Code-to-model discipline

1. **Pick one concrete promise.** Model one invariant ("a canceled request never overwrites newer UI state", "webhook retries never double-credit", "two nodes never hold the same lease") rather than an entire service.
2. **Model interleaving boundaries, not lines of code.** Any read followed by a write without a lock, CAS, or database transaction is two separate actions (`ReadX` then `WriteX`). Put everything inside one atomic critical section into one action.
3. **Model failure modes explicitly.** Add actions for timeouts, duplicate/reordered deliveries, stale callbacks, user cancellations, retries, lock/lease expiration, and crashes between durable writes.
4. **Bind every action to source.** Add a trailing `\* path/file.ts:fnName` comment on each action so counterexample steps map directly back to real code.
5. **Start with tiny finite bounds.** Use 2-3 actors, 2 keys, or queue depth 2-3. Most concurrency and state-machine bugs show up at small depth; scale up only after small bounds pass [evidence.md](evidence.md) gates.
6. **Never weaken an invariant to get exit 0.** A counterexample means either (a) a real bug in code, or (b) the model omitted a guard the code actually enforces. Inspect the source before tightening the model.

## Module & `.cfg` hygiene

- Start with `---- MODULE Name ----` matching the filename `Name.tla`, and end with `====` (no markdown fences).
- Define helper operators before callers (`E4200`) and `EXTENDS Naturals`, `Integers`, `Sequences`, `FiniteSets`, `TLC` as needed.
- Always **read and edit `.cfg` explicitly** after `ttla fix --auto-cfg --write`. `--auto-cfg` guesses only conventional names (`Init`, `Next`, `Spec`, `TypeOK`, `Inv`, `Safety`) and can silently omit custom invariants, giving a false exit 0.
- Separate reusable protocol logic (`Foo.tla`) from bounded model-checking setup (`MCFoo.tla` + `MCFoo.cfg`) when keeping specs in a repo: put finite constant sets, `SYMMETRY`, `VIEW`, and `CONSTRAINT` in `MCFoo` so the core protocol stays clean.
- Use `ALIAS` in `.cfg` to format readable derived fields in traces without adding extra state variables.

## Action framing & TLA+ syntax gotchas

- **Every variable in every disjunct:** Every branch of `Next` must constrain `v'` or list `v` in `UNCHANGED <<...>>`. Missing `UNCHANGED` (`E4203`) lets a variable jump arbitrarily or triggers an evaluation error.
- **Function and record updates:** Write `f' = [f EXCEPT ![k] = v]` or `r' = [r EXCEPT !.field = v]`, never `f[k]' = v` (`E4202`).
- **ASCII operators:** `/\` (and), `\/` (or), `~` (not), `=>` (implies), `=` (equality), `#` or `/=` (not equal), `==` (definition), `<<a, b>>` (tuple/sequence), `\in`, `\notin`, `\subseteq`, `\cup`, `\cap`, `\`. Pass `--unicode` or run `ttla fix --write` to normalize Unicode operators.
- **Bullet alignment:** Every `/\` or `\/` in a vertical bullet list must start in the exact same column; indented continuations must stay strictly to the right of that column.
- **1-indexed sequences:** `s[1]` through `s[Len(s)]`. Always guard `Head(s)` and `Tail(s)` with `Len(s) > 0` (or `s /= <<>>`).
- **Finite domains & `CONSTRAINT`:** Keep `Init` and quantified domains finite for explicit BFS (`1..N`, small sets of model values). Use `CONSTRAINT` in `.cfg` to bound unbounded counters during finite exploration, or switch to [prove.md](prove.md) for unbounded integers.
- **Terminating flows:** Pass `-deadlock` or `CHECK_DEADLOCK FALSE` in `.cfg` when reaching a terminal `done` state is expected; otherwise `ttla` exits 11 (`E5002`).

## PlusCal workflow

For imperative multi-process code with local program counters, PlusCal is often faster to write than hand-rolled `pc` variables:

```sh
ttla pcal -fair Algo.tla    # translates (* --algorithm ... *) in-place, generates Algo.cfg
ttla typecheck Algo.tla
ttla -workers auto --diff-trace Algo.tla
```

- Label every preemption boundary (`l1:`, `l2:`); statements between two labels execute atomically in one TLA+ step.
- Use `-nocfg` once you customize `Algo.cfg` so re-translating does not overwrite your invariants or constants.

## Classic safety invariant shapes

| Promise | TLA+ pattern |
|---|---|
| Type & shape discipline | `TypeOK == state \in [Proc -> {"idle","run","done"}] /\ count \in 0..Max` |
| Mutual exclusion | `\A p, q \in Proc : (p /= q /\ pc[p] = "cs") => pc[q] /= "cs"` |
| Agreement (single decision) | `\A p, q \in Proc : (decided[p] /= None /\ decided[q] /= None) => decided[p] = decided[q]` |
| Validity (no invented values) | `\A p \in Proc : decided[p] /= None => decided[p] \in Proposed` |
| Conservation (no lost/created items) | `Total(balances) + InFlightSum = InitialTotal` |
| No stale overwrite | `appliedVersion >= clientVersion => state = LatestCommitted` |

Next: verify your model and invariants are not vacuous in [evidence.md](evidence.md), or express stability and liveness in [progress.md](progress.md).
