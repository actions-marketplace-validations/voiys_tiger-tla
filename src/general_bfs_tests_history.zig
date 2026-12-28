//! History proof and lazy packed orbit regression tests.
const std = @import("std");
const testing = std.testing;
const assert = std.debug.assert;
const th = @import("general_bfs_test_helpers.zig");
const types = @import("types.zig");
const value = @import("value.zig");
const Summary = @import("general_bfs_history_summary.zig").Summary;
const lazy = @import("general_bfs_psym_lazy.zig");
const sym = @import("general_bfs_sym_util.zig");
const row = @import("packed_row.zig");
const DirectSym = @import("general_bfs_dsym.zig").DirectSym;
const Id = value.ValueId;

const source =
    \\---- MODULE Renamed ----
    \\EXTENDS Naturals, Sequences
    \\VARIABLES seq, gate, target, result, tick
    \\Event(t,x,v) == [kind |-> t, key |-> x, datum |-> v]
    \\Init == seq = <<>> /\ gate = "put" /\ target = 7 /\ result = 0 /\ tick = 0
    \\Next == /\ tick < 3 /\ tick' = tick + 1 /\ UNCHANGED target
    \\        /\ gate' = IF tick = 2 THEN "get" ELSE "put"
    \\        /\ result' = 2
    \\        /\ seq' = Append(seq,Event("get",target,IF tick = 0 THEN 1 ELSE 2))
    \\Put(i,k) == seq[i].kind = "put" /\ seq[i].key = k
    \\Found(k) == LET items == {seq[i] : i \in DOMAIN seq}
    \\            IN {e \in items : e.kind = "put" /\ e.key = k}
    \\Recent(k) == LET u == CHOOSE i \in DOMAIN seq :
    \\                   Put(i,k) /\ ~\E j \in DOMAIN seq : Put(j,k) /\ j > i
    \\             IN seq[u].datum
    \\Written == gate = "get" => LET k == target IN Found(k) # {} => Recent(k) = result
    \\Direct == (gate = "get" /\ \E i \in DOMAIN seq : Put(i,target)) => result = Recent(target)
    \\Stable == LET obj == target
    \\              Get(i,k) == seq[i].kind = "get" /\ seq[i].key = k
    \\              Live(i,k) == Get(i,k) /\ ~\E j \in i+1..Len(seq)-1 : Put(j,k)
    \\              pick == CHOOSE j \in 1..Len(seq)-1 : Live(j,obj)
    \\          IN (gate = "get" /\ \E i \in 1..Len(seq)-1 : Live(i,obj)) =>
    \\                result = seq[pick].datum
    \\Bound == tick < 7
    \\Earlier == tick # 3 \/ <<1>>[tick] = 1
    \\====
;
const config = "INIT Init\nNEXT Next\nCHECK_DEADLOCK FALSE\nINVARIANT ";
const all = config ++ "Written Direct Stable\n";

fn compare(
    spec: []const u8,
    cfg: []const u8,
    expected: types.CheckStatus,
    depth: u32,
) !void {
    assert(spec.len > 0);
    assert(cfg.len > 0);
    var m: th.Model = undefined;
    try th.open_model(&m, spec, cfg);
    defer m.deinit();
    try testing.expectEqual(3, m.env.compiled.histories.len);
    var ref = try th.run_checker(&m, .{ .workers = 1, .exact_keys = true }, 2);
    defer ref.deinit(testing.allocator);
    try testing.expectEqual(expected, ref.status);
    try testing.expectEqual(depth, ref.depth);
    for ([_]u32{ 1, 4 }) |workers| {
        var ck = try th.init_checker(&m, .{ .workers = workers });
        defer ck.deinit();
        ck.parallel_min_frontier = 2;
        var got = try ck.result(try ck.run());
        defer got.deinit(testing.allocator);
        try th.expect_results_exact(&ref, &got);
        if (workers == 1) {
            try testing.expect(ck.history.holds >= 6);
            if (expected == .invariant) try testing.expect(ck.history.misses > 0);
        }
    }
}

