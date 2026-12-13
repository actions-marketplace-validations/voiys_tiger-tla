# `@tiger-tla/core`

Zero-dependency, **0-host-import** WebAssembly build of [`tiger-tla`](https://tiger-tla.dev) (`libtiger_tla` ABI v1):
exhaustive TLA+ safety/liveness checking, batch trace conformance, and an **online stepwise `TraceSession` oracle** for deterministic simulation testing (DST) and test suites.

- **0 runtime dependencies, 0 network calls, 0 WASI/host imports** (`WebAssembly.Module.imports(mod).length === 0`)
- Works in **Node.js 20+, Bun, Deno, browsers, and Cloudflare Workers**
- Fail-closed budgets (`maxStates`, `maxBytes`) and reusable prepared `Model` handles

## Install

```sh
npm install @tiger-tla/core
```

## Online `TraceSession` DST Oracle

```js
import { loadTigerTla } from "@tiger-tla/core";

const ttla = await loadTigerTla();
const model = ttla.prepare({
  root: {
    name: "Counter",
    source: `
---- MODULE Counter ----
EXTENDS Naturals
VARIABLE x
Init == x = 0
Next == x < 3 /\\ x' = x + 1
Inv == x <= 3
====`,
  },
  config: "INIT Init\nNEXT Next\nINVARIANT Inv\nCHECK_DEADLOCK FALSE\n",
});

// Check the spec exhaustively in-process:
const check = model.check({ maxStates: 10_000, maxBytes: 16 * 1024 * 1024 });
console.log(check.status, check.distinct); // "ok", 4

// Or step-by-step validate live observations from your simulator / test suite:
const session = model.startTraceSession({ maxBytes: 8 * 1024 * 1024 });
for (const obs of [{ x: 0 }, { x: 1 }, { x: 2 }]) {
  const step = session.push(obs);
  if (step.status !== "ok") {
    throw new Error(`Diverged at step ${step.step}: ${step.message}`);
  }
}
const summary = session.finish();
console.log(summary.status, summary.states_matched); // "ok", 3

session.close();
model.close();
```

## Links

- Website & playground: https://tiger-tla.dev
- Source & native C11 / C++17 / Zig SDKs: https://github.com/voiys/tiger-tla
