import { CLAIMS, FACTS, fmt } from "../../../facts.ts";
import { defineDoc, md, table } from "../support.ts";

const T = FACTS.traceSession;
const SDK = FACTS.sdk.npmPackage;

export const embedSdk = defineDoc({
  quadrant: "guides",
  slug: "embed-sdk",
  title: "Embed libtiger_tla as an online DST oracle",
  description: `Embed libtiger_tla from ${fmt.sdkLanguages()} to validate deterministic simulation traces online with TraceSession.`,
  directAnswer: `Embed libtiger_tla from ${fmt.sdkLanguages()}; Rust and Go work through the C ABI. Prepare a multi-module TLA+ spec once, then validate execution traces in the same process. Push simulator states one at a time through TraceSession, or check whole NDJSON traces in batches, with state limits, byte caps and cross-thread cancellation.`,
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
  ],
  sections: [
    {
      heading: "Build or download the SDK",
      body: md`
Prebuilt macOS and Linux release archives bundle the native CLI alongside \`libtiger_tla\` (\`.a\` and \`.dylib\`/\`.so\`), \`tiger_tla.h\`, \`tiger_tla.hpp\`, and \`tiger_tla.pc\`. For JavaScript and TypeScript runtimes, install the zero-import WebAssembly package:

\`\`\`sh
${FACTS.install.npmSdk}
\`\`\`

To build every SDK artifact from source (Zig ${FACTS.zig}):

\`\`\`sh
zig build sdk sdk-shared   # libtiger_tla.{a,so,dylib}, tiger_tla.{h,hpp}, tiger_tla.pc
zig build wasm-core        # minimal zero-import tiger-tla-core.wasm + tiger-tla-core.{mjs,d.ts}
zig build dst-demo         # online TraceSession simulator (1,000 seeds by default) + fault-injection demo
zig build test-embed       # Zig, C11 static/shared, C++17, POSIX host-safety, and DST smoke tests
\`\`\`

${table(
  ["Host language", "Entry point", "Transport"],
  [
    ["Zig", "`@import(\"tiger_tla\")`", "Native Zig package (`build.zig.zon`)"],
    ["C11", "`include/tiger_tla.h` + `libtiger_tla.{a,so,dylib}`", `Versioned C ABI v${FACTS.sdk.cAbiVersion} (\`pkg-config tiger_tla\`)`],
    ["C++17", "`include/tiger_tla.hpp`", `Header-only RAII wrapper over C ABI v${FACTS.sdk.cAbiVersion}`],
    ["JavaScript (WebAssembly)", `\`${SDK}\` (\`sdk/js/tiger-tla-core.mjs\`)`, "Zero-import `wasm32-freestanding` module"],
    ["Rust, Go", "`include/tiger_tla.h` through `bindgen` or `cgo`", "FFI recipes in the repository docs, not shipped bindings"],
  ],
)}
`,
    },
    {
      heading: "Online TraceSession for deterministic simulation",
      body: md`
Deterministic simulation tests (DST) execute thousands of seeds per second. Spawning a CLI subprocess per seed or writing gigabytes of NDJSON files to disk quickly bottlenecks the test harness.

With \`libtiger_tla\`, you call \`prepare\` once to parse and lower your multi-module spec into an immutable \`PreparedModel\`, then open a \`TraceSession\` per simulation seed. Every simulator tick pushes a state directly into the session, checking invariants and transition legality online and failing on the exact divergent tick:

- **Prepare once, reuse everywhere:** a single \`PreparedModel\` can validate thousands of concurrent or sequential seeds without reparsing.
- **No retained memory growth in the demo:** reusing or closing sessions returns their scratch memory. The bundled \`dst-demo\` pushes ${fmt.count(T.pushes)} states in ${T.wallMs} ms (${fmt.traceSessionPush()}, ${fmt.count(T.pushesPerSecond)} pushes/s, median of 3) with ${T.rssDeltaKiB} KiB RSS growth. Conditions: ${T.conditions}; a self-reported run of the native Zig API. The WebAssembly SDK costs more per push.
- **Early divergence detection:** the moment an injected bug or schedule violates \`Next\` or an \`INVARIANT\`, \`push\` returns the divergent step, candidate actions, and variable diffs immediately so the simulator can halt and print the seed.

For batch replay of recorded NDJSON logs from production or integration tests, see [Check a real execution against a spec](/docs/guides/trace-conformance).
`,
    },
    {
      heading: "C11 and C++17 RAII handles",
      body: md`
Link against \`libtiger_tla\` with \`pkg-config --cflags --libs tiger_tla\`, or include the header-only C++17 RAII wrapper \`tiger_tla.hpp\`:

\`\`\`cpp
#include <tiger_tla.hpp>

int main() {
  tiger_tla::Model model = tiger_tla::Model::prepare(
      "Counter",
      "---- MODULE Counter ----\n"
      "VARIABLE x\n"
      "Init == x = 0\n"
      "Next == x' = x + 1\n"
      "Safe == x <= 3\n"
      "====\n",
      "INIT Init\nNEXT Next\nINVARIANT Safe\n");

  auto session = model.start_trace_session();
  auto r1 = session.push("{\"x\": 0}");
  auto r2 = session.push("{\"x\": 1}");
  auto summary = session.finish();
  return (r1.ok() && r2.ok() && summary.states_matched == 2) ? 0 : 1;
}
\`\`\`

Every C ABI struct carries an explicit \`struct_size\` and \`abi_version\`, so headers and shared libraries reject mismatches cleanly instead of corrupting memory. Rust (\`bindgen\` / \`cc\`) and Go (\`cgo\`) bind to the same \`tiger_tla.h\` symbols.
`,
    },
    {
      heading: "Zero-import WebAssembly and JavaScript SDK",
      body: md`
\`${SDK}\` bundles the minimal \`tiger-tla-core.wasm\` engine (zero WASI or host imports) with typed ESM bindings for Node, Bun, Deno, Cloudflare Workers, and browsers:

\`\`\`js
import { loadTigerTla } from "${SDK}";

const ttla = await loadTigerTla();
const model = ttla.prepare({
  root: {
    name: "Counter",
    source: [
      "---- MODULE Counter ----",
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

You can also pass explicit \`Uint8Array\`, \`ArrayBuffer\`, \`URL\`, or \`Response\` bytes to \`loadTigerTla(source)\` when running inside edge workers or browser bundlers. See the [WASM API reference](/docs/reference/wasm-api) for the browser playground exports.
`,
    },
    {
      heading: "In-process safety and privacy",
      body: md`
Embedding a model checker inside a long-lived server, test runner, or simulator needs host isolation. \`libtiger_tla\` gives three guarantees and has one limit:

1. **No ambient I/O or process side effects:** the core library never reads the filesystem, opens sockets, installs signal handlers, writes to \`stdout\`/\`stderr\`, or calls \`exit()\`. Multi-module specs are passed in memory as named source buffers.
2. **Hard resource budgets:** every check and trace call accepts \`max_states\` and \`max_bytes\` caps, returning a typed limit error instead of exhausting host memory.
3. **Cross-thread cancellation:** pass a shared \`Control\` handle to abort a running check cleanly from a watchdog thread or timeout handler.
4. **Limit: engine bugs abort the host.** An internal engine bug can still abort the process. Isolate untrusted specs in a subprocess or a dedicated WebAssembly Worker.

${CLAIMS.privacyDetail} To share a slow run, use the local-only \`--perf-report\` flag documented in the [CLI reference](/docs/reference/cli).
`,
    },
  ],
});
