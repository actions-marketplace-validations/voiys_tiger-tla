# State-graph reductions (`reduce`)

Parent skill: [../SKILL.md](../SKILL.md). Use this guide when [diagnose.md](diagnose.md) shows `distinct` itself is exploding (millions of states) even after per-state rewrites in [rewrite.md](rewrite.md). Reductions shrink the state graph, so each one carries strict soundness preconditions.

## 1. Symmetry reduction (`SYMMETRY` and `--auto-symmetry`)

When actors, keys, or slots are interchangeable model values (`{n1, n2, n3}`), symmetry collapses permutations into one canonical orbit representative (up to `N!` reduction).

- **Automatic discovery:** pass `--auto-symmetry` to detect interchangeable constant blocks automatically. Check `auto_sym_active` / `auto_sym_fallback` in `-json` output.
- **Explicit symmetry:** define `Sym == Permutations(Nodes)` (requires `EXTENDS TLC`) and add `SYMMETRY Sym` in `.cfg`.
- **Soundness preconditions:**
  1. Model values in the symmetry set must be completely symmetric across `Init`, `Next`, `CONSTRAINT`, and every `INVARIANT`.
  2. Never pin a distinguished member (`leader = n1` in `Init`) or compare model values with `<` / ordering functions inside a symmetric set.
  3. **Liveness caveat:** symmetry reduction can break arbitrary temporal/fairness checks (`WF`/`SF` on asymmetric actors). Prefer checking liveness without `SYMMETRY` at smaller `N`, or restrict liveness to symmetry-invariant properties.

## 2. State projection (`VIEW`)

`VIEW ViewOp` in `.cfg` deduplicates states by `ViewOp` instead of the full variable tuple (e.g. hiding a monotonic trace counter or audit log).

- **Soundness rule:** `VIEW` is sound ONLY when:
  1. Every `INVARIANT` depends exclusively on variables preserved by `ViewOp`, AND
  2. No hidden variable influences which future transitions are enabled (i.e. hidden variables are pure observers/history, or form an exact bisimulation quotient).
- If you combine `SYMMETRY` and `VIEW`, keep `VIEW` equivariant with the symmetry group (ideally projecting only symmetry-invariant fields).

## 3. Partial-order reduction (`--por`)

`ttla --por` uses ample-set reduction to skip redundant interleavings of commuting independent actions that do not affect checked invariants.

- Inspect `por_active`, `por_ample_commits`, and `por_fallback` in `-json`.
- **Best fit:** safety-only specs (`INVARIANT`s) with multiple mostly independent processes or local steps.
- **Universal-safety splitting:** when checking multiple invariants `Inv1 /\ Inv2`, splitting checks lets `--por` treat variables mentioned only in `Inv2` as invisible while checking `Inv1`.
- **Caveats:** `--por` does not preserve shortest-counterexample `depth` (cycle-closing and ample selection can lengthen traces) and falls back automatically when temporal properties or global coupling prevent safe ample sets.

## 4. Exact count & zone quotients

When individual actor identities never matter, only **how many** actors are in each local state, replace `state \in [Proc -> {"idle", "wait", "cs"}]` (`3^N` states) with a count histogram `count \in [{"idle", "wait", "cs"} -> 0..N]` (`O(N^2)` states):

- Instead of picking `p \in Proc` with `state[p] = "idle"`, decrement `count["idle"]` and increment `count["wait"]`.
- **When it is exact:** actors carry no unique IDs, no pointers to specific peers, and no per-actor messages.
- **Zone / clock abstraction:** for timeouts and lease TTLs, collapse continuous timestamps into small relative order/epoch flags (`expired \in BOOLEAN` or `ownerEpoch < leaseEpoch`) instead of tracking wall-clock integers.

## 5. Private-phase / Lipton mover contraction

If a process performs a sequence of strictly thread-local steps (`ReadLocal -> Compute -> Format`) that read/write ONLY private variables (no shared state, no observable failure between them), contract them into one atomic TLA+ step.

- **Soundness rule (mover test):** a step is safe to coalesce only if it is a right-mover (commutes right past any other actor's step) or left-mover (commutes left) AND no checked invariant distinguishes the intermediate private state.
- **Never coalesce across** lock acquire/release, network send/receive, shared-memory read/write, crash points, or cancel boundaries; those are exactly where real bugs live.

## 6. Refinement mapping (`M!Safety` fast-path judo)

To verify a detailed concrete protocol `Impl` against a simpler abstract spec `Abs`:
1. Write a state mapping `bar == ...` projecting `Impl` variables to `Abs` variables.
2. Instantiate `A == INSTANCE Abs WITH x <- bar`.
3. Check `INVARIANT A!Safety` and step refinement `PROPERTY [][A!Next]_A!vars` (an action property with no SCC liveness graph needed; see [progress.md](progress.md)).

## 7. Two-way fiber check for custom reductions

Before trusting any manual quotient `q: Concrete -> Abstract`, verify on a small `N` that `q` is an exact simulation/bisimulation:
1. **Forward preservation:** every concrete step `s -> t` maps to a valid abstract step `q(s) -> q(t)` or stutter `q(s) = q(t)`.
2. **Fiber completeness (for safety + liveness):** if `q(s) -> a'` is an abstract step, at least one concrete state in `s`'s fiber reaches `q^-1(a')`, and every checked invariant gives the same truth value on every concrete state with the same `q(s)`.
3. Confirm with tiny-N trace replay ([trace.md](trace.md)) and anti-theater gates ([evidence.md](evidence.md)).
