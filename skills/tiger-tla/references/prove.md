# Unbounded proofs & symbolic checking (`prove`)

Parent skill: [../SKILL.md](../SKILL.md). Finite BFS proves safety only for the constants in `.cfg`. Use this guide when you have unbounded integers, huge domains, or need a proof valid for all reachable depths.

## 1. Pick the right symbolic mode

| Mode | Command | What it proves |
|---|---|---|
| Explicit inductive proof | `ttla --prove Spec.tla` | `Init => Inv` (initiation) and `Inv /\ Next => Inv'` (consecution), with automatic CTI triage |
| Bounded + k-induction | `ttla --symbolic Spec.tla` | Races BMC (finds deep bugs) with k-induction (`symbolic_proved: true` proves all depths) |
| IC3 / PDR via BTOR2 | `ttla --symbolic=ic3 Spec.tla` | Invokes external IC3/PDR solver on exported BTOR2 transition system |
| Export BTOR2 artifact | `ttla --export-btor2 out.btor2 Spec.tla` | Emits standalone BTOR2 for external bit-level model checkers (`avr`, `pono`, `rIC3`) |

All four support `-json`. In `--prove -json`, inspect `triage`, `proved`, `initiation_proved`, `consecution_proved`, and `cti`.

## 2. The inductive CTI strengthening loop (`--prove`)

An invariant `Safety` is often **true** on all reachable states yet **not inductive** on its own (some unreachable state satisfies `Safety` and transitions in one step to `~Safety`). `ttla --prove` returns one of five `triage` verdicts:

1. **`proved` (exit 0):** both initiation and consecution are UNSAT. Every reachable state satisfies all `INVARIANT`s (for the configured constants).
2. **`init_violated` (exit 12):** an initial state violates an invariant. Fix `Init` or the invariant.
3. **`reachable_bug` (exit 12):** the CTI pre-state `s0` was confirmed reachable from `Init` within `--triage-depth` (default 8). Real bug: inspect `reach_trace_text` / `--diff-trace`.
4. **`unreachable_strengthen_inv` (exit 12):** `s0 -> s1` breaks an invariant, and `s0` is unreachable within triage depth. **Strengthen your invariant** by adding a helper inductive invariant `IndInv` (e.g. a relation between variables that rules out `s0`) and list it under `INVARIANT` in `.cfg`. Repeat until `proved`.
5. **`unknown` (exit 255):** solver timed out, hit an unsupported construct, or **encountered an undefined partial expression** in `Init`, `Next`, or constraints.

## 3. Domain & totality invariants come FIRST

Before trusting any inductive proof, ALWAYS include a tight `TypeOK` invariant constraining every variable's type, domain, and index bounds:

```tla
TypeOK ==
  /\ x \in Nat
  /\ idx \in 1..Len(buf)
  /\ state \in {"idle", "active", "done"}
```

Why this matters:
- Without `TypeOK`, consecution starts from arbitrary unconstrained `s0` (e.g. negative indices or out-of-domain map keys), producing useless CTIs or `unknown` partial-expression failures.
- `ttla --prove` explicitly checks partial-op definedness across ALL `Next` disjuncts (even disabled branches) and post-state `CONSTRAINT`/`ACTION_CONSTRAINT`. If any branch can evaluate an unguarded partial op (`<<1>>[x + 1]`, `1 \div x`) from a state satisfying `Inv`, `--prove` refuses to claim `proved` and returns `unknown`. Guard every partial op explicitly ([rewrite.md](rewrite.md)).

## 4. Scope, fixed constants & solver limits

- **Fixed-constant scope:** by default, `.cfg` `CONSTANT` assignments (like `N = 3`, `Procs = {p1, p2}`) remain fixed during `--prove` / `--symbolic`; variables (e.g. unbounded `Nat`/`Int` balances, sequence counters, epochs) are proved for **all** values and **all** depths. Report fixed constants honestly.
- **Supported symbolic fragment:** linear integer arithmetic (`+`, `-`, `*` by const, `<`, `<=`, `=`, `\div`/`%` by const), booleans, finite enumerations/model values, fixed-domain functions/records/arrays, and finite quantifiers over known sets.
- **When symbolic/prove returns `unknown`:**
  - Deep nonlinear arithmetic, dynamic-length sequences, or nested powersets exceed the SMT/BTOR2 lowering fragment.
  - Simplify the abstraction (e.g. fixed-capacity array + length integer instead of unbounded `Append`/`Tail`), try `--symbolic=ic3` for automatic invariant discovery on finite bit-width specs, or fall back to bounded BFS with explicit bounds + [reduce.md](reduce.md).
- **Still run anti-theater gates:** `--prove` proves `Init => Inv` and `Inv /\ Next => Inv'`, which is trivially true if `Init` is `FALSE` or `Next` is `FALSE`. Always pair with `ttla quality --observation <Goal>` on a finite `.cfg` ([evidence.md](evidence.md)).
