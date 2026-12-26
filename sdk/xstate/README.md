# `@tiger-tla/xstate`

Zero-dependency TypeScript/ESM closed loop between **XState v6** (`@xstate.actor` + `@xstate.transition`, `machineToJSON`, `SimulatedClock`, `@statelyai/test/paths` `replayTest`) and **`@tiger-tla/core`** WebAssembly TLA+ verification.

## 1. Runtime -> Spec (live in-process `inspect` oracle)

```ts
import { createActor } from "xstate";
import { loadTigerTla } from "@tiger-tla/core";
import { createXStateOracle } from "@tiger-tla/xstate";

const ttla = await loadTigerTla();
const model = ttla.prepare({ root: { name: "Order", source: tla }, config: cfg });
const oracle = createXStateOracle(model, {
  traceOptions: { requireAllActions: true },
  actionMap: {
    SUBMIT: "Submit",
    CANCEL: "Cancel",
    "after.LEASE_TTL": "Timeout", // XState v6 xstate.timer wrapper auto-resolved
  },
});

const actor = createActor(orderMachine, { inspect: oracle.inspect });
actor.start();
actor.send({ type: "SUBMIT" });
oracle.assertOk();       // optional per-step check (throws XStateDivergenceError)
actor.stop();            // xstate.stop lifecycle event ignored by default

oracle.assertFinished(); // enforces coverage gates + throws on divergence with VarDiff[]
oracle.reset();          // reuse prepared WASM model in next Vitest test
```

> **Note on XState v6 `inspect`:** XState v6 wraps `inspect` listeners in `try/catch` and defers
> thrown errors via `setTimeout`, so `throwOnDiverge` defaults to `false`. Instead, `oracle`
> latches the first `XStateDivergenceError` on `oracle.divergence` and throws synchronously when
> you call `oracle.assertOk()` or `oracle.assertFinished()`.

For Playwright / CI offline traces, record with `createXStateNdjsonRecorder()` and validate via `validateXStateNdjson(model, ndjson)` or the CLI:

```sh
ttla --trace --trace-format xstate Order.tla run.ndjson
ttla conform --trace-format xstate Order.tla run.ndjson
```

## 2. Spec -> Runtime (`ttla` counterexample -> `replayTest` / `SimulatedClock`)

```ts
import { replayTest } from "@statelyai/test/paths";
import { traceToXStatePlan, replayWithClock } from "@tiger-tla/xstate";

const chk = model.check(); // chk.trace_itf carries ADR-015 ITF JSON
const plan = traceToXStatePlan(chk, {
  actionToEvent: (step) =>
    step.action === "Timeout" ? { advanceMs: 5000 } : { event: { type: step.action! } },
});

await replayTest(orderMachine, plan.fixture, { expect: "pass" });
// or drive directly with XState v6 SimulatedClock + per-step assertions:
await replayWithClock(orderMachine, plan, {
  assertState: (snap, step) => { /* compare snap to step.tlaVars */ },
});
```

## 3. Structural Drift Check (`machineToJSON` <-> `model.metadata()`)

```ts
import { machineToJSON } from "xstate";
import { checkMachineDrift, machineToTlaSkeleton } from "@tiger-tla/xstate";

const report = checkMachineDrift(machineToJSON(orderMachine), model, {
  ignoreSpecActions: ["DropMessage", "Crash"],
});
if (!report.ok) throw new Error(report.summary);
```
