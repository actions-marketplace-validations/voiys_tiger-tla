import type { DocWithFigures } from "../../../pages/docs/articleFigures.ts";
import { EXIT_STATUS } from "../../agent/facts.ts";
import { RUNS } from "../../../figures/oracle/session.gen.ts";
import { defineDoc, md, table } from "../support.ts";

/**
 * The worked example under "Read a divergence" is the home page's log check (Fig 4 there): the log is
 * built from the session the figure reads (src/figures/oracle/session.gen.ts, the real TraceSession's
 * answer for spec/diverging.ndjson), so its lines, the line that diverges and the variable that differs
 * are never typed here. docs.test.ts checks the log byte for byte against the .ndjson file.
 */
const RUN = RUNS.diverging;
const DIVERGED = RUN.lines.find((line) => line.status === "diverged");
if (DIVERGED === undefined) throw new Error("[docs] trace-conformance: RUNS.diverging never diverges");
const DIFF = DIVERGED.diffs[0];
if (DIFF === undefined) throw new Error("[docs] trace-conformance: the diverged line has no variable diff");

/** The trace-divergence exit status (src/content/agent/facts.ts), checked against what the session returned. */
const DIVERGENCE = EXIT_STATUS.filter((entry) => /trace diverges/.test(entry.meaning));
if (DIVERGENCE.length !== 1 || DIVERGENCE[0]?.code !== DIVERGED.exitCode) {
  throw new Error(`[docs] trace-conformance: EXIT_STATUS has no single "trace diverges" code equal to the session's exit ${DIVERGED.exitCode}`);
}
const DIVERGENCE_CODE = DIVERGENCE[0].code;

/** One log line as the service writes it: `{"action": ..., "state": {...}}`, the first line without an action. */
const ndjsonLine = (entry: (typeof RUN.log)[number]): string => {
  const state = `{${Object.entries(entry.fields).map(([key, value]) => `${JSON.stringify(key)}: ${JSON.stringify(value)}`).join(", ")}}`;
  return entry.action === null ? `{"state": ${state}}` : `{"action": ${JSON.stringify(entry.action)}, "state": ${state}}`;
};

/** The log the oracle figure reads, one JSON object per line, ending with a newline. */
export const WORKED_EXAMPLE_LOG = `${RUN.log.map(ndjsonLine).join("\n")}\n`;

/**
 * Every output block was reproduced with the release in FACTS.version
 * against the `Counter` spec on this page. Blocks that leave out
 * lines of the real output say so in the sentence above them.
 */
