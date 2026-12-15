import { FACTS, fmt } from "../../../facts.ts";
import { defineDoc, md, table } from "../support.ts";

const SDK = FACTS.sdk.npmPackage;

/** Which release archives hold the library: the Downloads page's sentence (src/facts.ts), so the two never differ. */
const ARCHIVES = fmt.channel("native-sdk").note;
if (ARCHIVES === undefined) throw new Error("[docs/embed-sdk] the native-sdk channel in src/facts.ts has no note saying which archives hold the library");

/**
 * Sources: docs/EMBEDDING.md (safety contract, concurrency), include/tiger_tla.hpp
 * (the C++ calls below are its real signatures), sdk/js/tiger-tla-core.d.ts, and
 * a run of the JavaScript example against the published package at
 * FACTS.version. The sample spec needs `EXTENDS Naturals`:
 * without it `prepare` rejects the module ("Operator + is not defined").
 */
export const embedSdk = defineDoc({
  quadrant: "guides",
  slug: "embed-sdk",
  title: "Embed ttla in a test or simulator",
  description: `Call the checker from ${fmt.sdkLanguages()}: prepare a spec once, then check each step of a test or simulator run with \`TraceSession\`.`,
  directAnswer: `Link \`libtiger_tla\` from ${fmt.sdkLanguages()}; Rust and Go work through the C ABI. Prepare a spec, open a \`TraceSession\`, and call \`push\` with the observed state after each step of a test or simulator. \`push\` reports the first step the spec does not allow. Calls take a state limit, a byte limit and a cancel handle.`,
  keywords: [
    "libtiger_tla",
    "embedding",
    "dst",
    "deterministic simulation",
    "trace session",
    "c abi",
    "c++17",
    "zig",
    "wasm",
    SDK,
  ],
  order: 6,
  relatedPaths: [
    "/docs/guides/trace-conformance",
    "/docs/reference/wasm-api",
    "/docs/reference/cli",
    "/docs/explanation/benchmarks",
    "/docs/explanation/limits",
  ],
  sections: [
    {
      heading: "Build or download the SDK",
      body: md`
\`libtiger_tla\` is the checker as a library. Use it when a test or a simulator must check many runs in one process. For a log file on disk, the command line is enough: see [Check a real execution against a spec](/docs/guides/trace-conformance).

${ARCHIVES} The static library is \`libtiger_tla.a\` (\`tiger_tla.lib\` on Windows), next to the headers \`tiger_tla.h\` and \`tiger_tla.hpp\` and, on macOS and Linux, \`tiger_tla.pc\`. The macOS archive also has the shared library, and the shared Linux builds are in the two \`-sdk-…-linux-gnu\` archives. For JavaScript and TypeScript, install the WebAssembly package (Node ${FACTS.sdk.nodeMin} or later):

\`\`\`sh
${FACTS.install.npmSdk}
\`\`\`

To build every SDK artifact from source you need Zig ${FACTS.zig}:

\`\`\`sh
zig build sdk sdk-shared   # libtiger_tla.{a,so,dylib}, tiger_tla.{h,hpp}, tiger_tla.pc
zig build wasm-core        # tiger-tla-core.wasm and tiger-tla-core.{mjs,d.ts}
zig build dst-demo         # a simulator that checks 1,000 seeds with TraceSession
zig build test-embed       # Zig, C11, C++17 and host-safety tests
\`\`\`

${table(
  ["Host language", "Entry point", "How it links"],
  [
    ["Zig", "`@import(\"tiger_tla\")`", "Zig package (`build.zig.zon`)"],
    ["C11", "`include/tiger_tla.h` and `libtiger_tla.{a,so,dylib}`", `C ABI v${FACTS.sdk.cAbiVersion} (\`pkg-config tiger_tla\`)`],
    ["C++17", "`include/tiger_tla.hpp`", `Header-only wrapper over C ABI v${FACTS.sdk.cAbiVersion}`],
    ["JavaScript (WebAssembly)", `\`${SDK}\``, "A `wasm32-freestanding` module with no imports"],
    ["Rust, Go", "`include/tiger_tla.h` through `bindgen` or `cgo`", "No shipped bindings. The repository docs have recipes."],
  ],
)}
`,
    },
    {
      heading: "Online TraceSession for deterministic simulation",
      body: md`
A deterministic simulation test runs your system under many seeds and replays any of them exactly. \`TraceSession\` checks such a run against a spec while it happens. A spec is a short file that lists the steps and the rules. A state is one snapshot of every variable in it.

The order of work:

1. **Prepare once.** \`prepare\` parses the spec and its \`.cfg\` and returns a model. The spec may span several modules. You pass each one in memory, by name.
2. **Open a session.** \`startTraceSession\` (\`start_trace_session\` in C++) returns a session. It holds the model until you close it.
3. **Push each step.** After every simulator step, call \`push\` with the observed state as JSON. Leave out the variables you cannot observe.
4. **Stop on a divergence.** \`push\` returns \`status\` \`"ok"\` while the spec allows the run. On the first step it does not allow, \`status\` is \`"diverged"\`. The result then carries the \`step\`, the \`diffs\` (variable, expected, observed) and the \`candidate_actions\` the spec allowed. Print the seed and stop.
5. **Reuse the session.** Call \`reset\` before the next seed. After a divergence, \`finish\` returns an error until you call \`reset\`.

\`push\` also checks each \`INVARIANT\` entry, a rule that must hold in every state.

A model takes one call at a time, and a live session holds its model. To check seeds on several threads, prepare one model per thread.

The cost of one \`push\`, with the machine it was measured on, is in [Benchmarks and methodology](/docs/explanation/benchmarks#embedded-trace-validation-cost).
`,
    },
    {
      heading: "C11 and C++17 RAII handles",
      body: md`
Link with \`pkg-config --cflags --libs tiger_tla\`. In C++17, include \`tiger_tla.hpp\`. Its \`Model\`, \`TraceSession\` and \`Result\` types free their handles when they go out of scope.

\`\`\`cpp
#include <tiger_tla.hpp>
#include <cstdio>

int main() {
  tiger_tla::Workspace ws{
      {"Counter",
       "---- MODULE Counter ----\n"
       "EXTENDS Naturals\n"
       "VARIABLE x\n"
       "Init == x = 0\n"
       "Next == x' = x + 1\n"
       "Safe == x <= 3\n"
       "====\n"},
      "INIT Init\nNEXT Next\nINVARIANT Safe\n"};

  tiger_tla::Model model;
  tiger_tla::Result diag;
  if (tiger_tla::Model::prepare(ws, model, &diag) != TIGER_TLA_V1_OK) {
    std::fprintf(stderr, "%.*s\n", (int)diag.json().size(), diag.json().data());
    return 1;
  }

  tiger_tla::TraceSession session;
  if (model.start_trace_session(session) != TIGER_TLA_V1_OK) return 1;

  tiger_tla::Result step;
  session.push("{\"x\": 0}", step);
  session.push("{\"x\": 1}", step);
  std::printf("%.*s\n", (int)step.json().size(), step.json().data());

  tiger_tla::Result summary;
  session.finish(summary);
  return 0;
}
\`\`\`

Every call returns a status code, and \`TIGER_TLA_V1_OK\` means it ran. The verdict is in the result: \`Result::json()\` returns the same JSON object the JavaScript \`push\` returns.

The C functions carry the same names with a \`_v1\` suffix: \`tiger_tla_prepare_v1\`, \`tiger_tla_session_create_v1\`, \`tiger_tla_session_push_v1\`, \`tiger_tla_session_finish_v1\`, \`tiger_tla_session_reset_v1\` and \`tiger_tla_session_free_v1\`. Every struct you pass has a \`struct_size\` field. A header and a library that disagree on it return an error code. Rust (\`bindgen\`) and Go (\`cgo\`) bind to the same symbols.
`,
    },
    {
      heading: "Zero-import WebAssembly and JavaScript SDK",
      body: md`
\`${SDK}\` contains \`tiger-tla-core.wasm\` and typed ESM bindings. The module imports nothing from its host. The package requires Node ${FACTS.sdk.nodeMin} or later, and its README also lists Bun, Deno, Cloudflare Workers and browsers.

\`\`\`js
import { loadTigerTla } from "${SDK}";

const ttla = await loadTigerTla();
const model = ttla.prepare({
  root: {
    name: "Counter",
    source: [
      "---- MODULE Counter ----",
      "EXTENDS Naturals",
      "VARIABLE x",
      "Init == x = 0",
      "Next == x' = x + 1",
      "Safe == x <= 3",
      "====",
    ].join("\n"),
  },
  config: "INIT Init\nNEXT Next\nINVARIANT Safe\n",
});

const session = model.startTraceSession();
const step0 = session.push({ x: 0 });
const step1 = session.push({ x: 1 });
const done = session.finish();
session.close();
model.close();
\`\`\`

\`step0.status\` and \`step1.status\` are \`"ok"\`. Pushing \`{ x: 5 }\` next would return \`"diverged"\`, because the spec allows only \`x = 2\` after \`x = 1\`.

To pass more modules, add \`modules: [{ name, source }]\` beside \`root\`. To load the module yourself, pass a \`Uint8Array\`, \`ArrayBuffer\`, \`URL\` or \`Response\` to \`loadTigerTla\`.

This is not the module the playground runs. That one is \`tiger-tla.wasm\`, documented in the [WASM API reference](/docs/reference/wasm-api).
`,
    },
    {
      heading: "In-process safety",
      body: md`
The library runs inside your process. What it does and does not do there:

- **No I/O.** It reads no files, writes nothing to \`stdout\` or \`stderr\`, and leaves your signal handlers alone.
- **Limits.** Every check and trace call accepts \`max_states\` and \`max_bytes\`. A call that reaches one stops with status \`state_limit\` or \`memory_limit\`. The model stays usable.
- **Cancellation.** Pass a \`Control\` handle to a call and cancel it from another thread. The call stops with status \`cancelled\`.
- **A bug in the checker can abort your process.** For a spec you do not trust, run the check in a subprocess or a dedicated WebAssembly worker.
- **Smaller engine by default.** The default SDK build leaves out the JIT, worker threads and the Metal GPU code. Build with \`-Dsdk-profile=native\` to include them.

[What ttla does not do](/docs/explanation/limits) lists the other limits.
`,
    },
  ],
});
