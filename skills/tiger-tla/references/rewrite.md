# Same-state rewrites and ghost variables (`rewrite`)

Parent skill: [../SKILL.md](../SKILL.md). Use this guide when [diagnose.md](diagnose.md) shows that `distinct` is manageable, yet checking is slow due to expensive invariant/action evaluation or high `candidate_fanout`. These rewrites target 10x-100x speedups while preserving exact semantics.

## 1. Keyed-join elimination

**Slow pattern:** scanning all pairs from a set of records or messages to match by key:
```tla
\* O(|S|^2) nested scan on every state or step
\E m1, m2 \in msgs : m1.id = m2.id /\ m1.val /= m2.val
```

**Fast pattern:** index by key (`msgs \in [Id -> ValueOrNone]` or a pointwise check against a map), turning `O(|S|^2)` into `O(|Id|)`:
```tla
\* Direct lookup by key; also shrinks packed state representation
\A id \in Id : written[id] => snapshot[id] = committed[id]
```

Similarly, rewrite set intersections like `A \cap B = {}` inside hot invariants to pointwise membership `\A x \in A : x \notin B` when `A` is small, avoiding temporary set allocation on every state.

## 2. Upward-closed powerset & quorum elimination

**Slow pattern:** enumerating `SUBSET Nodes` to find a quorum:
```tla
\E Q \in SUBSET Nodes : Cardinality(Q) >= Quorum /\ \A n \in Q : voted[n]
```
For 7 nodes, `SUBSET Nodes` allocates and iterates 128 sets per check.

**Fast pattern:** when the predicate is upward-closed in `Q`, check the exact set of matching elements directly:
```tla
Cardinality({n \in Nodes : voted[n]}) >= Quorum
```
This is mathematically identical and drops exponential `2^|Nodes|` work to `O(|Nodes|)`.

## 3. Guarded-conjunct hoisting & action splitting

- Put cheap, selective, **total** guards first in a conjunction (`phase = "prep" /\ x < Max /\ ...`) before quantifiers or primed-variable generators (`\E v \in Vals : ...`).
- Split monolithic actions that bind unused existential variables across unrelated branches into smaller named disjuncts in `Next`. Each disjunct only evaluates when its guard holds and gives cleaner action names in traces and `ttla quality`.

## 4. Incremental summary variables (when justified)

When an invariant recomputes an aggregate (`Sum(balances)`, `Cardinality(active)`, `Max(epochs)`) on every state, maintaining that aggregate incrementally in actions can turn `O(N)` per state into `O(1)`, **only** if the extra variable does not blow up packed state size or push the spec past the 64-variable / 512-bit bitpack threshold. Verify with `--perf-report -json`.

## 5. Ghost & history variables (turning temporal history into O(1) safety)

Instead of checking heavy temporal history formulas across the full state graph, record a minimal ghost bit (a variable read only by invariants/properties, never by action guards):

| Requirement | Ghost variable + cheap check |
|---|---|
| Once `P`, `Q` holds forever (`[](P => []Q)`) | 1-bit latch `seenP' = (seenP \/ P)` + `INVARIANT (seenP => Q)` (see [progress.md](progress.md)) |
| At-most-once execution per request ID | `doneIds' = doneIds \cup {id}` + guard/invariant `id \notin doneIds` before commit |
| Fencing / no-ABA reuse | Monotonic `epoch` ghost counter; invariant checks `appliedEpoch <= currentEpoch` and `[][epoch' >= epoch]_vars` |
| Crash durability | `durableLog` ghost subset updated only on `Fsync`; recovery checks `durableLog \subseteq recoveredLog` |

**Ghost rule:** a ghost variable MUST NEVER appear in any enabling guard of a real action; otherwise it alters reachable behaviors instead of merely observing them.

## 6. TLA+ partiality law (`TRUE | FALSE | ERROR`)

TLA+ expressions are **3-valued**: `TRUE`, `FALSE`, or runtime `ERROR` (exit 75/76). Partial operations include:
- Function/sequence indexing `f[k]` (`k \notin DOMAIN f`), `Head(s)` / `Tail(s)` (`s = <<>>`)
- Integer division `\div` / `%` by zero, 32-bit integer overflow (`+`, `-`, `*`)
- `CHOOSE x \in S : P` with no witness, `CASE` with no matching arm and no `OTHER`

**Never reorder a guard across a partial expression.**
`i \in 1..Len(s) /\ s[i] = 1` is safe; `s[i] = 1 /\ i \in 1..Len(s)` crashes (exit 75) when `i = 0`! Similarly, `x = 1 /\ (1 \div x = 1)` is safe, while `(1 \div x = 1) /\ x = 1` crashes at `x = 0`. Always keep domain/bounds guards strictly to the left of every partial operator.

## 7. Equivalence validation protocol

Whenever you rewrite a spec for speed, prove the rewrite did not silently drop states or mask bugs:
1. **Tiny-N exact graph check:** at small constants, verify `distinct`, `init_distinct`, `depth`, and every verdict match identically (or export DOT / ITF graphs at tiny N and compare reachable sets).
2. **Threshold boundary check:** test constants right at boundaries (`Max = 0`, `Max = 1`, `Quorum = 1`, `Quorum = 2`) to catch off-by-one rewrites.
3. **Zero-hidden trace replay:** replay traces from the original spec against the rewritten spec (and vice versa) via `ttla --trace orig.ndjson --max-hidden 0 --require-all-fields Rewritten.tla` ([trace.md](trace.md)).
4. **Re-run anti-theater gates:** confirm `ttla quality` and `ttla mutate --oracle-only` still pass on the rewritten spec ([evidence.md](evidence.md)).
