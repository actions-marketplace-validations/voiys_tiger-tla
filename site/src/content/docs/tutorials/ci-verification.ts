import { FACTS, fmt } from "../../../facts.ts";
import { defineDoc, md } from "../support.ts";

const indent = (text: string, spaces: number): string =>
  text
    .split("\n")
    .map((line) => `${" ".repeat(spaces)}${line}`)
    .join("\n");

/** The action step that installs ttla and checks the spec. `version:` is always set (see FACTS.install.actionVersionInput). */
const CHECK_STEP = indent(fmt.actionSnippet("specs/LostUpdate.tla"), 6);

/** The action step that only installs ttla. */
const INSTALL_STEP = indent(
  [`- uses: ${FACTS.install.actionUses}`, `  with:`, `    version: ${FACTS.install.actionVersionInput}`].join("\n"),
  6,
);

export const ciVerification = defineDoc({
  quadrant: "tutorials",
  slug: "ci-verification",
  title: "Check specs in CI with GitHub Actions",
  description:
    "Add a GitHub Actions job that checks a TLA+ spec on every push, fails on a broken rule, writes a one-line summary from `-json` and reuses work with `--cache`.",
  directAnswer: `Add a workflow that uses the \`${FACTS.install.actionUses}\` action with \`version\`, \`spec\` and \`args\` set. The job fails when ttla exits non-zero, and exit code 12 means a rule was broken. Then switch to \`-json\` to write a one-line job summary, and add \`--cache\` so an unchanged spec returns its stored result.`,
  keywords: ["tutorial", "ci", "github actions", "workflow", "json", "cache", "exit code", "jq", "pull request"],
  order: 2,
  relatedPaths: ["/docs/tutorials/first-spec", "/docs/reference/cli", "/docs/guides/migrate-from-tlc", "/docs/guides/large-state-spaces"],
  sections: [
    {
      heading: "Before you start",
      body: md`
You need a GitHub repository and the two files from [Your first spec](/docs/tutorials/first-spec): the fixed \`LostUpdate.tla\` and \`LostUpdate.cfg\`. The first is a spec, a short file that lists the steps and the rules. The second names the rule to check.

Put them in a \`specs/\` folder at the root of the repository:

\`\`\`text
specs/LostUpdate.tla
specs/LostUpdate.cfg
\`\`\`
`,
    },
    {
      heading: "1. Add the workflow",
      body: md`
Create \`.github/workflows/tla.yml\`:

\`\`\`yaml title=".github/workflows/tla.yml"
name: TLA+
on: [push, pull_request]

jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
${CHECK_STEP}
\`\`\`

The action downloads the release named by \`version\`, checks its SHA-256, and puts \`ttla\` on the \`PATH\`. Then it runs \`ttla\` on \`spec\` with \`args\`. It reads \`specs/LostUpdate.cfg\` because that file sits next to the spec.

Always set \`version\`. The action's own default installs an older release.

Commit and push. In the **Actions** tab the \`check\` job passes. Its log contains:

\`\`\`text
15 states generated, 13 distinct states found, 0 states left on queue.
\`\`\`
`,
    },
    {
      heading: "2. Break it on purpose",
      body: md`
Make the job fail once, to confirm that a broken rule turns it red. On a branch, put the bug back in \`Write(w)\`:

\`\`\`tla
  /\ counter' = local[w] + 1
\`\`\`

Push the branch. The job fails. The log shows the trace, the five states from the start to the one that breaks the rule, and ends with:

\`\`\`text
Error: Process completed with exit code 12.
\`\`\`

The workflow has no pass or fail logic of its own. ttla exits 0 when every rule holds and non-zero otherwise, and GitHub fails a step that exits non-zero. Exit code 12 means a rule that must hold in every state (an invariant) was broken.

Restore the fix before you continue.
`,
    },
    {
      heading: "3. Report with -json",
      body: md`
This step puts the result on the run's summary page. Replace \`steps\` with an install-only use of the action (no \`spec\`) and a run step of your own:

\`\`\`yaml
    steps:
      - uses: actions/checkout@v7
${INSTALL_STEP}
      - name: Check LostUpdate
        run: |
          code=0
          ttla -workers auto -json specs/LostUpdate.tla > result.json || code=$?
          jq -r '"LostUpdate: \(.status), \(.distinct) distinct states, depth \(.depth)"' result.json >> "$GITHUB_STEP_SUMMARY"
          exit "$code"
\`\`\`

\`-json\` prints one JSON object and nothing else. For the fixed spec, \`result.json\` holds:

\`\`\`json
{"status":"ok","generated":15,"distinct":13,"queue":0,"depth":5,"init_generated":1,"init_distinct":1,"outdegree":{"min":0,"avg":1,"p95":2,"max":2}}
\`\`\`

Push. The run's summary page now shows:

\`\`\`text
LostUpdate: ok, 13 distinct states, depth 5
\`\`\`

\`|| code=$?\` and \`exit "$code"\` keep ttla's exit code. The step writes the summary line first and then fails on a violation.

The JSON object does not contain the trace. To keep one from a failed run, add \`-dumpTrace json trace.json\` to the command and upload \`trace.json\` as an artifact.
`,
    },
    {
      heading: "4. Reuse work with --cache",
      body: md`
Add \`--cache\` to the command and keep the cache directory between runs:

\`\`\`yaml
      - uses: actions/cache@v6
        with:
          path: .tgr_cache
          key: tgr-\${{ hashFiles('specs/**') }}
          restore-keys: tgr-
      - name: Check LostUpdate
        run: |
          code=0
          ttla -workers auto -json --cache specs/LostUpdate.tla > result.json || code=$?
          jq -r '"LostUpdate: \(.status), \(.distinct) distinct states, depth \(.depth)"' result.json >> "$GITHUB_STEP_SUMMARY"
          exit "$code"
\`\`\`

Put the \`actions/cache\` step before the check step. Push twice.

On the first push ttla searches the states and writes two files into \`.tgr_cache\`. On the second push nothing in \`specs/\` changed, so ttla returns the stored result without searching. If you later change only an \`INVARIANT\` entry, ttla reuses the stored states and evaluates only that invariant.

On a cache hit the \`outdegree\` numbers in the JSON are all 0. The counts and the verdict are the stored ones from the real search.
`,
    },
    {
      heading: "What you built",
      body: md`
Every push and pull request now checks the spec. A broken rule fails the job, and the summary page shows the verdict and the state count.

Next steps:

- Check several specs: repeat the run step, or loop over \`specs/*.tla\` in one step.
- Look up every field of the JSON object and every exit code: [CLI reference](/docs/reference/cli).
- Replace an existing TLC job: [Migrate from Java TLC](/docs/guides/migrate-from-tlc).
- Speed up a check that takes minutes: [Check large state spaces](/docs/guides/large-state-spaces).
`,
    },
  ],
});
