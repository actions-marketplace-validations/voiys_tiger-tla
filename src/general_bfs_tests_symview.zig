//! Packed keys must preserve the observable projection of the least whole image.
const std = @import("std");
const testing = std.testing;
const th = @import("general_bfs_test_helpers.zig");
const types = @import("types.zig");

const cfg = "INIT Init\nNEXT Next\nSYMMETRY Sym\nVIEW V\nCONSTANT S = {a,b,c}\n";
const header = "EXTENDS TLC, Naturals\nCONSTANT S\nSym == Permutations(S)\n";

fn parity(
    src: []const u8,
    config: []const u8,
    status: types.CheckStatus,
    mode: enum { regular, bitset, escape, fallback },
) !void {
    var model: th.Model = undefined;
    try th.open_model(&model, src, config);
    defer model.deinit();
    var reference = try model.check(.{ .exact_keys = true });
    defer reference.deinit(testing.allocator);
    try testing.expectEqual(status, reference.status);
    for ([_]u32{ 1, 4 }) |workers| {
        var ck = try th.init_checker(&model, .{ .workers = workers });
        defer ck.deinit();
        ck.parallel_min_frontier = 1;
        var r = try ck.result(try ck.run());
        defer r.deinit(testing.allocator);
        try th.expect_results_exact(&reference, &r);
        switch (mode) {
            .fallback => try testing.expect(!ck.packed_active),
            .escape => try testing.expect(ck.packed_disabled or ck.packed_restarts > 0),
            .bitset, .regular => {
                try testing.expect(ck.packed_active);
                try testing.expect(ck.packed_sym.view != null);
                if (mode == .bitset) try testing.expect(ck.packed_schema.has_raw_slots);
            },
        }
    }
}

test "packed VIEW hidden moving prefix and suffix, repeated aliases, reversed order" {
    const src = "---- MODULE Nested ----\n" ++ header ++
        \\VARIABLES z,y,x
        \\Pair == <<y,y>>
        \\V == <<y, <<Pair, y>>, Pair>>
        \\Init == y \in S /\ x = <<y>> /\ z = y
        \\Next == x[1] = y /\ y' \in S \ {y} /\ UNCHANGED <<x,z>>
        \\====
    ;
    try parity(src, cfg, .deadlock, .regular);
}

test "packed VIEW hidden counter and ack map still trigger incremental invariant" {
    const src = "---- MODULE Hidden ----\n" ++ header ++
        \\VARIABLES x,y,acked,counter
        \\V == <<y,x,y>>
        \\Init == x \in S /\ y = 0 /\ acked = [i \in 1..1 |-> FALSE] /\ counter = 0
        \\Next == y' = 1 /\ counter' = counter + 1 /\ UNCHANGED x
        \\        /\ acked' = [acked EXCEPT ![1] = TRUE]
        \\LeaderHasAllAckedValues == ~acked[1]
        \\====
    ;
    try parity(src, cfg ++ "INVARIANT LeaderHasAllAckedValues\n", .invariant, .regular);
}

test "packed VIEW seen projection cannot suppress excluded invariant checks" {
    const src = "---- MODULE ViewCons ----\n" ++ header ++
        \\VARIABLES x,y
        \\V == x
        \\Init == x \in S /\ y = 0
        \\Next == x' = x /\ y' = 1
        \\C == y = 0
        \\Inv == y = 0
        \\====
    ;
    try parity(src, cfg ++ "CONSTRAINT C\nINVARIANT Inv\n", .invariant, .regular);
}

test "packed VIEW top-level bitset ordering and nested server sets" {
    const src = "---- MODULE Votes ----\n" ++ header ++
        \\VARIABLES x,y,votes
        \\V == <<y, votes, y>>
        \\Init == x \in SUBSET S /\ y \in S /\ votes = [i \in S |-> {}]
        \\Next == \E i \in S : /\ votes' = [votes EXCEPT ![i] = x]
        \\                     /\ UNCHANGED <<x,y>>
        \\TypeOK == x \in SUBSET S /\ votes \in [S -> SUBSET S]
        \\====
    ;
    try parity(src, cfg ++ "INVARIANT TypeOK\n", .ok, .bitset);
}

