import assert from "node:assert/strict";
import fs from "node:fs";
import { loadTigerTla } from "./tiger-tla-core.mjs";

const wasmPath = new URL("./tiger-tla-core.wasm", import.meta.url);
const mod = new WebAssembly.Module(fs.readFileSync(wasmPath));
assert.equal(WebAssembly.Module.imports(mod).length, 0, "wasm-core must have 0 host imports");

const ttla = await loadTigerTla();
assert.equal(ttla.abiVersion, 1);

const model = ttla.prepare({
  root: {
    name: "Counter",
    source: [
      "---- MODULE Counter ----",
      "EXTENDS Naturals",
      "VARIABLE x",
      "Init == x = 0",
      "Next == x < 3 /\\ x' = x + 1",
      "Inv == x <= 3",
      "====",
    ].join("\n"),
  },
  config: "INIT Init\nNEXT Next\nINVARIANT Inv\nCHECK_DEADLOCK FALSE\n",
});

const chk = model.check({ maxStates: 100, maxBytes: 16 * 1024 * 1024 });
assert.equal(chk.status, "ok");
assert.equal(chk.distinct, 4);
assert.equal(chk.trace_itf, null);

const meta = model.metadata();
assert.equal(meta.kind, "metadata");
assert.equal(meta.module, "Counter");
assert.deepEqual(meta.variables, ["x"]);
assert.deepEqual(meta.invariants, ["Inv"]);

const viol = ttla.check({
  root: {
    name: "CounterBad",
    source: [
      "---- MODULE CounterBad ----",
      "EXTENDS Naturals",
      "VARIABLE x",
      "Init == x = 0",
      "Inc == x < 3 /\\ x' = x + 1",
      "Next == Inc",
      "Small == x < 2",
      "====",
    ].join("\n"),
  },
  config: "INIT Init\nNEXT Next\nINVARIANT Small\nCHECK_DEADLOCK FALSE\n",
});
assert.equal(viol.status, "invariant");
assert.equal(viol.violated_name, "Small");
assert.ok(viol.trace_itf && viol.trace_itf["#meta"].format === "ITF");
assert.deepEqual(viol.trace_itf.vars, ["x"]);
assert.equal(viol.trace_itf.states.length, 3);
assert.deepEqual(viol.trace_itf.states[2].x, { "#bigint": "2" });

const sess = model.startTraceSession({ maxBytes: 8 * 1024 * 1024 });
assert.equal(sess.push({ x: 0 }).status, "ok");
assert.equal(sess.push({ x: 1 }).status, "ok");
const bad = sess.push({ x: 99 });
assert.equal(bad.status, "diverged");
sess.reset();
assert.equal(sess.push({ x: 0 }).status, "ok");
assert.equal(sess.push({ x: 1 }).status, "ok");
const fin = sess.finish();
assert.equal(fin.status, "ok");
assert.equal(fin.states_matched, 2);

sess.close();
model.close();
console.log("tiger-tla-core smoke_test.mjs PASSED (0 host imports, check + online TraceSession OK)");
