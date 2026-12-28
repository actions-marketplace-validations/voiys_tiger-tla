//! Differential regressions for ordered generation, folding and proof-assisted BFS.
const std = @import("std");
const testing = std.testing;
const assert = std.debug.assert;
const gpa = testing.allocator;
const TestModel = @import("test_support.zig").TestModel;
const th = @import("general_ir_tests_common.zig");
const ir = @import("general_ir.zig");
const proof = @import("general_bfs_smt_preserve.zig");
const Checker = @import("general_bfs.zig").Checker;
const Bounds = @import("general_ir_subset_interval.zig").Bounds;
const Id = @import("value.zig").ValueId;

fn earlier(_: void, a: u64, b: u64) bool {
    assert(a < 32);
    assert(b < 32);
    if (@popCount(a) != @popCount(b)) return @popCount(a) < @popCount(b);
    if (a == b) return false;
    return a & (@as(u64, 1) << @intCast(@ctz(a ^ b))) != 0;
}

test "P3E subset cursor is exactly the ordered filtered subsequence" {
    for (0..6) |n| {
        var order: [32]u64 = undefined;
        const all = order[0 .. @as(usize, 1) << @intCast(n)];
        for (all, 0..) |*m, i| m.* = i;
        std.mem.sort(u64, all, {}, earlier);
        for (all) |lo| for (all) |hi| for (0..n + 2) |a| for (0..n + 1) |b| {
            const bounds: Bounds = .{
                .lower = lo,
                .upper = hi,
                .min = @intCast(a),
                .max = @intCast(b),
            };
            var candidate = bounds.first();
            for (all) |m| {
                if (lo & ~m != 0 or m & ~hi != 0 or @popCount(m) < a or @popCount(m) > b)
                    continue;
                try testing.expectEqual(m, candidate.?);
                candidate = bounds.next(m);
            }
            try testing.expect(candidate == null);
        };
    }
}

fn action_order(comptime source: []const u8, planned: bool, count: ?usize) !void {
    assert(source.len > 0);
    if (count) |size| assert(size <= 32);
    var tm: TestModel = undefined;
    try tm.init_loaded_in_place(gpa, source, "INIT Init\nNEXT Next\n");
    defer tm.deinit(gpa);
    const env = &tm.env;
    try testing.expectEqual(planned, env.compiled.ps_filters.len != 0);
    if (planned) try testing.expect(env.compiled.ps_filters[0].interval.len > 0);
    var initial = try th.load_init_rows(gpa, env);
    defer initial.deinit(gpa);
    for ([_]bool{ true, false }) |disable| {
        var vm: ir.VmExec = .{ .disable_jit = disable };
        defer vm.deinit(gpa);
        var next: std.ArrayList(Id) = .empty;
        defer next.deinit(gpa);
        try th.check_oracle_step(gpa, env, &vm, initial.items, &next);
        if (count) |expected| try testing.expectEqual(expected * env.var_count(), next.items.len);
    }
}