test "history proof retains the earliest read, rejected witness and earlier error" {
    try compare(source, all, .invariant, 4);
    try compare(source, config ++ "Earlier Written Direct Stable\n", .runtime_error, 4);
    const deep = try std.mem.replaceOwned(u8, testing.allocator, source, "tick < 3", "tick < 7");
    defer testing.allocator.free(deep);
    const spec = try std.mem.replaceOwned(u8, testing.allocator, deep, "tick = 2", "tick = 6");
    defer testing.allocator.free(spec);
    try compare(spec, all ++ "CONSTRAINT Bound\n", .invariant, 7);
}

test "history proof excludes continuation and mismatched lexical scopes" {
    var m: th.Model = undefined;
    try th.open_model(&m, source, all ++ "CONSTRAINT Stable\n");
    defer m.deinit();
    try testing.expectEqual(3, m.env.compiled.histories.len);
    try testing.expectEqual(@as(u16, 65535), m.env.compiled.constraints[0].history_idx);
    var ck = try th.init_checker(&m, .{ .continue_on_error = true });
    defer ck.deinit();
    var res = try ck.result(try ck.run());
    defer res.deinit(testing.allocator);
    try testing.expectEqual(0, ck.history.holds);
    try testing.expectEqual(0, ck.history.builds);
    const changed = try std.mem.replaceOwned(u8, testing.allocator, source, "j > i", "j > j");
    defer testing.allocator.free(changed);
    var other: th.Model = undefined;
    try th.open_model(&other, changed, all);
    defer other.deinit();
    try testing.expectEqual(1, other.env.compiled.histories.len);
    try testing.expect(other.env.compiled.histories[0].prefix);
}

test "history proof refuses edits, malformed records and overflowing key dictionaries" {
    var m: th.Model = undefined;
    try th.open_model(&m, source, all);
    defer m.deinit();
    const pool = &m.env.pool;
    const plans = m.env.compiled.histories;
    try testing.expectEqual(3, plans.len);
    const scan = plans[2].scan;
    const fields = [_]u32{ scan.tag, scan.key, scan.payload };
    const get = try pool.mk_str(@intCast(scan.read.?.data));
    const put = try pool.mk_str(@intCast(scan.write.data));
    const x = try pool.mk_int(7);
    const a = try pool.mk_int(1);
    const b = try pool.mk_int(2);
    const first = try pool.promote(try pool.mk_record(&fields, &.{ get, x, a }));
    const last = try pool.promote(try pool.mk_record(&fields, &.{ get, x, b }));
    const reset = try pool.promote(try pool.mk_record(&fields, &.{ put, x, b }));
    const bad = try pool.mk_record(fields[0..2], &.{ get, x });
    const h = try pool.promote(try pool.mk_tuple(&.{ first, last }));
    const child = try pool.mk_tuple_append(h, last);
    var s: Summary = .{};
    try testing.expect(!try s.prove(pool, &plans[2], h, child, x, b));
    try testing.expect(try s.prove(pool, &plans[2], h, child, x, a));
    try testing.expect(try s.prove(pool, &plans[0], h, child, x, b));
    try testing.expectEqual(1, s.builds);
    const write = try pool.mk_tuple_append(h, reset);
    try testing.expect(!try s.prove(pool, &plans[0], h, write, x, a));
    try testing.expect(try s.prove(pool, &plans[0], h, write, x, b));
    try testing.expect(!try s.prove(pool, &plans[2], h, write, x, b));
    const after = try pool.promote(write);
    try testing.expect(try s.prove(pool, &plans[2], after, try pool.mk_tuple_append(
        after,
        last,
    ), x, b));
    for ([_]Id{
        try pool.mk_tuple_tail(h),
        try pool.mk_tuple(&.{ first, first }),
        try pool.mk_tuple_append(child, last),
        try pool.mk_tuple(&.{ last, first, last }),
        try pool.mk_tuple_append(h, bad),
        try pool.mk_tuple_append(h, a),
    }) |other| try testing.expect(!try s.prove(pool, &plans[0], h, other, x, b));
    var rows: [17]Id = undefined;
    for (&rows, 0..) |*r, i| {
        r.* = try pool.mk_record(&fields, &.{ get, try pool.mk_int(@intCast(i)), b });
    }
    const many = try pool.promote(try pool.mk_tuple(&rows));
    const more = try pool.mk_tuple_append(many, last);
    try testing.expect(!try s.prove(pool, &plans[2], many, more, x, b));
}