const article = defineDoc({
  quadrant: "guides",
  slug: "trace-conformance",
  title: "Check a real execution against a spec",
  description:
    "Log a running system's state as JSON Lines and check it against a spec with `ttla --trace` or `ttla conform`: divergences, unlogged steps and coverage gates.",
  directAnswer:
    "Log one JSON object per step from the running system, naming the spec variables you can observe, then run `ttla --trace run.ndjson Spec.tla`. ttla names the first line the spec does not allow, with the variable and the value the spec expected. Exit code 0 means the spec allows the recorded run, and exit code 20 means it diverged.",
  keywords: ["trace validation", "conformance", "conform", "ndjson", "json lines", "hidden steps", "coverage", "implementation", "divergence", "exit 20"],
  order: 3,
  relatedPaths: ["/docs/reference/cli", "/docs/tutorials/ci-verification", "/docs/guides/embed-sdk", "/docs/reference/tla-syntax"],
  sections: [
    {
      heading: "Record the trace",
      body: md`
A check that passes says the spec holds up. A spec is a short file that lists the steps and the rules, so the check says nothing about your code. To connect the two, log what the running system does and let ttla compare the log with the spec.

Write one JSON object per line. The first line is the starting values. Every line after it is the state after one more step, where a state is one snapshot of every variable in the spec. Put the variables in \`"state"\`. When you know which spec step ran, name it in \`"action"\`. Save these lines as \`run.ndjson\`:

\`\`\`ndjson
{"state": {"x": 0, "y": 0}}
{"action": "IncX", "state": {"x": 1, "y": 0}}
{"action": "IncY", "state": {"x": 1, "y": 1}}
{"action": "IncX", "state": {"x": 2, "y": 1}}
\`\`\`

Save this spec as \`Counter.tla\`. The commands on this page run against it:

\`\`\`tla
---- MODULE Counter ----
EXTENDS Naturals

VARIABLES x, y

Init == x = 0 /\ y = 0

IncX == x < 3 /\ x' = x + 1 /\ UNCHANGED y
IncY == y < 2 /\ y' = y + 1 /\ UNCHANGED x
Reset == x = 3 /\ x' = 0 /\ y' = 0

Next == IncX \/ IncY \/ Reset

Bounded == x <= 3 /\ y <= 2
====
\`\`\`
`,
    },
    {
      heading: "Validate it",
      body: md`
With both files in one folder, run:

\`\`\`sh
ttla --trace run.ndjson Counter.tla
\`\`\`

\`\`\`text
Trace validation: ok (exit 0)
Lines: 4, matched: 4, hidden steps: 0, stutters: 0
Covered actions: IncX, IncY
Missing actions: Reset
Covered fields: x, y
Matched prefix:
State 1: <Initial predicate> [line 1]
  /\ x = 0
  /\ y = 0
State 2: <IncX> [line 2]
  /\ x = 1
State 3: <IncY> [line 3]
  /\ y = 1
State 4: <IncX> [line 4]
  /\ x = 2
\`\`\`

Exit code 0 means the spec allows this run. The spec's \`.cfg\` is read as for a normal check, so its constants apply and each \`INVARIANT\` entry (a rule that must hold in every state) is checked on the matched states.

Pass \`-\` in place of the file name to read the trace from stdin:

\`\`\`sh
./my-service --emit-trace | ttla --trace - Counter.tla
\`\`\`

To check each step inside a test process, with no log file, see [Embed ttla in a test or simulator](/docs/guides/embed-sdk).
`,
    },
    {
      heading: "How values are written",
      body: md`
The log on this page holds whole numbers only. Other TLA+ values are written like this:

${table(
  ["TLA+ value", "JSON"],
  [
    ["Boolean, integer, string", "`true`, `3`, `\"idle\"`"],
    ["Model value `n1` (a name the `.cfg` declares)", "`\"n1\"`, or `{\"$model\": \"n1\"}` with `--trace`"],
    ["Sequence `<<1, 2>>`", "`[1, 2]`"],
    ["Set `{1, 2}`", "`[1, 2]` (order ignored), or `{\"$set\": [1, 2]}` with `--trace`"],
    ["Record `[a |-> 1]`", "`{\"a\": 1}`"],
    ["Function with string or model-value keys", "`{\"n1\": \"idle\", \"n2\": \"busy\"}`"],
    ["Function with integer keys", "`{\"1\": 10, \"2\": 20}`, or `{\"$fcn\": [[1, 10], [2, 20]]}` with `--trace`"],
  ],
)}

