# Embedding `libtiger_tla`

`tiger-tla` splits its portable TLA+ semantics and reusable checking/trace engine (`libtiger_tla`) from the `ttla` CLI and editor/agent tooling (`lsp`, `mcp`, `dap`, `suite`, disk cache, Metal GPU).

## When to embed vs spawn `ttla`

- **Embed `libtiger_tla`** when you validate thousands of executions inside a deterministic simulation harness (prepare a multi-module spec once, validate traces in microseconds with full variable diffs and zero RSS growth) or run zero-install multi-module checking in WebAssembly.
  - On a 3-module protocol spec (4-vCPU Linux, `ReleaseSafe`): prepared `Model.validateTrace` runs **10,000 traces in 434 ms (`43.4 µs/trace`, `0 KiB` retained RSS delta)** — **41× faster** than spawning `ttla --trace` (`1,780 µs/trace`) and **17× faster** than re-preparing per call (`598–735 µs/trace`).
- **Spawn `ttla` as a subprocess** for CI scripts, coding agents, huge production verification runs needing checkpointing/memory caps, or **untrusted specs**.

### In-process safety & ownership contract

- **Trusted workloads:** Native builds keep `ReleaseSafe` assertions enabled. Malformed host arguments, invalid `struct_size`, unsupported options, and concurrent reuse of one `Model` handle return explicit error codes (`TIGER_TLA_V1_INVALID`, `TIGER_TLA_V1_UNSUPPORTED`, `TIGER_TLA_V1_BUSY`). Exceeding `max_states`, `max_bytes`, or host cancellation returns a fail-closed inconclusive status (`"state_limit"`, `"memory_limit"`, or `"cancelled"`, exit code `24`) and leaves prepared handles cleanly reusable. Internal engine bugs can still abort the process; isolate untrusted specs in a subprocess or a dedicated WASM Worker.
- **Host hygiene:** `libtiger_tla` disables Zig's alternate signal stack (`signal_stack_size = null`), leaves host `sigaltstack` and signal handlers untouched, writes nothing to `stdout`/`stderr`, performs zero ambient filesystem access, and exports only `tiger_tla_*` symbols.
- **Portable default:** `-Dsdk-profile=portable` (the default for `tiger_tla` / `zig build sdk` / `sdk-shared`) compiles out executable JIT pages, background worker threads, and macOS Metal/Objective-C frameworks. Opt in with `-Dsdk-profile=native` (or `-Dsdk-threads=true`, `-Dsdk-jit=true`, `-Dsdk-metal=true`).
- **Concurrency:** One active call per `Model` handle; a live `TraceSession` holds an exclusive lease on its parent `Model` until closed (concurrent calls return `error.Busy` / `TIGER_TLA_V1_BUSY`). Independently prepared `Model` handles are isolated and safe to run concurrently across host threads. `Control.cancel()` / `tiger_tla_control_cancel_v1()` is thread-safe.
- **Ownership:** Input slices are borrowed for the synchronous call only. Results own their payloads independently of the `Model` handle and remain valid after `Model.deinit()` / `tiger_tla_model_free_v1()`.

---

## Zig (`@import("tiger_tla")`)

Zero external dependencies (Zig `0.17.1`):

```sh
zig fetch --save=tiger_tla \
  https://github.com/voiys/tiger-tla/archive/refs/tags/v0.12.1.tar.gz
```

```zig
// build.zig
const dep = b.dependency("tiger_tla", .{ .target = target, .optimize = optimize });
exe.root_module.addImport("tiger_tla", dep.module("tiger_tla"));
```

