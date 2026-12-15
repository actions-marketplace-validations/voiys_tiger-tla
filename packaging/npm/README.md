# `tiger-tla` (`ttla`)

Drop-in, JVM-free **TLA+ and PlusCal model checker** written in Zig — lowest total CPU time of six timed checkers on [TLA⁺ Arena](https://tlaplus-arena.julin.ai/checkers/ttla/index.html) (`83.7 s` across 154 shared `tlaplus/Examples` models, `158/158` results, 2026-12-14 at `v0.11.0`), 10/10 FuzzTLA findings closed in `v0.12.1`, and **zero telemetry / zero outbound network calls**.

## Quick start

```sh
npx tiger-tla -workers auto Spec.tla
```

Or install globally (`ttla` and `tiger-tla` commands):

```sh
npm install -g tiger-tla
ttla --version
ttla -workers auto Spec.tla
```

## Security & Supply-Chain Hygiene

- **Zero `postinstall` scripts** and **zero npm dependencies**.
- On first run, fetches the official release binary for your platform from GitHub Releases and verifies its **pinned SHA-256 digest** before executing.
- The `ttla` binary contains **zero telemetry and zero outbound network calls** (the only socket code is `ttla debug`'s localhost `127.0.0.1` DAP listener).

## Need the in-process JS/TS/WASM SDK instead?

Use [`@tiger-tla/core`](https://www.npmjs.com/package/@tiger-tla/core) (zero-import WASM + online `TraceSession` DST oracle).