const orbit_source =
    \\---- MODULE OrbitEvents ----
    \\EXTENDS Naturals, Sequences, TLC
    \\CONSTANTS Keys, Data
    \\VARIABLE log
    \\Perm == Permutations(Keys) \cup Permutations(Data)
    \\Init == log = <<>>
    \\Next == \E k \in Keys, v \in Data : log' = Append(log,[key |-> k, datum |-> v])
    \\Bound == Len(log) <= 4
    \\====
;
const orbit_config = "CONSTANTS Keys = {a,b,c} Data = {x,y,z}\n" ++
    "INIT Init\nNEXT Next\nSYMMETRY Perm\nCONSTRAINT Bound\n";
const Checker = @import("general_bfs.zig").Checker;

fn check_lanes(d: *DirectSym, src: *const lazy.Source, lid: u32) !void {
    assert(d.lazy.source == src);
    assert(d.small_m >= 2);
    const vid = src.leaves.val_of(lid);
    const pm = try lazy.premix(d, 0, lid);
    const direct = (try d.orb_eval_value(src.gpa, src.pool, vid)).?;
    for (0..d.small_m) |p| {
        const ref = DirectSym.flat_premix(d.orb_res_fp(direct, p));
        try testing.expectEqual(ref.lo, pm.lo[p]);
        try testing.expectEqual(ref.hi, pm.hi[p]);
    }
    for (d.small_m..sym.pad_group_m(d.small_m)) |p| {
        try testing.expectEqual(0, pm.lo[p]);
        try testing.expectEqual(0, pm.hi[p]);
    }
}

fn check_collision(ck: *Checker, src: *const lazy.Source, old: u32, new: u32) !void {
    assert(old != new);
    assert(DirectSym.term_cache_idx(0, old) == DirectSym.term_cache_idx(0, new));
    const d = &ck.direct_sym;
    const plan = &ck.packed_sym;
    const schema = &ck.packed_schema;
    d.begin_level();
    const delta = try d.packed_orbit_delta_fp(src, schema, plan, null, 0, &.{old}, &.{new});
    try testing.expectEqual(1, delta.changed_mask);
    try testing.expectEqual(row.SlotMask{ 1, 0, 0, 0 }, delta.dirty_mask);
    const full = try d.packed_orbit_full_fp(src, schema, plan, &.{new});
    try testing.expect(full.eql(delta.fp));
    var scratch: DirectSym.FlatAcc = undefined;
    d.lazy.source = src;
    defer d.lazy.source = null;
    try d.flat_delta_leaf_uncached(plan, null, 0, old, new, &d.orbit_parent_flat, &scratch);
    try testing.expect(DirectSym.min_orbit_acc_flat(&scratch, d.small_m).eql(full));
}