test "P3E ordered guard prefix keeps duplicate emissions and declines partial projections" {
    try action_order(
        \\---- MODULE Delivery ----
        \\EXTENDS Integers, FiniteSets
        \\VARIABLES mailbox, known, allowed
        \\Init == mailbox = {} /\ known = {2} /\ allowed = {1,2,3,4}
        \\Next == TRUE /\ \E batch \in SUBSET (1..5) :
        \\   /\ batch \subseteq allowed /\ known \subseteq batch
        \\   /\ 1 \in batch /\ 4 \notin batch /\ Cardinality(batch) <= 3
        \\   /\ batch \cap {5} = {} /\ batch \cap allowed = batch
        \\   /\ (mailbox' = batch \/ mailbox' = batch) /\ UNCHANGED <<known, allowed>>
        \\====
    , true, 4);
    try action_order(
        \\---- MODULE Packets ----
        \\EXTENDS Integers
        \\VARIABLES boxes, addr
        \\Init == boxes = {[msg |-> [dst |-> 1]], [msg |-> [dst |-> 2]]} /\ addr = 1
        \\Next == TRUE /\ \E selected \in SUBSET boxes :
        \\   /\ \A packet \in selected : packet.msg.dst = addr
        \\   /\ boxes' = selected /\ UNCHANGED addr
        \\====
    , true, 2);
    try action_order(
        \\---- MODULE Outside ----
        \\VARIABLES x, needed
        \\Init == x = {} /\ needed = {3}
        \\Next == TRUE /\ \E s \in SUBSET {1,2} : needed \subseteq s /\ x' = s /\ UNCHANGED needed
        \\====
    , true, 0);
    try action_order(
        \\---- MODULE ErrorOrder ----
        \\EXTENDS Integers, FiniteSets
        \\VARIABLE x
        \\Init == x = {}
        \\Next == TRUE /\ \E s \in SUBSET {1,2} : 1 \div Cardinality(s) > 0 /\ s # {} /\ x' = s
        \\====
    , false, null);
    try action_order(
        \\---- MODULE Missing ----
        \\EXTENDS Integers
        \\VARIABLE x
        \\Init == x = {[a |-> 1], [b |-> 2]}
        \\Next == TRUE /\ \E s \in SUBSET x : (\A r \in s : r.a = 1) /\ x' = s
        \\====
    , true, null);
}

const counter =
    \\---- MODULE Counter ----
    \\EXTENDS Integers
    \\VARIABLE x
    \\Init == x = 0
    \\Next == x < 5 /\ x' = x + 1
    \\Safe == x >= 0 /\ x <= 5
    \\Unsafe == x < 5
    \\Overflow == x + 2147483647 >= 0
    \\Partial == <<0>>[x] = 0
    \\====
;

fn shadow_all(comptime spec: []const u8, comptime cfg: []const u8, poison: bool) !void {
    var tm: TestModel = undefined;
    try tm.init_in_place(gpa, spec, cfg);
    defer tm.deinit(gpa);
    const env = &tm.env;
    env.ctx.io = testing.io;
    var ck = try Checker.init(gpa, env, .{}, false, false, null);
    defer ck.deinit();
    try testing.expect(ck.action_preserves_inv[0] & 1 != 0);
    var queue = try th.load_init_rows(gpa, env);
    defer queue.deinit(gpa);
    const n = env.var_count();
    assert(n > 0);
    assert(n <= 2);
    var seen = std.AutoHashMapUnmanaged([2]Id, void).empty;
    defer seen.deinit(gpa);
    var rows: std.ArrayList(Id) = .empty;
    defer rows.deinit(gpa);
    var acts: std.ArrayList(u32) = .empty;
    defer acts.deinit(gpa);
    var caught = false;
    var head: usize = 0;
    while (head < queue.items.len) : (head += n) {
        const s = queue.items[head..][0..n];
        var key: [2]Id = @splat(0);
        @memcpy(key[0..n], s);
        if ((try seen.getOrPut(gpa, key)).found_existing) continue;
        try testing.expect(seen.count() <= 32);
        rows.clearRetainingCapacity();
        acts.clearRetainingCapacity();
        try env.eval_next(s, &rows, &acts);
        for (acts.items, 0..) |ai, i| {
            const t = rows.items[i * n ..][0..n];
            const bits = ck.action_preserves_inv[ai];
            try testing.expect(try proof.shadow(env, t, bits));
            if (poison and !try proof.shadow(env, t, bits | 2)) {
                caught = true;
                continue;
            }
            try queue.appendSlice(gpa, t);
        }
    }
    try testing.expectEqual(poison, caught);
}