test "packed VIEW nested function domains and record fields follow normalized order" {
    const src = "---- MODULE Maps ----\n" ++ header ++
        \\VARIABLES x,y,z
        \\V == <<z, <<y,z>>>>
        \\Init == /\ y \in S /\ z \in S
        \\        /\ x = [i \in S |-> [v |-> <<i,y>>, u |-> [j \in S |-> j = i]]]
        \\Next == /\ z' \in S /\ y' \in S
        \\        /\ x' = [x EXCEPT ![z].v = <<z,y>>]
        \\====
    ;
    try parity(src, cfg, .ok, .regular);
}

test "packed VIEW shape escape retries from initials and unsafe expressions decline" {
    const first = "---- MODULE Escape ----\n" ++ header ++
        "VARIABLES x,y\nInit == y \\in S /\\ x = <<y>>\n" ++
        "Next == x = <<y>> /\\ x' = <<y,y>> /\\ UNCHANGED y\n";
    try parity(first ++ "V == x\n====\n", cfg, .deadlock, .escape);
    try parity(first ++ "V == <<x, IF TRUE THEN y ELSE x>>\n====\n", cfg, .deadlock, .fallback);
    const open = "---- MODULE Open ----\n" ++ header ++
        "VARIABLES x,y\nInit == y \\in S /\\ x = [i \\in {y} |-> i]\n" ++
        "Next == UNCHANGED <<x,y>>\nV == y\n====\n";
    try parity(open, cfg, .ok, .fallback);
}

test "packed VIEW shadow all 72 raw three-atom set and scalar projections" {
    const src = "---- MODULE Shadow ----\n" ++ header ++
        \\VARIABLES z,y,x
        \\V == <<y, <<y,y>>>>
        \\Init == x \in SUBSET S /\ y \in S /\ z = y
        \\Next == UNCHANGED <<x,y,z>>
        \\TypeOK == x \in SUBSET S
        \\====
    ;
    const hash = @import("general_bfs_fast_fpset.zig");
    const view = @import("general_bfs_psym_view.zig");
    const Direct = @import("general_bfs_dsym.zig").DirectSym;
    var m: th.Model = undefined;
    try th.open_model(&m, src, cfg ++ "INVARIANT TypeOK\n");
    defer m.deinit();
    var ck = try th.init_checker(&m, .{});
    defer ck.deinit();
    try ck.load_symmetry();
    try testing.expect(try ck.run_initial_phase() == null);
    const schema = &ck.packed_schema;
    try testing.expect(ck.packed_active and schema.has_raw_slots);
    try testing.expectEqual(3, schema.total_slots);
    try testing.expectEqual(2, schema.view_var_mask);
    try testing.expect(schema.slot_is_raw[0]);
    const ds = &ck.direct_sym;
    var lids: [3]u32 = undefined;
    for (&lids, 0..) |*lid, i| {
        const id = try m.env.pool.mk_model(ds.elem_strs[i]);
        lid.* = try ck.packed_leaves.intern_master(ck.gpa, &m.env.pool, id);
    }
    try testing.expect(try ck.packed_sym.sync_global_leaves(
        ck.gpa,
        &ck.packed_leaves,
        ds,
        &m.env.pool,
    ));
    for (0..8) |bits| {
        for (lids, 0..) |y, yi| {
            // The least set of size k is {0,..,k-1}. Its stabilizer sends
            // members to 0 and nonmembers to k. The suffix z cannot affect y.
            const member = (bits & (@as(usize, 1) << @intCast(yi))) != 0;
            const least = if (member) 0 else @popCount(bits);
            const pm = Direct.flat_premix(ds.elem_fps[least]);
            const expected = hash.mix128(hash.var_term128(1, pm));
            for (lids) |z| {
                const fp = try view.fingerprint(
                    &ck,
                    schema,
                    &ck.packed_leaves,
                    &ck.packed_sym,
                    null,
                    null,
                    &.{ @intCast(bits), y, z },
                );
                try testing.expect(expected.eql(fp));
            }
        }
    }
}