```zig
const std = @import("std");
const ttla = @import("tiger_tla");

pub fn validateAll(gpa: std.mem.Allocator, ws: ttla.Workspace, traces: []const []const u8) !void {
    const model = switch (try ttla.prepare(gpa, ws)) {
        .ready => |m| m,
        .rejected => |d| {
            var diag = d;
            defer diag.deinit();
            std.log.err("spec rejected ({s}:{d}:{d}): {s}", .{
                diag.module orelse "<root>", diag.line, diag.column, diag.message,
            });
            return error.InvalidSpec;
        },
    };
    defer model.deinit();

    for (traces) |ndjson| {
        var res = try model.validateTrace(ndjson, .{});
        defer res.deinit();
        if (res.status != .ok) {
            const json = try ttla.formatTraceJson(gpa, &res);
            defer gpa.free(json);
            std.log.err("trace diverged: {s}", .{json});
        }
    }
}
```

### Online stepwise oracle (`TraceSession`)

For deterministic simulation harnesses that validate each transition as the simulator runs (catching bugs on the exact step they occur, without buffering NDJSON files), open a `TraceSession` once and `reset()` it between seeds to retain buffer capacities:

```zig
const sess = try model.startTraceSession(.{});
defer sess.deinit();

for (0..1000) |seed| {
    try sess.reset();
    for (0..10) |_| {
        const obs = next_sim_state_json(seed);
        var step = try sess.push(obs);
        defer step.deinit();
        if (step.status != .ok) {
            const diff_json = try ttla.formatStepJson(gpa, &step);
            defer gpa.free(diff_json);
            std.log.err("seed {d} diverged at step {d}: {s}", .{ seed, step.step, diff_json });
            break;
        }
    }
}
```

Run the included multi-module leader-lease simulator demo:

```sh
zig build dst-demo -Doptimize=safe -- --seeds 2000 --steps 10
```

---

## C11 / C++17 (`include/tiger_tla.h`, `include/tiger_tla.hpp`, `tiger_tla.pc`)

Build static and shared libraries, both C11 and header-only C++17 RAII headers, plus a relocatable `pkg-config` file:

```sh
zig build sdk sdk-shared -Doptimize=safe
PKG_CONFIG_PATH="$PWD/zig-out/lib/pkgconfig" pkg-config --cflags --libs tiger_tla
```

### C++17 RAII (`#include "tiger_tla.hpp"`)

```cpp
#include "tiger_tla.hpp"
#include <cstdio>

int main() {
    tiger_tla::Workspace ws{{"Spec", spec_src}, cfg_src, {{"Types", types_src}}};
    tiger_tla::Model model;
    tiger_tla::Result diag;
    if (tiger_tla::Model::prepare(ws, model, &diag) != TIGER_TLA_V1_OK) {
        std::fprintf(stderr, "%.*s\n", (int)diag.json().size(), diag.json().data());
        return 1;
    }
    tiger_tla::TraceSession sess;
    model.start_trace_session(sess);
    tiger_tla::Result step;
    sess.push("{\"x\":0}", step);
    std::printf("%.*s\n", (int)step.json().size(), step.json().data());
}
```

### C11 (`#include "tiger_tla.h"`)

```c
#include "tiger_tla.h"
#include <stdio.h>
#include <string.h>

int check_once(const char *root_src, const char *cfg_src, const char *ndjson) {
    tiger_tla_workspace_v1 ws = {
        .struct_size = (uint32_t)sizeof(tiger_tla_workspace_v1),
        .root = {
            .name = { (const uint8_t *)"Spec", 4 },
            .source = { (const uint8_t *)root_src, strlen(root_src) },
        },
        .config = { (const uint8_t *)cfg_src, strlen(cfg_src) },
    };
    tiger_tla_model_v1 *model = NULL;
    tiger_tla_result_v1 *diag = NULL;
    int32_t rc = tiger_tla_prepare_v1(&ws, &model, &diag);
    if (rc != TIGER_TLA_V1_OK) {
        if (diag) {
            tiger_tla_bytes_v1 v = {0};
            if (tiger_tla_result_json_v1(diag, &v) == TIGER_TLA_V1_OK) {
                fprintf(stderr, "%.*s\n", (int)v.len, (const char *)v.ptr);
            }
            tiger_tla_result_free_v1(diag);
        }
        return rc;
    }

    tiger_tla_result_v1 *res = NULL;
    tiger_tla_bytes_v1 trace = { (const uint8_t *)ndjson, strlen(ndjson) };
    if (tiger_tla_model_validate_trace_v1(model, NULL, NULL, trace, &res) == TIGER_TLA_V1_OK) {
        tiger_tla_bytes_v1 v = {0};
        tiger_tla_result_json_v1(res, &v);
        printf("%.*s\n", (int)v.len, (const char *)v.ptr);
        tiger_tla_result_free_v1(res);
    }
    tiger_tla_model_free_v1(model);
    return 0;
}
```

