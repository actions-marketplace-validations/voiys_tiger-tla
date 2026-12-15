/**
 * Real output of `ttla --trace run.ndjson RetryWithKey.tla`, captured, not typed.
 *
 * Provenance
 *   command   npx -y tiger-tla@0.12.1 --trace run.ndjson RetryWithKey.tla   // facts-allow: provenance of a captured run, must not follow FACTS.version
 *   version   ttla 0.12.1 (npm tiger-tla@0.12.1), macOS ARM64   // facts-allow: provenance of a captured run
 *   date      2026-12-15; re-run 2026-12-16 with ttla 0.12.1 on the renamed module, identical   // facts-allow: provenance of a captured run
 *   files     RetryWithKey.tla and RetryWithKey.cfg copied from src/figures/oracle/spec/fixed.{tla,cfg}
 *             (the retry with an Idempotency-Key; home's run cell links it, not the buggy `Retry` preset);
 *             run.ndjson copied from src/figures/oracle/spec/diverging.ndjson
 *   exit code 20 (a log line the spec does not allow)
 *
 * landing.test.ts checks it against RUNS.diverging in src/figures/oracle/session.gen.ts.
 */
export const RETRY_TRACE_CHECK = {
  command: "ttla --trace run.ndjson RetryWithKey.tla",
  exitCode: 20,
  output: `Trace validation: diverged (exit 20)
Lines: 7, matched: 5, hidden steps: 0, stutters: 0
Diverged at line: 6
Message: Trace diverged at line 6: no transition via action 'ServerCharges' matched (5 candidate actions enabled, max_hidden_steps=0).
Variable diffs:
  - charges: expected 1, observed 2
Candidate actions: GetReply(1), GetReply(2), ServerCharges(1), ServerCharges(2), Timeout
Covered actions: Send, ServerCharges, Timeout
Missing actions: GetReply
Covered fields: attempts, charges, client
Missing fields: net, seenKeys
Matched prefix:
State 1: <Initial predicate> [line 1]
  /\\ net = {}
  /\\ attempts = 0
  /\\ seenKeys = {}
  /\\ client = "idle"
  /\\ charges = 0
State 2: <Send> [line 2]
  /\\ net = {[type |-> "pay", try |-> 1, key |-> "k1"]}
  /\\ attempts = 1
  /\\ client = "waiting"
State 3: <Timeout> [line 3]
  /\\ client = "idle"
State 4: <Send> [line 4]
  /\\ net = {[type |-> "pay", try |-> 1, key |-> "k1"], [type |-> "pay", try |-> 2, key |-> "k1"]}
  /\\ attempts = 2
  /\\ client = "waiting"
State 5: <ServerCharges(1)> [line 5]
  /\\ net = {[type |-> "pay", try |-> 2, key |-> "k1"], [type |-> "ok", try |-> 1, key |-> "k1"]}
  /\\ seenKeys = {"k1"}
  /\\ charges = 1`,
} as const;
