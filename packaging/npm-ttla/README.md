# `ttla` (`tiger-tla`)

Drop-in, JVM-free **TLA+ and PlusCal model checker** written in Zig — `#1` CPU speed on [TLA⁺ Arena](https://tlaplus-arena.julin.ai/checkers/ttla/index.html) (`83.7 s` across 154 shared `tlaplus/Examples` models, `25 MB` median RAM, `158/158` results), `0` open FuzzTLA findings, and **0 telemetry / 0 network calls** inside the checker binary.

## Quick start

```sh
npx ttla -workers auto Spec.tla
```

Run as an MCP server (`stdio`):

```sh
npx ttla mcp
```

Or install globally:

```sh
npm install -g ttla
ttla --version
ttla -workers auto Spec.tla
```

## Security & Supply-Chain Hygiene

- **Zero `postinstall` scripts** and **zero npm dependencies**.
- On first run, fetches the official release binary for your platform from GitHub Releases and verifies its **pinned SHA-256 digest** before executing.
- The `ttla` binary itself contains **0 network symbols** and **0 telemetry**.

## Need the in-process JS/TS/WASM SDK instead?

Use [`@tiger-tla/core`](https://www.npmjs.com/package/@tiger-tla/core) (zero-import WASM + online `TraceSession` DST oracle).
