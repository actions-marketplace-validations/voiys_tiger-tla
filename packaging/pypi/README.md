# `tiger-tla` (`ttla`)

Drop-in, JVM-free **TLA+ and PlusCal model checker** written in Zig — `#1` CPU speed on [TLA⁺ Arena](https://tlaplus-arena.julin.ai/checkers/ttla/index.html) (`83.7 s` across 154 shared `tlaplus/Examples` models, `25 MB` median RAM, `158/158` results), `0` open FuzzTLA findings, and **0 telemetry / 0 network calls** inside the checker binary.

## Quick start

```sh
uvx tiger-tla -workers auto Spec.tla
```

Or install as a persistent tool (`ttla` and `tiger-tla` commands):

```sh
uv tool install tiger-tla
# or: pipx install tiger-tla
ttla --version
ttla -workers auto Spec.tla
```

## Security & Supply-Chain Hygiene

- **Zero Python runtime dependencies** (stdlib only).
- On first run, fetches the official release binary for your platform from GitHub Releases and verifies its **pinned SHA-256 digest** before executing.
- The `ttla` binary itself contains **0 network symbols** and **0 telemetry**.