test "P3E preservation checks all concrete edges and detects a poisoned certificate" {
    try shadow_all(counter, "INIT Init\nNEXT Next\nINVARIANTS Safe Unsafe\n", true);
    for ([_][]const u8{ "Partial", "Overflow" }) |bad| {
        var tm: TestModel = undefined;
        const cfg = try std.fmt.allocPrint(gpa, "INIT Init\nNEXT Next\nINVARIANT {s}\n", .{bad});
        defer gpa.free(cfg);
        try tm.init_in_place(gpa, counter, cfg);
        defer tm.deinit(gpa);
        tm.env.ctx.io = testing.io;
        var ck = try Checker.init(gpa, &tm.env, .{}, false, false, null);
        defer ck.deinit();
        try testing.expectEqual(0, ck.action_preserves_inv[0]);
    }
}

test "P3E shadow certificates for mutual exclusion, queue length and ring token" {
    const cfg = "INIT Init\nNEXT Next\nINVARIANT Safe\n";
    try shadow_all(
        \\---- MODULE Mutex ----
        \\EXTENDS Integers
        \\VARIABLES a, b
        \\Init == a = 0 /\ b = 0
        \\Next == \/ b = 0 /\ a' = 1 /\ b' = b
        \\        \/ a = 0 /\ b' = 1 /\ a' = a
        \\        \/ a' = 0 /\ b' = 0
        \\Safe == a >= 0 /\ b >= 0 /\ a <= 1 /\ b <= 1 /\ (a # 1 \/ b # 1)
        \\====
    , cfg, false);
    try shadow_all(
        \\---- MODULE Buffer ----
        \\EXTENDS Integers
        \\VARIABLE used
        \\Init == used = 0
        \\Next == \/ used < 3 /\ used' = used + 1
        \\        \/ used > 0 /\ used' = used - 1
        \\Safe == used >= 0 /\ used <= 3
        \\====
    , cfg, false);
    try shadow_all(
        \\---- MODULE TokenRing ----
        \\EXTENDS Integers
        \\VARIABLES token, color
        \\Init == token = 2 /\ color = 0
        \\Next == \/ token > 0 /\ token' = token - 1 /\ color' = 1
        \\        \/ token = 0 /\ token' = 2 /\ color' = 0
        \\Safe == token >= 0 /\ token <= 2 /\ color >= 0 /\ color <= 1
        \\====
    , cfg, false);
}

test "P3E nested recursive dyadic reductions preserve the builder and checked fallback" {
    const source =
        \\---- MODULE Nested ----
        \\EXTENDS Integers, DyadicRationals
        \\VARIABLE x
        \\Init == x = 1
        \\Next == x' = x
        \\RECURSIVE Sum(_), Nest(_), Other(_)
        \\Sum(s) == IF s = {} THEN Zero
        \\          ELSE LET e == CHOOSE e \in s : TRUE
        \\               IN Add([num |-> x, den |-> 2], Sum(s \ {e}))
        \\Nest(s) == IF s = {} THEN Sum(1..x)
        \\           ELSE LET e == CHOOSE e \in s : TRUE
        \\                IN Add(Sum(1..e), Nest(s \ {e}))
        \\Other(s) == IF s = {} THEN Zero
        \\            ELSE LET e == CHOOSE e \in s : TRUE
        \\                 IN Add([num |-> x, den |-> 3], Other(s \ {e}))
        \\Safe == /\ Sum({}) = Zero /\ Sum(1..x) = Half(One)
        \\        /\ Sum(1..5) = [num |-> 5, den |-> 2]
        \\        /\ Sum(1..12) = [num |-> 6, den |-> 1]
        \\        /\ Nest(1..5) = [num |-> 8, den |-> 1]
        \\        /\ Other(1..2) = [num |-> 2, den |-> 3]
        \\====
    ;
    var tm: TestModel = undefined;
    try tm.init_loaded_in_place(gpa, source, "INIT Init\nNEXT Next\nINVARIANT Safe\n");
    defer tm.deinit(gpa);
    const env = &tm.env;
    var reductions: usize = 0;
    for (env.compiled.code) |inst| {
        if (inst.op == .rec_fold_rev_reduce) reductions += 1;
    }
    try testing.expect(reductions > 0);
    var initial = try th.load_init_rows(gpa, env);
    defer initial.deinit(gpa);
    for ([_]bool{ true, false }) |disable| {
        var vm: ir.VmExec = .{ .disable_jit = disable };
        defer vm.deinit(gpa);
        const entry = env.compiled.invariants[0].entry;
        try th.expect_bool(&vm, env, entry, initial.items, .{ .ok = true });
        try testing.expectEqual(0, vm.build_buf.items.len);
    }
}

const order_source =
    \\---- MODULE Order ----
    \\EXTENDS Integers, Sequences, DyadicRationals
    \\VARIABLE x
    \\Init == x = 1
    \\Next == x > 0 /\ x' = x - 1
    \\RECURSIVE R(_), L(_)
    \\R(s) == IF s = {} THEN 1 \div x
    \\        ELSE LET p == CHOOSE p \in s : TRUE
    \\             IN <<p>>[x] - R(s \ {p})
    \\L(s) == IF s = {} THEN 1 \div x
    \\        ELSE LET p == CHOOSE p \in s : TRUE
    \\             IN L(s \ {p}) - <<p>>[x]
    \\Right == R({1}) = 0
    \\Left == L({1}) = 0
    \\Overflow == Add([num |-> 1073741824 + x, den |-> 1], [num |-> -3, den |-> 2]) = One
    \\ZeroLeft == Add(Zero, [num |-> x*2, den |-> 4]) = [num |-> x*2, den |-> 4]
    \\ZeroRight == Add([num |-> x*2, den |-> 4], Zero) = Half([num |-> x, den |-> 1])
    \\====
;

test "P3E Order evaluates competing errors at the first demanded operand" {
    const cfg = "INIT Init\nNEXT Next\nINVARIANTS Left Right Overflow ZeroLeft ZeroRight\n";
    var tm: TestModel = undefined;
    try tm.init_loaded_in_place(gpa, order_source, cfg);
    defer tm.deinit(gpa);
    const env = &tm.env;
    var interp: ir.VmExec = .{ .disable_jit = true };
    defer interp.deinit(gpa);
    var native: ir.VmExec = .{};
    defer native.deinit(gpa);
    const reasons = [_][]const u8{ "second argument", "out of domain", "1073741825*2" };
    for (env.invariants.items, 0..) |pred, i| {
        const row = [_]Id{try env.pool.mk_int(if (i < 2) 0 else 1)};
        const entry = env.compiled.invariants[i].entry;
        if (i < 3) {
            try testing.expectError(error.EvalFailed, env.eval_pred(pred, &row, null));
            try testing.expect(std.mem.indexOf(u8, env.pool.error_text(), reasons[i]) != null);
            env.pool.err_msg.clearRetainingCapacity();
        }
        if (entry == ir.invalid_pc) continue;
        const want: ir.EvalBoolResult = if (i < 3) .eval_failed else .{ .ok = true };
        try th.expect_bool(&interp, env, entry, &row, want);
        try th.expect_bool(&native, env, entry, &row, want);
        if (i < 3) try testing.expectEqual(interp.err_node, native.err_node);
        try testing.expectEqual(0, native.build_buf.items.len);
    }
}

test "P3E preservation requires verified parents, fail-fast mode and bounded setup" {
    var tm: TestModel = undefined;
    try tm.init_in_place(gpa, counter, "INIT Init\nNEXT Next\nINVARIANTS Safe Unsafe\n");
    defer tm.deinit(gpa);
    tm.env.ctx.io = testing.io;
    var ck = try Checker.init(gpa, &tm.env, .{}, false, false, null);
    defer ck.deinit();
    try testing.expectEqual(1, proof.mask(&ck, 0, true));
    try testing.expectEqual(0, proof.mask(&ck, 0, false));
    try testing.expectEqual(0, proof.mask(&ck, -1, true));
    try testing.expectEqual(0, proof.mask(&ck, 64, true));
    ck.opts.continue_on_error = true;
    try testing.expectEqual(0, proof.build(&ck)[0]);
    ck.opts.continue_on_error = false;
    var exact = try Checker.init(gpa, &tm.env, .{ .exact_keys = true }, false, false, null);
    defer exact.deinit();
    try testing.expectEqual(0, exact.action_preserves_inv[0]);
    const start = std.Io.Timestamp.now(testing.io, .awake);
    const bits = proof.build(&ck);
    const end = std.Io.Timestamp.now(testing.io, .awake);
    try testing.expectEqual(1, bits[0]);
    try testing.expect(end.nanoseconds - start.nanoseconds < 3 * std.time.ns_per_ms);
}

test "P3E reverse fold replays the overflowing scaled product after a virtual result" {
    const source =
        \\---- MODULE FoldOverflow ----
        \\EXTENDS Integers, DyadicRationals
        \\VARIABLE x
        \\Init == x = 1
        \\Next == x' = x
        \\RECURSIVE Risk(_)
        \\Risk(s) == IF s = {} THEN [num |-> -1, den |-> 2]
        \\           ELSE LET e == CHOOSE e \in s : TRUE
        \\                IN Add([num |-> IF e = 1 THEN 1073741824 + x ELSE -1,
        \\                        den |-> 1], Risk(s \ {e}))
        \\Safe == Risk(1..2) = One
        \\====
    ;
    var tm: TestModel = undefined;
    try tm.init_loaded_in_place(gpa, source, "INIT Init\nNEXT Next\nINVARIANT Safe\n");
    defer tm.deinit(gpa);
    const env = &tm.env;
    var initial = try th.load_init_rows(gpa, env);
    defer initial.deinit(gpa);
    const entry = env.compiled.invariants[0].entry;
    try testing.expect(entry != ir.invalid_pc);
    var fused = false;
    for (env.compiled.code) |inst| {
        if (inst.op == .rec_fold_rev_reduce) fused = true;
    }
    try testing.expect(fused);
    for ([_]bool{ true, false }) |disable| {
        var vm: ir.VmExec = .{ .disable_jit = disable };
        defer vm.deinit(gpa);
        env.pool.err_msg.clearRetainingCapacity();
        try th.expect_bool(&vm, env, entry, initial.items, .eval_failed);
        try testing.expect(std.mem.indexOf(u8, env.pool.error_text(), "1073741825*2") != null);
        try testing.expectEqual(0, vm.build_buf.items.len);
    }
}

test "P3E preservation checks action coverage and skips a static invariant" {
    const source =
        \\---- MODULE Mixed ----
        \\EXTENDS Integers
        \\VARIABLES x, y
        \\Init == x = 0 /\ y = 0
        \\Next == \/ x' = 1 /\ UNCHANGED y
        \\        \/ x' = (IF x = 1 THEN 0 ELSE 1) /\ UNCHANGED y
        \\Safe == x \in 0..1 /\ y \in 0..1
        \\Unrelated == 1 = 1
        \\====
    ;
    const cfg = "INIT Init\nNEXT Next\nINVARIANTS Safe Unrelated\n";
    var tm: TestModel = undefined;
    try tm.init_in_place(gpa, source, cfg);
    defer tm.deinit(gpa);
    tm.env.ctx.io = testing.io;
    var ck = try Checker.init(gpa, &tm.env, .{}, false, false, null);
    defer ck.deinit();
    try testing.expectEqual(2, tm.env.compiled.actions.len);
    try testing.expectEqual(2, tm.env.compiled.invariants.len);
    try testing.expectEqual(0, tm.env.compiled.invariants[1].read_cur_mask);
    try testing.expectEqual(1, ck.action_preserves_inv[0]);
    try testing.expectEqual(0, ck.action_preserves_inv[1]);
    try shadow_all(source, cfg, false);
}
