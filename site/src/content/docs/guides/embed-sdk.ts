import { FACTS } from "../facts.ts";
import { defineDoc, md, table } from "../support.ts";

export const embedSdk = defineDoc({
  quadrant: "guides",
  slug: "embed-sdk",
  title: "Embed libtiger_tla as an online DST oracle",
  description:
    "Embed libtiger_tla in Zig, C11, C++17, Rust, Go, or zero-import WebAssembly to validate deterministic simulation traces online with TraceSession.",
  directAnswer:
    "Embed libtiger_tla in Zig, C11, C++17, Rust, Go, or zero-import WebAssembly to prepare a multi-module TLA+ spec once and validate execution traces in-process. Push live simulator states step-by-step through TraceSession with zero retained RSS growth, or batch-validate NDJSON traces under explicit state limits, byte caps, and cross-thread cancellation without spawning a subprocess.",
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
    "@tiger-tla/core",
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
zig build dst-demo         # live 1,000-seed online TraceSession simulator + fault-injection demo
zig build test-embed       # Zig, C11 static/shared, C++17, POSIX host-safety, and DST smoke tests
\`\`\`

${table(
  ["Host language", "Entry point", "Transport"],
  [
    ["Zig", "`@import(\"tiger_tla\")`", "Native Zig package (`build.zig.zon`)"],
    ["C11 / Rust / Go", "`include/tiger_tla.h` + `libtiger_tla.{a,so,dylib}`", "Versioned C ABI v1 (`pkg-config tiger_tla`)"],
    ["C++17", "`include/tiger_tla.hpp`", "Header-only RAII wrapper over C ABI v1"],
    ["Node / Bun / Deno / Browser", "`@tiger-tla/core` (`sdk/js/tiger-tla-core.mjs`)", "Zero-import `wasm32-freestanding` module"],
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
- **Zero retained memory growth:** reusing or closing sessions returns all scratch memory; the bundled 1,000-seed \`dst-demo\` (11,000 pushes) runs in \`100.44 ms\` (\`9.13 µs/push\`, \`109,518 pushes/s\`, median of 3) with \`0 KiB\` retained RSS delta on an 8-vCPU Linux VM.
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
\`@tiger-tla/core\` bundles the minimal \`tiger-tla-core.wasm\` engine (zero WASI or host imports) with typed ESM bindings for Node, Bun, Deno, Cloudflare Workers, and browsers:

\`\`\`js
import { loadTigerTla } from "@tiger-tla/core";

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
      heading: "In-process safety and zero telemetry",
      body: md`
Embedding a model checker inside a long-lived server, test runner, or simulator requires strict host isolation. \`libtiger_tla\` enforces four guarantees:

1. **No ambient I/O or process side effects:** the core library never reads the filesystem, opens sockets, installs signal handlers, writes to \`stdout\`/\`stderr\`, or calls \`exit()\`. Multi-module specs are passed in memory as named source buffers.
2. **Hard resource budgets:** every check and trace call accepts \`max_states\` and \`max_bytes\` caps, returning a typed limit error instead of exhausting host memory.
3. **Cross-thread cancellation:** pass a shared \`Control\` handle to abort a running check cleanly from a watchdog thread or timeout handler.
4. **Zero network code and zero telemetry:** neither \`ttla\` nor \`libtiger_tla\` links any networking or telemetry code, and CI verifies zero unresolved socket symbols via \`nm -u\`. To share a slow run, use the local-only \`--perf-report\` flag documented in the [CLI reference](/docs/reference/cli).
`,
    },
  ],
});
