# `tiger-tla` (`ttla`)

Drop-in, JVM-free **TLA+ and PlusCal model checker** written in Zig — lowest total CPU time of six timed checkers on [TLA⁺ Arena](https://tlaplus-arena.julin.ai/checkers/ttla/index.html) (`83.7 s` across 154 shared `tlaplus/Examples` models, `25 MB` median RAM, `158/158` results, 2026-12-14 at `v0.11.0`), 10/10 FuzzTLA findings closed in `v0.12.1`, and **zero telemetry / zero outbound network calls**.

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
- The `ttla` binary contains **zero telemetry and zero outbound network calls** (the only socket code is `ttla debug`'s localhost `127.0.0.1` DAP listener).