Leave out any variable the system cannot observe. A variable that a line leaves out may have any value on that line. Inside a record, add the key \`"..."\` to say the same about the fields you did not list: \`{"a": 1, "...": true}\`.

\`--trace\` also reads ITF, the JSON trace format Apalache writes. \`--trace-format\` is \`auto\` by default; pass \`itf\` or \`ndjson\` to force one.
`,
    },
    {
      heading: "Read a divergence",
      body: md`
A trace whose third line jumps \`x\` from 1 to 3 fails with exit code 20. The report starts:

\`\`\`text
Trace validation: diverged (exit 20)
Lines: 3, matched: 2, hidden steps: 0, stutters: 0
Diverged at line: 3
Message: Trace diverged at line 3: no transition via action 'IncX' matched (2 candidate actions enabled, max_hidden_steps=0).
Variable diffs:
  - x: expected 2, observed 3
Candidate actions: IncX, IncY
\`\`\`

Read it from the bottom up. \`Candidate actions\` are the steps the spec allowed from the last matched state. \`Variable diffs\` compares the closest of them with what you logged. Either the system did something the spec forbids, or the log is missing steps.
`,
    },
    {
      heading: "Allow steps the log does not show",
      body: md`
When the system takes spec steps that it does not log, say how many may sit between two lines:

\`\`\`ndjson
{"x": 0, "y": 0}
{"x": 3, "y": 0}
\`\`\`

\`\`\`sh
ttla --trace gap.ndjson --max-hidden-steps 3 Counter.tla
\`\`\`

The output, with its coverage lines left out:

\`\`\`text
Trace validation: ok (exit 0)
Lines: 2, matched: 2, hidden steps: 2, stutters: 0
Matched prefix:
State 1: <Initial predicate> [line 1]
  /\ x = 0
  /\ y = 0
State 2: <IncX> [hidden]
  /\ x = 1
State 3: <IncX> [hidden]
  /\ x = 2
State 4: <IncX> [line 2]
  /\ x = 3
\`\`\`

Keep the number as small as your logging allows. With a large budget the validator can explain almost any jump. The maximum is 1024.
`,
    },
    {
      heading: "Gate on coverage",
      body: md`
A trace can match and still exercise one action only. Three flags turn a weak trace into exit code 23:

${table(
  ["Flag", "Fails when"],
  [
    ["`--require-all-actions`", "some action of `Next` never ran in the trace"],
    ["`--require-all-fields`", "some spec variable was never observed on any line"],
    ["`--max-stutters N`", "more than N lines repeat the previous state"],
  ],
)}

\`\`\`sh
ttla --trace run.ndjson --require-all-actions Counter.tla
\`\`\`

The report starts:

\`\`\`text
Trace validation: coverage_failed (exit 23)
Lines: 4, matched: 4, hidden steps: 0, stutters: 0
Message: Action coverage gate failed: 1 spec action(s) not exercised (e.g. 'Reset').
\`\`\`
`,
    },
    {
      heading: "Use conform when the log is ambiguous",
      body: md`
\`ttla conform\` answers the same question under different rules. It tracks every spec state that is consistent with the lines read so far. When some of those states break an invariant and others do not, the trace conforms, with a note. Use it when the log observes so little that several states fit each line.

\`\`\`sh
ttla conform Counter.tla run.ndjson
\`\`\`

It prints nothing and exits 0 when the trace conforms. On a mismatch it exits 20. The report starts with what the spec allowed:

\`\`\`text
No step from the 1 spec state(s) consistent with the trace up to line 2 matches the observation at line 3: {"action": "IncX", "state": {"x": 3, "y": 0}}
The spec allows 2 step(s) from there; the first ones:
  - IncX: x = 2 (observed 3)
\`\`\`

How the two differ:

${table(
  ["What differs", "`--trace`", "`conform`"],
  [
    ["Argument order", "`--trace TRACE SPEC`", "`conform SPEC TRACE`"],
    ["Input", "JSON Lines or ITF, or `-` for stdin", "JSON Lines, or one JSON array"],
    ["Unlogged steps", "`--max-hidden-steps N`", "not supported"],
    ["Repeated state", "allowed, counted as a stutter", "exit 20 unless `-stutter`"],
    ["Every variable required", "`--require-all-fields` (whole trace)", "`-strict` (every line)"],
    ["Coverage gates", "yes, exit 23", "no"],
    ["State-set limit", "none", "`-limit N`, default 100,000, exit 22"],
    ["Typed values (`$set`, `$model`, `$fcn`)", "yes", "no"],
  ],
)}

> [!NOTE]
> With \`conform\`, use one line shape for the whole file. As soon as any line has \`"action"\` or \`"state"\`, a line with neither key is skipped. A bare first line such as \`{"x": 0, "y": 0}\` would then not be checked.
`,
    },
    {
      heading: "Wire it into CI",
      body: md`
Both commands take \`-json\` and set the exit code, so a pipeline can branch without parsing text:

\`\`\`sh
ttla --trace run.ndjson --require-all-actions -json Counter.tla > trace.json
\`\`\`

${table(
  ["Exit code", "Meaning", "Usual action"],
  [
    ["0", "the spec allows the recorded run", "pass"],
    ["12", "an `INVARIANT` fails on the matched states", "fail: the system broke a rule"],
    ["20", "the trace diverged from the spec", "fail: a bug, or the spec is out of date"],
    ["21", "the trace file is missing or malformed", "fail: fix the logger"],
    ["22", "`conform` only: too many candidate states", "log more variables, or raise `-limit`"],
    ["23", "`--trace` only: a coverage gate failed", "fail: the test did not exercise enough"],
  ],
  ["right"],
)}

The JSON fields of both commands are listed in the [CLI reference](/docs/reference/cli#json-output).
`,
    },
  ],
});

export const traceConformance: DocWithFigures = {
  ...article,
  figures: [
    {
      section: "Read a divergence",
      heading: "A worked example: one payment, charged twice",
      before: [
        {
          kind: "text",
          markdown:
            "Here is a log from a different spec. An app asks a payment service to charge a card, gets no reply in time and asks again. The service is supposed to charge once.",
        },
        {
          kind: "code",
          title: "run.ndjson",
          code: WORKED_EXAMPLE_LOG,
          lang: "json",
          numbered: true,
          violated: [{ line: DIVERGED.line, note: `${DIFF.variable}: expected ${DIFF.expected}, observed ${DIFF.observed}` }],
        },
        {
          kind: "text",
          markdown:
            "The machine reads that log one line at a time.",
        },
      ],
      figure: "oracle",
      fig: "Fig 1",
      steps: true,
      after: [
        {
          kind: "text",
          markdown: `On the command line that is exit code ${DIVERGENCE_CODE}, with line ${DIVERGED.line} named in the message.`,
        },
      ],
    },
  ],
};
