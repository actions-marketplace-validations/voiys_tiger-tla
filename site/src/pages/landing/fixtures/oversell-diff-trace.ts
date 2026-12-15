/**
 * Real output of `ttla -workers auto --diff-trace Oversell.tla`, captured, not typed.
 *
 * Provenance
 *   command   npx -y tiger-tla@0.12.1 -workers auto --diff-trace Oversell.tla   // facts-allow: provenance of a captured run, must not follow FACTS.version
 *   version   ttla 0.12.1 (npm tiger-tla@0.12.1), macOS ARM64, 16 workers   // facts-allow: provenance of a captured run
 *   date      2026-12-15, three runs, identical apart from the clock   // facts-allow: provenance of a captured run
 *   files     Oversell.tla and Oversell.cfg written from SPECS.oversell.buggy (src/figures/specs.gen.ts)
 *   exit code 12 (a rule was broken)
 *
 * The output starts at the `Error:` line: the banner above it names the capturing machine's worker
 * and core count, so it is left out (design/COPY.md "Rules for builders"). For the same reason it stops before
 * the last line, `Finished in 00s at (<the capture's date and time>)`.
 *
 * landing.test.ts checks that every state printed here agrees with TRACES.buggy in
 * src/figures/oversell/trace.gen.ts.
 */
export const OVERSELL_DIFF_TRACE = {
  /** What the page shows as the terminal's title (the same binary, called as `ttla`). */
  command: "ttla -workers auto --diff-trace Oversell.tla",
  exitCode: 12,
  output: `Error: Invariant NoOversell is violated.
Error: The behavior up to this point is:
State 1: <Initial predicate>
/\\ seen = (alice :> 0 @@ bob :> 0)
/\\ step = (alice :> "browsing" @@ bob :> "browsing")
/\\ stock = 1
/\\ charged = {}

State 2: <ReadStock(alice) line 15, col 3 to line 18, col 33 of module Oversell>
/\\ seen = (alice :> 1 @@ bob :> 0)
/\\ step = (alice :> "read" @@ bob :> "browsing")

State 3: <ReadStock(bob) line 15, col 3 to line 18, col 33 of module Oversell>
/\\ seen = (alice :> 1 @@ bob :> 1)
/\\ step = (alice :> "read" @@ bob :> "read")

State 4: <Checkout(alice) line 21, col 3 to line 26, col 19 of module Oversell>
/\\ step = (alice :> "paid" @@ bob :> "read")
/\\ stock = 0
/\\ charged = {alice}

State 5: <Checkout(bob) line 21, col 3 to line 26, col 19 of module Oversell>
/\\ step = (alice :> "paid" @@ bob :> "paid")
/\\ charged = {alice, bob}
13 states generated, 12 distinct states found, 3 states left on queue.
The depth of the complete state graph search is 5.`,
} as const;
