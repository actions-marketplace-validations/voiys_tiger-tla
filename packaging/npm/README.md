# `tiger-tla` (`ttla`)

The fastest drop-in **TLA+ and PlusCal model checker** — one native binary, no Java. See [TLA⁺ Arena](https://tlaplus-arena.julin.ai/checkers/ttla/index.html) and [tiger-tla.dev](https://tiger-tla.dev).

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

Downloads the official SHA-256 verified binary for your platform on first run. Zero dependencies, zero `postinstall` scripts.

## Need the in-process JS/TS WebAssembly SDK instead?

Use [`@tiger-tla/core`](https://www.npmjs.com/package/@tiger-tla/core).
