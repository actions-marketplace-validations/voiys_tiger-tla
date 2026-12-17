# Temporal properties, stability judo & liveness (`progress`)

Parent skill: [../SKILL.md](../SKILL.md). Use this guide whenever you need to express monotonicity, irreversible latches, convergence, starvation freedom, or temporal `PROPERTY` checks without paying unnecessary SCC graph costs.

## 1. The bare `PROPERTY P` trap (`implied_inits`)

**Critical TLC / `ttla` rule:** putting a plain state predicate `P` under `PROPERTY P` in `.cfg` checks `P` **only on initial states** (TLC `implied_inits`), NOT on all reachable states!
- To check `P` on every reachable state, use **`INVARIANT P`** (or `PROPERTY []P`).
- Use `PROPERTY` for **action properties** (`[][A]_vars`) and **temporal / liveness formulas**.

## 2. The 6-shape temporal menu

Pick the simplest shape that matches your requirement (skip `P -+-> Q`; `ttla` does not lower `-+->`):

| Plain English | TLA+ shape | Engine cost | Notes |
|---|---|---|---|
| Always `P` (safety) | `INVARIANT P` (or `[]P`) | Fast BFS (no graph) | Always prefer `INVARIANT P` over `PROPERTY []P` |
| Every step satisfies `A` (stability/transition) | `PROPERTY [][A]_vars` | Fast BFS (no graph, 10x-100x faster than liveness) | Checked per transition on the fly; see Section 3 |
| Eventually `P` (one-shot goal) | `<>P` | Liveness graph + SCC | Needs fairness (`WF`/`SF`) on progress actions |
| Infinitely often `P` (recurrence) | `[]<>P` | Liveness graph + SCC | E.g. heartbeats keep firing, queue keeps draining |
| Eventually stays `P` forever (convergence) | `<>[]P` | Liveness graph + SCC | E.g. replicas converge to one leader or quiescent state |
| Once `P`, `Q` holds forever (stability) | `[](P => []Q)` | Heavy temporal unless rewritten! | **Use stability judo below** to turn into `INVARIANT` or `[][A]_vars` |
| Whenever `P`, eventually `Q` (response / leads-to) | `P ~> Q` | Liveness graph + SCC | Equivalent to `[](P => <>Q)`; standard starvation-freedom shape |

## 3. Action-property stability judo (`[][A]_vars`, 10x-100x faster)

Before writing a temporal `PROPERTY` that forces `ttla` to build the full CSR state graph and run SCC liveness search, check whether your requirement is actually a **two-state transition property** `[][A]_vars` or a **1-bit ghost latch**! Both run inline during pure safety BFS (often 10x-100x faster and far less RAM):

| Plain-English guarantee | Direct `[][A]_vars` or 1-bit latch |
|---|---|
| Counter/epoch/version never decreases | `PROPERTY [][epoch' >= epoch]_vars` |
| Irreversible latch ("once closed/committed, stays so forever") | `PROPERTY [][done => done']_vars` (replaces `[](done => []done)`!) |
| Legal state-machine edges only | `PROPERTY [][state = "closed" => state' = "closed"]_vars` |
| Append-only log / prefix preservation | `PROPERTY [][Len(log') >= Len(log) /\ SubSeq(log', 1, Len(log)) = log]_vars` |
| Write-once keys (immutable once set) | `PROPERTY [][\A k \in Keys : val[k] /= None => val'[k] = val[k]]_vars` |
| Idempotent retries (duplicate apply changes nothing) | `PROPERTY [][applied[id] => UNCHANGED balance]_vars` |
| Step causality (no commit without prior prepare) | `PROPERTY [][~committed /\ committed' => prepared]_vars` |
| General `[](P => []Q)` where `Q` differs from `P` | Add 1-bit ghost var `seenP' = (seenP \/ P)` and `INVARIANT (seenP => Q)` |

**Rule of thumb:** `[](P => []P)` is ALWAYS equivalent to `[][P => P']_vars` (with `Init` checked separately if needed). Never pay for an SCC graph just to check monotonicity or irreversibility.

## 4. Common liveness idioms (plain English -> TLA+)

- **Per-actor starvation freedom:** `\A p \in Proc : (state[p] = "waiting") ~> (state[p] = "cs")`
- **Eventual consistency / convergence:** `<>[](\A n1, n2 \in Nodes : view[n1] = view[n2])`
- **Eventual quiescence (no stuck in-flight work):** `<>[] (inFlight = {})` or `(inFlight /= {}) ~> (inFlight = {})`
- **Livelock escape (retries eventually succeed once faults stop):** `([]<> NetworkHealthy) => <>Delivered`

## 5. Fairness rules (`WF_vars` vs `SF_vars`)

Every liveness property (`<>P`, `[]<>P`, `<>[]P`, `P ~> Q`) is **falsified by infinite stuttering** unless `Spec` includes fairness:

- **`WF_vars(A)` (weak fairness):** if `A` stays **continuously enabled** forever, `A` must eventually execute. Use for progress steps that cannot be repeatedly disabled by peers (e.g. a ready local step, draining a queue).
- **`SF_vars(A)` (strong fairness):** if `A` is **repeatedly enabled** infinitely often (even if intermittently disabled by contention), `A` must eventually execute. Use for contended actions like lock acquisition or winning a retry loop.
- **Crucial pitfall:** `WF_vars(Next)` only forces *some* action to fire; it does NOT stop an actor from starving while another action keeps firing! Put `WF_vars(A(p))` or `SF_vars(A(p))` on the specific sub-action `A(p)` (e.g. `\A p \in Proc : WF_vars(EnterCS(p))`).
- **Tautology trap (exit 77, `E5007`):** if a temporal property holds trivially for all behaviors regardless of `Spec`, `ttla` exits 77. Double-check operator precedence (`P ~> Q` binds looser than `/\` and `\/`; parenthesize!).

## 6. Debugging lasso counterexamples & limits

- A liveness failure (exit 13, `E5004`) prints a prefix followed by a **back-edge loop** (`Back to state k`, `"loop_to": k` in `-json`). Inspect the cycle `k..end`:
  - Is the cycle pure stuttering? You forgot `WF_vars` on the progress action.
  - Is another action starving your actor around the loop? You need `SF_vars` on the starved action or a protocol fix (e.g. ticket queue / backoff).
  - Is the cycle a genuine livelock (e.g. two nodes aborting each other forever)? Real bug!
- **Product-graph cap:** `ttla` caps the liveness tableau x state product graph at `2^31` nodes (`liveness.zig`). If a liveness check approaches that scale, shrink constants first, move stability clauses to `[][A]_vars`, or check safety at larger `N` and liveness at smaller `N` (without `SYMMETRY`).
