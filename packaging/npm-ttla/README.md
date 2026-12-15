# `ttla` (`tiger-tla`)

The fastest drop-in **TLA+ and PlusCal model checker** — one native binary, no Java. See [TLA⁺ Arena](https://tlaplus-arena.julin.ai/checkers/ttla/index.html) and [tiger-tla.dev](https://tiger-tla.dev).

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

Downloads the official SHA-256 verified binary for your platform on first run. Zero dependencies, zero `postinstall` scripts.

## Need the in-process JS/TS WebAssembly SDK instead?

Use [`@tiger-tla/core`](https://www.npmjs.com/package/@tiger-tla/core).
