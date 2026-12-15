import { FACTS, fmt } from "../../../facts.ts";
import { defineDoc, md, table } from "../support.ts";

export const migrateFromTlc = defineDoc({
  quadrant: "guides",
  slug: "migrate-from-tlc",
  title: "Migrate from Java TLC",
  description:
    "Replace java -cp tla2tools.jar tlc2.TLC with ttla: swap the command, or keep a script unchanged through the java shim, and change the TLC options that differ.",
  directAnswer:
    "Replace `java -cp tla2tools.jar tlc2.TLC` with `ttla` and keep your `.tla` files, `.cfg` files and exit-code checks. Most TLC options are accepted as written. For a script you cannot edit, put `ttla` in front of the old command, or install the binary under the name `java`. An option ttla does not know stops the run with exit code 1.",
  keywords: ["migrate", "java", "tlc", "tla2tools.jar", "tlc2.TLC", "shim", "drop-in", "classpath", "difftrace", "toolbox"],
  order: 1,
  relatedPaths: ["/docs/reference/cli", "/docs/tutorials/ci-verification", "/docs/guides/pluscal", "/docs/explanation/limits", "/docs/explanation/benchmarks"],
  sections: [
    {
      heading: "Swap the command",
      body: md`
TLC is the Java model checker most TLA+ users run. ttla reads the same two files: the spec (the \`.tla\` file that lists the steps and the rules) and its \`.cfg\`. Remove the JVM part of the command line and keep the rest.

\`\`\`sh
# before
java -XX:+UseParallelGC -cp tla2tools.jar tlc2.TLC -workers auto -config MC.cfg Spec.tla

# after
ttla -workers auto -config MC.cfg Spec.tla
\`\`\`

JVM tuning flags (\`-Xmx\`, \`-XX:...\`) have no counterpart. Delete them.

Like TLC, ttla uses one worker unless you pass \`-workers\`. Keep \`-workers auto\` to use every core.
`,
    },
    {
      heading: "Keep scripts you cannot edit",
      body: md`
When the command line lives in a Makefile, an editor plugin or a third-party tool, use the shim.

**Prefix the old command with \`ttla\`:**

\`\`\`sh
ttla java -XX:+UseParallelGC -cp tla2tools.jar tlc2.TLC -workers auto Spec.tla
\`\`\`

**Or install the binary under the name \`java\`**, ahead of the real one on \`PATH\`:

\`\`\`sh
mkdir -p ~/.local/tlc-shim
ln -s "$(command -v ttla)" ~/.local/tlc-shim/java
PATH="$HOME/.local/tlc-shim:$PATH" make check
\`\`\`

In both forms the shim skips JVM options and the value after \`-cp\`, \`-classpath\` or \`--class-path\`. It then runs everything after \`tlc2.TLC\` as a normal check. \`tla2tools.jar\` does not need to exist.

The shim handles the main class \`tlc2.TLC\` and no other:

${table(
  ["Old command", "Result", "Use instead"],
  [
    ["`java -cp tla2tools.jar tlc2.TLC ...`", "runs the check", ""],
    ["`java -jar tla2tools.jar ...`", "exit 1, `unsupported main class`", "`ttla ...`"],
    ["`java -cp tla2tools.jar pcal.trans Spec.tla`", "exit 1, `unsupported main class pcal.trans`", "`ttla pcal Spec.tla`"],
    ["`java -cp tla2tools.jar tla2sany.SANY Spec.tla`", "exit 1, `unsupported main class tla2sany.SANY`", "`ttla Spec.tla` (parse errors exit 150)"],
  ],
)}

> [!WARNING]
> A \`java\` symlink on \`PATH\` shadows the real JVM for every program started from that shell. Scope it to one command, as in the \`PATH=... make check\` line.
`,
    },
    {
      heading: "Change the options that differ",
      body: md`
An option ttla does not know stops the run with exit code 1 and \`Error: unsupported option ...\`. No option is skipped silently. Change these:

${table(
  ["TLC option", "What to do"],
  [
    ["`-modelcheck`", "Delete it. Exhaustive checking is the default."],
    ["`-generateSpecTE`, `-noTE`, `-teSpecOutDir DIR`", "Delete them. ttla generates no trace-explorer spec. `-noGenerateSpecTE` is accepted."],
    ["`-postCondition Op`", "Move it into the `.cfg` as `POSTCONDITION Op`."],
    ["`-userFile FILE`, `-debug`, `-debugger`", "Delete them. ttla has its own debugger, `ttla debug`."],
  ],
)}

Accepted with no effect, so they can stay: \`-cleanup\`, \`-noGenerateSpecTE\`, \`-gzip\`, \`-view\`, \`-maxSetSize N\`, \`-fp N\`, \`-fpbits N\`, \`-coverage N\`, \`-lncheck S\`.

Accepted with their TLC meaning: \`-config\`, \`-workers\`, \`-deadlock\`, \`-simulate\`, \`-depth\`, \`-seed\`, \`-aril\`, \`-dfid\`, \`-dump\`, \`-dumpTrace\`, \`-difftrace\` (same as \`--diff-trace\`), \`-tool\`, \`-terse\`, \`-nowarning\`, \`-continue\`, \`-metadir\`, \`-checkpoint\`, \`-recover\`, \`-fpmem\`.

\`-dumpTrace FORMAT FILE\` writes the trace, the list of steps from the start to the state that breaks the rule. FORMAT is \`json\` (TLC's JSON shape), \`tla\`, \`cbor\`, \`dot\`, \`tlcaction\` or \`tlc\`. The \`-json\` result object carries no trace, so keep \`-dumpTrace json FILE\` when a script reads it.
`,
    },
    {
      heading: "Drop the extra jars",
      body: md`
If the classpath also carried \`CommunityModules-deps.jar\` or the TLAPS library, remove them. The CommunityModules and the \`TLAPS\` module are built into the binary and resolve from \`EXTENDS\` with no path set. ttla does not check TLAPS proofs.

For your own shared modules, pass the directory the way TLC takes it:

\`\`\`sh
ttla -DTLA-Library=./modules:./vendor Spec.tla
\`\`\`

The \`TLA_LIBRARY\` environment variable works too. Separate directories with \`:\` (\`;\` on Windows).
`,
    },
    {
      heading: "Update CI",
      body: md`
Replace the Java setup and the jar download with the action:

\`\`\`yaml
# before
- uses: actions/setup-java@v6
  with: { distribution: temurin, java-version: 21 }
- run: curl -fsSLO https://github.com/tlaplus/tlaplus/releases/latest/download/tla2tools.jar
- run: java -cp tla2tools.jar tlc2.TLC -workers auto specs/Spec.tla

# after
${fmt.actionSnippet("specs/Spec.tla", "-workers auto")}
\`\`\`

Always set \`version\`. The action's own default installs an older release.

Steps that branch on TLC's exit status need no change: 0, 10, 11, 12, 13, 150, 151 and 255 mean the same thing. [Verify specs in CI](/docs/tutorials/ci-verification) builds the whole workflow.
`,
    },
    {
      heading: "Confirm the result matches",
      body: md`
Run one spec with both tools and compare the summary line. The verdict and the distinct-state count must match:

\`\`\`text
41554 states generated, 6561 distinct states found, 0 states left on queue.
\`\`\`

If they differ, that is a bug in one of the two. Report it in the [issue tracker](${FACTS.repo.issuesUrl}). [Benchmarks and methodology](/docs/explanation/benchmarks#independent-tla-arena-run) has the measured agreement with TLC, including the cases where ttla crashed.

Tools that parse TLC's output keep working. The text format is TLC's, and the banner starts with \`TLC2 Version 2.19\`. \`-tool\` adds the \`@!@!@STARTMSG\` and \`@!@!@ENDMSG\` framing that the Toolbox and editor extensions read.

ttla has two ways of storing states, called tiers. To check them against each other, run both and let ttla report any disagreement:

\`\`\`sh
ttla --tier compare Spec.tla
\`\`\`

[What ttla does not do](/docs/explanation/limits#tlc-features-it-leaves-out) lists the TLC features ttla leaves out.
`,
    },
  ],
});
