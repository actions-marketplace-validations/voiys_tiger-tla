# tiger-tla

![A state graph torn open by a counterexample path](assets/state-space-rupture.webp)

[![CI](https://github.com/voiys/tiger-tla/actions/workflows/ci.yml/badge.svg)](https://github.com/voiys/tiger-tla/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/voiys/tiger-tla)](https://github.com/voiys/tiger-tla/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-black.svg)](LICENSE)
[![WASM Playground](https://img.shields.io/badge/try%20live-WASM%20playground-e8320a.svg)](https://tiger-tla.dev/playground)

Run your existing [TLA+](https://lamport.azurewebsites.net/tla/tla.html) and PlusCal specs without Java. `ttla` is a fast, single-binary drop-in for `tla2tools.jar` that keeps TLC's flags, exit codes, and state counts, so it fits directly into your scripts, CI, and editor.

[Website & interactive course](https://tiger-tla.dev/) · [Try in the browser](https://tiger-tla.dev/playground) · [Docs](https://tiger-tla.dev/docs) · [Benchmarks](BENCHMARKS.md) · [TLA+ Foundation FuzzTLA](https://github.com/tlaplus/model-checker-hardening/blob/main/generic/ttla.toml)

![Java TLC and tiger-tla checking the same spec in a terminal](assets/java-vs-tiger-tla.gif)

*Java TLC on the left, `ttla` on the right, checking `MCLamportMutex` on the exact same state space. Recording script: [`assets/java-vs-tiger-tla.tape`](assets/java-vs-tiger-tla.tape).*

## Why use `ttla`

- **Fast from cold start.** One native binary for macOS, Linux, and Windows, plus a browser playground. Starts right away and uses a fraction of Java TLC's time and memory. See [BENCHMARKS.md](BENCHMARKS.md) for controlled comparisons.
- **Drop-in TLC compatibility.** Reads your existing `.tla` and `.cfg` files, PlusCal algorithms, standard and community modules, liveness properties, and symmetry sets. Even accepts `java -cp tla2tools.jar tlc2.TLC ...` commands unchanged.
- **Readable counterexamples.** Pass `--diff-trace` to print only what changed at each step, or export traces to JSON, Mermaid, SVG, or ITF.
- **Built for larger specs.** Cache results across invariant edits (`--cache`), spill big state spaces to disk with resumable checkpoints, run safety checks on Apple Silicon GPUs (`--gpu`), or prove invariants symbolically (`--prove`).
- **Works with editors and coding agents.** Ships with an LSP server (`ttla lsp`), a time-travel debugger (`ttla debug`), a static typechecker (`ttla typecheck`), an MCP server (`ttla mcp`), mutation testing (`ttla mutate`), and trace validation (`--trace`).

## Install

Prebuilt binaries with SHA-256 checksums are on [GitHub Releases](https://github.com/voiys/tiger-tla/releases/latest).

```sh
# macOS & Linux
curl -fsSL https://raw.githubusercontent.com/voiys/tiger-tla/main/install.sh | sh
```

```powershell
# Windows (PowerShell)
irm https://raw.githubusercontent.com/voiys/tiger-tla/main/install.ps1 | iex
```

```sh
# Homebrew
brew install voiys/tap/tiger-tla

# npx (zero-dependency, SHA-256 verified binary launcher)
npx tiger-tla -workers auto Spec.tla

# Nix
nix run github:voiys/tiger-tla -- -workers auto Spec.tla

# JS / TS zero-import WebAssembly SDK
npm i @tiger-tla/core

# Coding agent skill (Claude Code, Cursor, Codex, OpenCode, etc. via skills.sh)
npx skills add voiys/tiger-tla
```

The command is `ttla` (installers also link `tiger-tla` as an alias).

## Quickstart

```sh
# Check a spec on all cores (reads Spec.cfg automatically)
ttla -workers auto Spec.tla

# Print only the variables that changed at each step of a counterexample
ttla --diff-trace Spec.tla

# Reuse previous search work when editing invariants
ttla --cache Spec.tla

# Validate a real service log against your spec
ttla --trace trace.ndjson Spec.tla

# Prove an invariant symbolically, or run safety checks on an Apple Silicon GPU
ttla --prove Spec.tla
ttla --gpu Spec.tla

# Drop straight into an existing Java TLC command
ttla java -cp tla2tools.jar tlc2.TLC -workers auto Spec.tla
```

### Diff-only counterexamples

With `--diff-trace`, every step after the initial state shows only what changed:

```text
Error: Invariant NoLostUpdate is violated.
State 1: <Initial predicate>
/\ counter = 0
/\ pc = [w1 |-> "read", w2 |-> "read"]
/\ local = [w1 |-> 0, w2 |-> 0]

State 2: <Read("w1") line 12 of module LostUpdate>
pc = [w1 |-> "write", w2 |-> "read"]

State 3: <Read("w2") line 12 of module LostUpdate>
pc = [w1 |-> "write", w2 |-> "write"]

State 4: <Write("w1") line 18 of module LostUpdate>
/\ counter = 1
/\ pc = [w1 |-> "done", w2 |-> "write"]

State 5: <Write("w2") line 18 of module LostUpdate>
pc = [w1 |-> "done", w2 |-> "done"]
```

### GitHub Actions

```yaml
- uses: voiys/tiger-tla@v0.12.1
  with:
    spec: specs/MyProtocol.tla
    args: -workers auto --diff-trace
```

## Correctness, privacy, and benchmarks

- **Independent TLA⁺ Arena & FuzzTLA:** On the independent [TLA⁺ Arena](https://tlaplus-arena.julin.ai/checkers/ttla/index.html) (`2026-12-14` snapshot, measured at `ttla v0.11.0`), `ttla` used the **lowest total CPU time of the six timed checkers (`83.7 s` across 154 shared `tlaplus/Examples` models vs `2,379.1 s` for TLC; `25 MB` median peak RAM, tied with Manyan and everystate; `158/158` recorded results)**. It runs in the TLA+ Foundation's [FuzzTLA](https://github.com/tlaplus/model-checker-hardening/blob/main/generic/ttla.toml) differential-testing harness, where all 10 findings filed against `ttla` (`ttla-001`–`ttla-010`) are closed as of `v0.12.1` ([PR #542](https://github.com/tlaplus/model-checker-hardening/pull/542), [PR #547](https://github.com/tlaplus/model-checker-hardening/pull/547)). Native release binaries keep `ReleaseSafe` runtime assertions enabled (WASM defaults to `ReleaseSmall` for bundle size; pass `-Dwasm-optimize=safe` to keep assertions in WASM).
- **Zero telemetry, no outbound network calls:** `ttla` never phones home or initiates outbound connections; the only socket code in the CLI binary is `ttla debug`'s loopback DAP listener (`127.0.0.1:4712`, or `--stdio`). `libtiger_tla` (C/C++/Zig) and the WebAssembly builds (`@tiger-tla/core`) link zero network symbols/imports (`WebAssembly.Module.imports === []`). To report a slow spec without leaking source code, pass `--perf-report` to print a local-only sanitized summary and a pre-filled GitHub issue URL.

Full same-machine CPU, AOT, GPU, embedded DST, and symbolic comparisons live in [BENCHMARKS.md](BENCHMARKS.md).

## Embed as a library (`libtiger_tla`)

Use `libtiger_tla` directly inside Zig, C11, C++17 (`tiger_tla.hpp`), via C ABI FFI from Rust/Go, or as zero-import WebAssembly (`@tiger-tla/core`) when you want to prepare a multi-module spec once and validate execution traces in-process — either in batches (`43 µs/trace` native Zig, `0 KiB` retained RSS growth across 10,000 traces) or online step-by-step via `TraceSession` (`9.13 µs/push` / `109.5k pushes/s` native Zig in `dst-demo`, `~21 µs/push` in Node WASM, `0 KiB` RSS delta across 11,000 simulator steps), with enforced `max_states`, `max_bytes`, and cross-thread `Control` cancellation.

```sh
zig build sdk sdk-shared   # libtiger_tla.{a,so,dylib}, tiger_tla.{h,hpp}, tiger_tla.pc
zig build wasm-core        # minimal zero-import tiger-tla-core.wasm + tiger-tla-core.{mjs,d.ts}
zig build dst-demo         # live 2,000-seed online TraceSession simulator + fault-injection demo
zig build test-embed       # Zig, C11 static/shared, C++17, POSIX host-safety, and DST smoke tests
```

See [docs/EMBEDDING.md](docs/EMBEDDING.md) for Zig package usage, versioned C ABI v1 & C++17 RAII handles, JS/TS WASM SDK, Rust/Go FFI recipes, and the in-process safety contract.

## Build from source

Requires Zig 0.17.1:

```sh
git clone https://github.com/voiys/tiger-tla.git
cd tiger-tla
zig build -Doptimize=safe
./zig-out/bin/ttla -workers auto Spec.tla
```

## License

MIT. See [LICENSE](LICENSE).