See working examples in [`tools/embed_c_smoke.c`](../tools/embed_c_smoke.c), [`tools/embed_cpp_smoke.cpp`](../tools/embed_cpp_smoke.cpp), [`tools/embed_host_safety.c`](../tools/embed_host_safety.c), [`tools/bench_embed_traces.zig`](../tools/bench_embed_traces.zig), and [`tools/dst_sim_demo.zig`](../tools/dst_sim_demo.zig).

Online C ABI v1 session API: `tiger_tla_session_create_v1`, `tiger_tla_session_push_v1` (`kind: "step"`), `tiger_tla_session_finish_v1` (`kind: "trace"`), `tiger_tla_session_reset_v1`, and `tiger_tla_session_free_v1`.

> **Go / cgo note:** `tiger_tla_workspace_v1` embeds pointers to `root`, `config`, and `modules`. Pin Go backing slices with `runtime.Pinner` (Go 1.21+) or allocate via `C.CBytes` before calling `tiger_tla_prepare_v1` / `tiger_tla_check_v1` so cgo pointer checks pass cleanly.

---

## Zero-import WebAssembly (`tiger-tla-core.wasm` + `tiger-tla-core.mjs`)

`zig build wasm-core` emits a minimal zero-import checker (`~0.89 MiB` gzipped, no LSP/PlusCal/graph visualizer) alongside a zero-dependency ES module + TypeScript declarations (`sdk/js/tiger-tla-core.{mjs,d.ts}`):

```js
import fs from "node:fs";
import { loadTigerTla } from "./tiger-tla-core.mjs";

const ttla = await loadTigerTla(fs.readFileSync("tiger-tla-core.wasm"));
const model = ttla.prepare({
  root: { name: "Spec", source: specSource },
  modules: [{ name: "Types", source: typesSource }],
  config: cfgSource,
});
const sess = model.startTraceSession();
const step = sess.push({ x: 0 });
const summary = sess.finish();
sess.close();
model.close();
```

Low-level ABI v1 exports (0 host imports, 14 exports total: 12 functions + `memory` + `__stack_pointer`):

- `wasm_abi_version() -> u32` (`1`)
- `wasm_alloc(len) -> ptr`, `wasm_free(ptr, len)`
- `wasm_run_v1(req_ptr, req_len, out_desc_ptr) -> i32` (writes `{u32 ptr, u32 len}`)
- `wasm_prepare_v1(req_ptr, req_len, out_handle_ptr, out_desc_ptr) -> i32`
- `wasm_model_run_v1(handle, req_ptr, req_len, out_desc_ptr) -> i32`
- `wasm_model_free_v1(handle)`
- `wasm_session_create_v1(model_handle, req_ptr, req_len, out_handle_ptr) -> i32` (`req_ptr=0, req_len=0` for defaults)
- `wasm_session_push_v1(session_handle, obs_ptr, obs_len, out_desc_ptr) -> i32` (raw observation JSON)
- `wasm_session_finish_v1(session_handle, out_desc_ptr) -> i32`
- `wasm_session_reset_v1(session_handle) -> i32`
- `wasm_session_free_v1(session_handle)`

Pass `-Dwasm-optimize=safe` if you prefer runtime safety assertions over `ReleaseSmall` bundle size.