test "history proof lazy lanes match full orbits through eviction and colliding terms" {
    var m: th.Model = undefined;
    try th.open_model(&m, orbit_source, orbit_config);
    defer m.deinit();
    var ck = try th.init_checker(&m, .{ .workers = 1 });
    defer ck.deinit();
    const d = &ck.direct_sym;
    try d.lazy.allocate(ck.gpa, 1);
    const result = try ck.run();
    try testing.expectEqual(types.CheckStatus.ok, result.status);
    try testing.expect(ck.packed_sym.flat_active);
    try testing.expectEqual(36, d.small_m);
    try testing.expectEqual(1, d.lazy.keys.len);
    try testing.expect(d.lazy.hits > 0);
    const src: lazy.Source = .{ .pool = &m.env.pool, .gpa = ck.gpa, .leaves = &ck.packed_leaves };
    const pool = src.pool;
    var seen: [DirectSym.term_cache_size]u32 = @splat(row.leaf_none);
    var collided = false;
    var siblings: usize = 0;
    for (src.leaves.val_ids.items, 0..) |vid, i| {
        const lid: u32 = @intCast(i);
        const desc = DirectSym.packed_leaf_orb(&ck.packed_sym, null, lid);
        if (desc.src != .lazy) continue;
        const idx = DirectSym.term_cache_idx(0, lid);
        if (!collided and seen[idx] != row.leaf_none) {
            try check_collision(&ck, &src, seen[idx], lid);
            collided = true;
        }
        seen[idx] = lid;
        d.lazy.source = &src;
        defer d.lazy.source = null;
        const e = pool.get(vid);
        if (e.tag == .tuple and e.n > 0) {
            const parent = try pool.mk_tuple(pool.kids_slice(vid)[0 .. e.n - 1]);
            const old = (try src.leaves.lookup_frozen(pool, parent)).?;
            d.lazy.in_delta = true;
            if (d.orbit_parent_slots_len == 0 or d.orbit_parent_slots[0] != old) {
                d.lazy.prefixes.clearRetainingCapacity();
            } else siblings += 1;
            d.orbit_parent_slots_len = 1;
            d.orbit_parent_slots[0] = old;
        }
        try check_lanes(d, &src, lid);
        d.lazy.in_delta = false;
    }
    try testing.expect(collided);
    try testing.expect(siblings > 0);
}

test "history proof keeps promoted leaf identities independent of ephemeral scratch reuse" {
    var m: th.Model = undefined;
    try th.open_model(&m, orbit_source, orbit_config);
    defer m.deinit();
    var ck = try th.init_checker(&m, .{});
    defer ck.deinit();
    try ck.load_symmetry();
    const d = &ck.direct_sym;
    const pool = &m.env.pool;
    const gpa = ck.gpa;
    const x = try pool.mk_model(m.strings.lookup("x").?);
    const y = try pool.mk_model(m.strings.lookup("y").?);
    var local: sym.WorkerLocalSym = .{};
    defer local.deinit(gpa);
    var worker: row.WorkerLeafBuf = .empty;
    defer worker.deinit(gpa);
    var plan = &ck.packed_sym;
    plan.active = true;
    plan.m = d.small_m;
    const src: lazy.Source = .{
        .gpa = gpa,
        .pool = pool,
        .leaves = &ck.packed_leaves,
        .worker = &worker,
    };
    d.lazy.source = &src;
    defer d.lazy.source = null;
    var scratch: Id = value.none;
    for ([_]Id{ x, y }, 0..) |atom, i| {
        m.env.reset_scratch();
        worker.clear_ephem();
        local.clear_ephem();
        const vid = try pool.mk_tuple(&.{atom});
        if (i != 0) try testing.expectEqual(scratch, vid);
        scratch = vid;
        const fp = try pool.value_fp(vid);
        const lid = try worker.append_ephem(gpa, vid, fp);
        try testing.expect(try local.append_orbit(true, gpa, d, pool, vid));
        const raw = try lazy.raw(d, plan, &local, lid);
        const pm = try lazy.premix(d, 0, lid);
        const full = (try d.orb_eval_value(gpa, pool, vid)).?;
        for (0..plan.m) |p| {
            const ref = d.orb_res_fp(full, p);
            try testing.expect(ref.eql(d.packed_orb_slice(plan, &local, raw)[p]));
            try testing.expectEqual(DirectSym.flat_premix(ref).lo, pm.lo[p]);
            try testing.expectEqual(DirectSym.flat_premix(ref).hi, pm.hi[p]);
        }
        try local.promote_ephem(gpa, 0, plan.m);
        const global = try ck.packed_leaves.intern_master(gpa, pool, vid);
        try plan.copy_from_worker(gpa, &local, i);
        try testing.expectEqual(i, global);
    }
    m.env.reset_scratch();
    local.reset();
    worker.reset();
    for (0..2) |i| try check_lanes(d, &src, @intCast(i));
    const inf = try pool.mk_seq_set(try pool.mk_interval(1, 2));
    const invalid = try pool.mk_tuple(&.{ x, inf });
    try testing.expect(!try local.append_orbit(false, gpa, d, pool, invalid));
    try testing.expectEqual(0, local.orbs.items.len);
}
