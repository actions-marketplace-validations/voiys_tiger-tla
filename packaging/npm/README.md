# `tiger-tla` (`ttla`)

Drop-in, JVM-free **TLA+ and PlusCal model checker** written in Zig — `#1` CPU speed on the [TLA+ Leaderboard](https://tlaplus-leaderboard.julin.ai/), 158/158 `tlaplus/Examples` parity, and **0 telemetry / 0 network calls** inside the checker binary.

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
- The `ttla` binary itself contains **0 network symbols** and **0 telemetry**.

## Need the in-process JS/TS/WASM SDK instead?

Use [`@tiger-tla/core`](https://www.npmjs.com/package/@tiger-tla/core) (zero-import WASM + online `TraceSession` DST oracle).
