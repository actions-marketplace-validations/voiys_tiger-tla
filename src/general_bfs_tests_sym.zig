//! DirectSym exactness, orbit invariance, Feistel kernel, and packed orbit-delta tests.
const std = @import("std");
const assert = std.debug.assert;
const testing = std.testing;
const eval = @import("eval.zig");
const fast_fpset_mod = @import("general_bfs_fast_fpset.zig");
const fpset_mod = @import("general_bfs_fpset.zig");
const general_bfs = @import("general_bfs.zig");
const intern = @import("intern.zig");
const th = @import("general_bfs_test_helpers.zig");
const types = @import("types.zig");
const value = @import("value.zig");
const ValueId = value.ValueId;
const ModelEnv = eval.ModelEnv;
const none = value.none;
const no_parent = fpset_mod.no_parent;
const mix128 = fast_fpset_mod.mix128;
const fp128_add = fast_fpset_mod.fp128_add;
const Checker = general_bfs.Checker;
const DirectSym = general_bfs.DirectSym;
const max_sym_elems = general_bfs.max_sym_elems;

fn brute_canonical_direct(
    checker: *Checker,
    base: []const ValueId,
    ds: *DirectSym,
    out: []ValueId,
) !void {
    assert(base.len == out.len);
    assert(base.len == checker.n);
    assert(ds.block_count == 1 or ds.block_count == 2);
    const n0 = ds.block_len[0];
    const n1 = ds.block_len[1];
    assert(n0 == 2 or n0 == 4);
    if (ds.block_count == 2) assert(n1 == 3);
    @memcpy(out, base);
    try checker.perm_order.resize(checker.gpa, base.len);
    for (checker.perm_order.items, 0..) |*slot, i| slot.* = @intCast(i);
    checker.canonical_order(base);
    // Use the independent explicit-map builder so scatter errors cannot cancel out.
    assert(checker.perms.items.len == 0);
    try checker.perms.append(checker.gpa, .empty);
    defer {
        checker.perm_memo.clear();
        checker.perms.items[0].deinit(checker.gpa);
        checker.perms.clearRetainingCapacity();
    }
    var p0 = [4]u8{ 0, 1, 2, 3 };
    var cand: [8]ValueId = undefined;
    var first0 = true;
    while (first0 or next_perm_u8(p0[0..n0])) {
        first0 = false;
        var p1 = [3]u8{ 0, 1, 2 };
        var first1 = true;
        while (first1 or (ds.block_count == 2 and next_perm_u8(&p1))) {
            first1 = false;
            var fwd: [max_sym_elems]u8 = @splat(0);
            for (p0[0..n0], 0..) |t, u| fwd[ds.block_off[0] + u] = t;
            if (ds.block_count == 2) {
                for (p1, 0..) |t, u| fwd[ds.block_off[1] + u] = t;
            }
            checker.perm_memo.clear();
            for (fwd[0..ds.elem_count], 0..) |t, i| {
                const off = ds.block_off[ds.elem_block[i]];
                try checker.perms.items[0].put(checker.gpa, ds.elem_strs[i], ds.elem_strs[off + t]);
            }
            for (base, 0..) |v, i| cand[i] = try checker.permute(v, 0);
            for (checker.perm_order.items) |slot| {
                const cmp = try checker.env.pool.value_cmp(cand[slot], out[slot]);
                if (cmp == .lt) {
                    @memcpy(out, cand[0..base.len]);
                    break;
                }
                if (cmp == .gt) break;
            }
        }
    }
}

fn next_perm_u8(a: []u8) bool {
    assert(a.len >= 2);
    assert(a.len <= 16);
    var i: usize = a.len - 1;
    while (i > 0 and a[i - 1] >= a[i]) i -= 1;
    if (i == 0) return false;
    var j: usize = a.len - 1;
    while (a[j] <= a[i - 1]) j -= 1;
    std.mem.swap(u8, &a[i - 1], &a[j]);
    std.mem.reverse(u8, a[i..]);
    assert(i > 0);
    return true;
}

fn make_rand_sym_state(
    pool: *value.ValuePool,
    rnd: std.Random,
    a_mvs: [4]ValueId,
    b_mvs: [3]ValueId,
    fixed_mv: ValueId,
    f_names: [3]intern.StrId,
    out: *[6]ValueId,
) !void {
    assert(a_mvs[0] != none);
    assert(b_mvs[0] != none);
    assert(fixed_mv != none);
    // Var 0: scalar model value from A or integer
    out[0] = if (rnd.boolean())
        a_mvs[rnd.uintLessThan(usize, 4)]
    else
        try pool.mk_int(rnd.intRangeAtMost(i64, 0, 2));
    // Var 1: subset of A union B
    var sbuf: [7]ValueId = undefined;
    var sn: usize = 0;
    for (a_mvs) |mv| if (rnd.boolean()) {
        sbuf[sn] = mv;
        sn += 1;
    };
    for (b_mvs) |mv| if (rnd.boolean()) {
        sbuf[sn] = mv;
        sn += 1;
    };
    out[1] = try pool.mk_set(sbuf[0..sn]);
    // Var 2: function [A \cup {fixed} -> 0..2] (Fast Case 4)
    var k2 = [5]ValueId{ a_mvs[0], a_mvs[1], a_mvs[2], a_mvs[3], fixed_mv };
    var v2: [5]ValueId = undefined;
    for (&v2) |*slot| slot.* = try pool.mk_int(rnd.intRangeAtMost(i64, 0, 2));
    out[2] = try pool.mk_fcn_pairs(&k2, &v2);
    // Var 3: function [B -> A] (cross-block function!)
    var v3: [3]ValueId = undefined;
    for (&v3) |*slot| slot.* = a_mvs[rnd.uintLessThan(usize, 4)];
    out[3] = try pool.mk_fcn_pairs(&b_mvs, &v3);
    // Var 4: set of records {[a |-> a_mv, b |-> b_mv, k |-> int]}
    var rbuf: [3]ValueId = undefined;
    const rn = rnd.intRangeAtMost(usize, 0, 3);
    for (0..rn) |i| {
        const rv = [3]ValueId{
            a_mvs[rnd.uintLessThan(usize, 4)],
            b_mvs[rnd.uintLessThan(usize, 3)],
            try pool.mk_int(rnd.intRangeAtMost(i64, 0, 1)),
        };
        rbuf[i] = try pool.mk_record(&f_names, &rv);
    }
    out[4] = try pool.mk_set(rbuf[0..rn]);
    // Var 5: nested function [B -> [A -> 0..1]]
    var v5: [3]ValueId = undefined;
    for (&v5) |*outer| {
        var inner_v: [4]ValueId = undefined;
        for (&inner_v) |*iv| iv.* = try pool.mk_int(rnd.intRangeAtMost(i64, 0, 1));
        outer.* = try pool.mk_fcn_pairs(&a_mvs, &inner_v);
    }
    out[5] = try pool.mk_fcn_pairs(&b_mvs, &v5);
}

const direct_sym_src =
    \\---- MODULE DirectSymSym43 ----
    \\EXTENDS TLC
    \\CONSTANTS A, B, Fix
    \\VARIABLES v0, v1, v2, v3, v4, v5
    \\Sym == Permutations(A) \cup Permutations(B)
    \\Init == v0 = 0 /\ v1 = {} /\ v2 = [x \in A |-> 0] /\ v3 = [x \in B |-> Fix]
    \\        /\ v4 = [ka |-> 0, kb |-> 0, kn |-> 0] /\ v5 = 0
    \\Projection == <<v1, v2, v3, v4>>
    \\Next == UNCHANGED <<v0, v1, v2, v3, v4, v5>>
    \\====
;
const direct_sym_cfg =
    \\CONSTANTS
    \\  A = {a1, a2, a3, a4}
    \\  B = {b1, b2, b3}
    \\  Fix = fix0
    \\INIT Init
    \\NEXT Next
    \\SYMMETRY Sym
    \\
;

/// Model values for the `direct_sym_src` constants: A = a1..a4, B = b1..b3, Fix, record keys.
fn sym_atoms(env: *ModelEnv) !struct { [4]ValueId, [3]ValueId, ValueId, [3]intern.StrId } {
    assert(env.frozen);
    const pool = &env.pool;
    var a_mvs: [4]ValueId = undefined;
    var b_mvs: [3]ValueId = undefined;
    for ([_][]const u8{ "a1", "a2", "a3", "a4" }, 0..) |nm, i| {
        a_mvs[i] = try pool.mk_model(env.strings.lookup(nm).?);
    }
    for ([_][]const u8{ "b1", "b2", "b3" }, 0..) |nm, i| {
        b_mvs[i] = try pool.mk_model(env.strings.lookup(nm).?);
    }
    const fixed_mv = try pool.mk_model(env.strings.lookup("fix0").?);
    const keys = [3]intern.StrId{
        env.strings.lookup("ka").?,
        env.strings.lookup("kb").?,
        env.strings.lookup("kn").?,
    };
    assert(a_mvs[0] != a_mvs[1]);
    assert(a_mvs[0] != b_mvs[0]);
    return .{ a_mvs, b_mvs, fixed_mv, keys };
}

test "DirectSym exactness oracle matches brute-force over all 144 perms of Sym(4) x Sym(3)" {
    var model: th.Model = undefined;
    try th.open_model(&model, direct_sym_src, direct_sym_cfg);
    defer model.deinit();
    var checker = try th.init_checker(&model, .{});
    defer checker.deinit();
    try checker.load_symmetry();
    try testing.expect(checker.direct_sym.active());
    try testing.expectEqual(@as(usize, 0), checker.perms.items.len);
    const pool = &model.env.pool;
    const a_mvs, const b_mvs, const fixed_mv, const f_names = try sym_atoms(&model.env);
    var prng = std.Random.DefaultPrng.init(0x51AA_04AC1E);
    const rnd = prng.random();
    var trial: u32 = 0;
    while (trial < 200) : (trial += 1) {
        var st: [6]ValueId = undefined;
        try make_rand_sym_state(pool, rnd, a_mvs, b_mvs, fixed_mv, f_names, &st);
        const fast_res = try checker.direct_sym.canonicalize(&checker, &st);
        var fast_copy: [6]ValueId = undefined;
        @memcpy(&fast_copy, fast_res);
        var brute_res: [6]ValueId = undefined;
        try brute_canonical_direct(&checker, &st, &checker.direct_sym, &brute_res);
        for (0..6) |i| {
            try testing.expectEqual(
                std.math.Order.eq,
                try pool.value_cmp(fast_copy[i], brute_res[i]),
            );
        }
        model.env.reset_scratch();
    }
}

test "DirectSym handles Sym(9) (362,880 > sym_group_max) without truncation" {
    const src =
        \\---- MODULE Sym9Large ----
        \\EXTENDS TLC, Naturals, FiniteSets
        \\CONSTANT Nodes
        \\VARIABLES active, leader
        \\Sym == Permutations(Nodes)
        \\Init == active = {} /\ leader \in Nodes
        \\Next == /\ Cardinality(active) < 3
        \\        /\ \E n \in Nodes \ active : active' = active \cup {n} /\ UNCHANGED leader
        \\====
    ;
    const cfg =
        \\CONSTANT Nodes = {n1, n2, n3, n4, n5, n6, n7, n8, n9}
        \\INIT Init
        \\NEXT Next
        \\SYMMETRY Sym
        \\CHECK_DEADLOCK FALSE
        \\
    ;
    var model: th.Model = undefined;
    try th.open_model(&model, src, cfg);
    defer model.deinit();
    var res = try model.check(.{ .check_deadlock = false });
    defer res.deinit(testing.allocator);
    try testing.expectEqual(types.CheckStatus.ok, res.status);
    // Up to symmetry of 9 nodes:
    // |active|=0: 1 (leader outside)
    // |active|=1: 2 (leader in active, or outside)
    // |active|=2: 2 (leader in active, or outside)
    // |active|=3: 2 (leader in active, or outside)
    // Total distinct states = 1 + 2 + 2 + 2 = 7!
    try testing.expectEqual(@as(u64, 7), res.distinct);
}

test "DirectSym.canonical_fp full 144-perm orbit invariance and ties (Sym(4) x Sym(3))" {
    var model: th.Model = undefined;
    try th.open_model(&model, direct_sym_src, direct_sym_cfg);
    defer model.deinit();
    var checker = try th.init_checker(&model, .{});
    defer checker.deinit();
    try checker.load_symmetry();
    try testing.expect(checker.direct_sym.active());
    const pool = &model.env.pool;
    const a_mvs, const b_mvs, const fixed_mv, const f_names = try sym_atoms(&model.env);
    const r0 = try pool.mk_record(&f_names, &.{ a_mvs[0], b_mvs[0], try pool.mk_int(1) });
    const r1 = try pool.mk_record(&f_names, &.{ a_mvs[1], b_mvs[0], try pool.mk_int(1) });
    const tied_st = [6]ValueId{
        a_mvs[2],
        try pool.mk_set(&.{ a_mvs[0], a_mvs[1] }),
        try pool.mk_fcn_pairs(&a_mvs, &.{
            try pool.mk_int(1),
            try pool.mk_int(1),
            try pool.mk_int(2),
            try pool.mk_int(0),
        }),
        try pool.mk_fcn_pairs(&b_mvs, &.{ a_mvs[0], a_mvs[1], a_mvs[0] }),
        try pool.mk_set(&.{ r0, r1 }),
        try pool.mk_int(7),
    };
    const tied_diff = [6]ValueId{
        a_mvs[0],
        tied_st[1],
        tied_st[2],
        tied_st[3],
        tied_st[4],
        tied_st[5],
    };
    const fp_a = (try checker.direct_sym.canonical_fp(&checker, &tied_st)).?;
    const fp_diff = (try checker.direct_sym.canonical_fp(&checker, &tied_diff)).?;
    try testing.expect(!value.Fp128.eql(fp_a, fp_diff));
    var prng = std.Random.DefaultPrng.init(0xD1AE_C704);
    const rnd = prng.random();
    var trial: u32 = 0;
    while (trial < 16) : (trial += 1) {
        var st: [6]ValueId = undefined;
        if (trial == 0) {
            st = tied_st;
        } else {
            try make_rand_sym_state(pool, rnd, a_mvs, b_mvs, fixed_mv, f_names, &st);
        }
        const ref_fp = (try checker.direct_sym.canonical_fp(&checker, &st)).?;
        var pa = [4]u8{ 0, 1, 2, 3 };
        var cont_a = true;
        while (cont_a) : (cont_a = next_perm_u8(&pa)) {
            var pb = [3]u8{ 0, 1, 2 };
            var cont_b = true;
            while (cont_b) : (cont_b = next_perm_u8(&pb)) {
                var fwd: [max_sym_elems]u8 = @splat(0);
                const off0 = checker.direct_sym.block_off[0];
                const off1 = checker.direct_sym.block_off[1];
                for (pa, 0..) |pv, idx| fwd[off0 + idx] = pv;
                for (pb, 0..) |pv, idx| fwd[off1 + idx] = pv;
                var pst: [6]ValueId = undefined;
                for (0..6) |vi| {
                    pst[vi] = try checker.direct_sym.permute_fwd(&checker, st[vi], &fwd);
                }
                const perm_fp = (try checker.direct_sym.canonical_fp(&checker, &pst)).?;
                try testing.expect(value.Fp128.eql(ref_fp, perm_fp));
            }
        }
        model.env.reset_scratch();
    }
}

test "DirectSym.canonical_fp {1,2} vs 1..2 parity and multi-block state count parity" {
    const src =
        \\---- MODULE DirectSymParity ----
        \\EXTENDS TLC, Integers, FiniteSets
        \\CONSTANTS Replicas, Values, NoneVal
        \\VARIABLES msgs, dec, last, domv
        \\Sym == Permutations(Replicas) \cup Permutations(Values)
        \\Init ==
        \\  /\ msgs = {}
        \\  /\ dec = NoneVal
        \\  /\ last = [r \in Replicas |-> 0]
        \\  /\ domv = 1..2
        \\Next ==
        \\  \E r \in Replicas, v \in Values :
        \\    /\ last[r] < 1
        \\    /\ Cardinality(msgs) < 3
        \\    /\ msgs' = msgs \cup {[acc |-> r, val |-> v, b |-> last[r] + 1]}
        \\    /\ last' = [last EXCEPT ![r] = @ + 1]
        \\    /\ dec' = IF dec = NoneVal THEN v ELSE dec
        \\    /\ domv' = IF msgs = {} THEN {1, 2} ELSE 1..2
        \\====
    ;
    const cfg =
        \\CONSTANTS
        \\  Replicas = {r1, r2, r3, r4}
        \\  Values = {v1, v2, v3}
        \\  NoneVal = none0
        \\INIT Init
        \\NEXT Next
        \\SYMMETRY Sym
        \\CHECK_DEADLOCK FALSE
        \\
    ;
    var model: th.Model = undefined;
    try th.open_model(&model, src, cfg);
    defer model.deinit();
    const gpa = testing.allocator;
    var res_fast = try model.check(.{ .check_deadlock = false });
    defer res_fast.deinit(gpa);
    var res_exact = try model.check(.{ .check_deadlock = false, .exact_keys = true });
    defer res_exact.deinit(gpa);
    try th.expect_results_exact(&res_fast, &res_exact);
    var ck = try th.init_checker(&model, .{});
    defer ck.deinit();
    try ck.load_symmetry();
    const pool = &model.env.pool;
    const r1 = try pool.mk_model(model.env.strings.lookup("r1").?);
    const r2 = try pool.mk_model(model.env.strings.lookup("r2").?);
    const iv = try pool.mk_interval(1, 2);
    const sv = try pool.mk_set(&.{ try pool.mk_int(1), try pool.mk_int(2) });
    const k_none = try pool.mk_model(model.env.strings.lookup("none0").?);
    const z0 = try pool.mk_int(0);
    const fn_zero = try pool.mk_fcn_pairs(&.{ r1, r2 }, &.{ z0, z0 });
    const row_iv = [4]ValueId{ try pool.mk_tuple(&.{ iv, r1 }), k_none, fn_zero, iv };
    const row_sv = [4]ValueId{ try pool.mk_tuple(&.{ sv, r2 }), k_none, fn_zero, sv };
    const fp_iv = (try ck.direct_sym.canonical_fp(&ck, &row_iv)).?;
    const fp_sv = (try ck.direct_sym.canonical_fp(&ck, &row_sv)).?;
    try testing.expect(value.Fp128.eql(fp_iv, fp_sv));
}

test "general_bfs: mix128 Feistel step has no 2-bit alternating kernel" {
    const pats = [_]u64{
        0x0000_0000_0000_0000,
        0x5555_5555_5555_5555,
        0xAAAA_AAAA_AAAA_AAAA,
        0xFFFF_FFFF_FFFF_FFFF,
    };
    var outs: [4]value.Fp128 = undefined;
    for (pats, 0..) |pat, i| {
        outs[i] = mix128(.{ .lo = pat, .hi = pat });
    }
    for (0..4) |i| {
        for (i + 1..4) |j| {
            try testing.expect(!outs[i].eql(outs[j]));
        }
    }
}

test "DirectSym: flat_term and flat_premix are bijective with no 2-bit kernel collision" {
    const basis: value.Fp128 = .{ .lo = 0x9e3779b97f4a7c15, .hi = 0xbf58476d1ce4e5b9 };
    const kernel_pats = [_]value.Fp128{
        .{ .lo = 0x0000_0000_0000_0000, .hi = 0x0000_0000_0000_0000 },
        .{ .lo = 0x5555_5555_5555_5555, .hi = 0xAAAA_AAAA_AAAA_AAAA },
        .{ .lo = 0xAAAA_AAAA_AAAA_AAAA, .hi = 0x5555_5555_5555_5555 },
        .{ .lo = 0xFFFF_FFFF_FFFF_FFFF, .hi = 0xFFFF_FFFF_FFFF_FFFF },
        .{ .lo = 0x5555_5555_5555_5555, .hi = 0x5555_5555_5555_5555 },
        .{ .lo = 0xAAAA_AAAA_AAAA_AAAA, .hi = 0xAAAA_AAAA_AAAA_AAAA },
    };
    var premixed: [kernel_pats.len]value.Fp128 = undefined;
    var terms: [kernel_pats.len]value.Fp128 = undefined;
    for (kernel_pats, 0..) |fp, i| {
        premixed[i] = DirectSym.flat_premix(fp);
        terms[i] = DirectSym.flat_term(basis, fp);
    }
    for (0..kernel_pats.len) |i| {
        for (i + 1..kernel_pats.len) |j| {
            try testing.expect(!premixed[i].eql(premixed[j]));
            try testing.expect(!terms[i].eql(terms[j]));
        }
    }
    // Verify exact 2-round Feistel invertibility on 1024 pseudo-random 128-bit inputs.
    var prng = std.Random.DefaultPrng.init(0xF1A7_7E21);
    const rnd = prng.random();
    for (0..1024) |_| {
        const fp: value.Fp128 = .{ .lo = rnd.int(u64), .hi = rnd.int(u64) };
        const pm = DirectSym.flat_premix(fp);
        const inv_hi = pm.hi ^ std.math.rotl(u64, pm.lo, DirectSym.flat_rot_b);
        const inv_lo = pm.lo ^ std.math.rotl(u64, inv_hi, DirectSym.flat_rot_a);
        try testing.expectEqual(fp.lo, inv_lo);
        try testing.expectEqual(fp.hi, inv_hi);
    }
    // Verify SIMD hi-min + exact 128-bit lo tie-break across all group sizes including tails.
    const sizes = [_]usize{ 2, 3, 4, 6, 12, 24, 36, 48 };
    const add_fp: value.Fp128 = .{ .lo = 0x1357_9bdf_2468_ace0, .hi = 0xfedc_ba98_7654_3210 };
    for (sizes) |m| {
        var acc: DirectSym.FlatAcc = .{ .lo = @splat(0), .hi = @splat(0) };
        const tie_hi: u64 = 0x0000_0000_0000_0042 -% add_fp.hi;
        for (0..m) |p| {
            acc.lo[p] = if (p == 0) 0xffff_ffff_ffff_ffff else rnd.int(u64);
            const carry: u64 = @intFromBool((acc.lo[p] +% add_fp.lo) < acc.lo[p]);
            acc.hi[p] = if (p == 0 or p == m - 1 or (p & 3) == 2)
                tie_hi -% carry
            else
                rnd.int(u64);
        }
        var best = fp128_add(.{ .lo = acc.lo[0], .hi = acc.hi[0] }, add_fp);
        for (1..m) |p| {
            const cand = fp128_add(.{ .lo = acc.lo[p], .hi = acc.hi[p] }, add_fp);
            if (cand.hi < best.hi or (cand.hi == best.hi and cand.lo < best.lo)) best = cand;
        }
        const got = DirectSym.min_orbit_acc_flat_add(&acc, m, add_fp);
        try testing.expect(got.eql(mix128(best)));
    }
}

test "DirectSym: cached and factored packed orbit delta matches brute-force canon" {
    const gpa = testing.allocator;
    const src =
        \\---- MODULE DirectSymFlatDelta ----
        \\EXTENDS TLC, Integers, FiniteSets
        \\CONSTANTS P, Q, NoneQ
        \\VARIABLES step, own, msgs
        \\Perm == Permutations(P) \cup Permutations(Q)
        \\Init == step = 0 /\ own = [p \in P |-> NoneQ] /\ msgs = {}
        \\Assign ==
        \\  \E p \in P, q \in Q :
        \\    /\ step < 3
        \\    /\ own[p] = NoneQ
        \\    /\ step' = step + 1
        \\    /\ own' = [own EXCEPT ![p] = q]
        \\    /\ msgs' = msgs \cup {[p |-> p, q |-> q]}
        \\Tick ==
        \\  /\ step < 3
        \\  /\ step' = step + 1
        \\  /\ UNCHANGED <<own, msgs>>
        \\Next == Assign \/ Tick
        \\====
    ;
    const cfg =
        \\CONSTANTS
        \\  P = {p1, p2, p3}
        \\  Q = {q1, q2, q3}
        \\  NoneQ = noneq
        \\INIT Init
        \\NEXT Next
        \\SYMMETRY Perm
        \\CHECK_DEADLOCK FALSE
        \\
    ;
    var m_ref: th.Model = undefined;
    try th.open_model(&m_ref, src, cfg);
    defer m_ref.deinit();
    var res_exact = try m_ref.check(.{ .check_deadlock = false, .exact_keys = true });
    defer res_exact.deinit(gpa);
    try testing.expectEqual(types.CheckStatus.ok, res_exact.status);
    try testing.expect(res_exact.distinct > 5);

    var m1: th.Model = undefined;
    try th.open_model(&m1, src, cfg);
    defer m1.deinit();
    const opts1: types.CheckOptions = .{ .check_deadlock = false, .workers = 1 };
    const opts4: types.CheckOptions = .{ .check_deadlock = false, .workers = 4 };
    var c1 = try th.init_checker(&m1, opts1);
    defer c1.deinit();
    const f1 = try c1.run();
    try testing.expectEqual(types.CheckStatus.ok, f1.status);
    try testing.expect(c1.packed_active and c1.packed_sym.flat_active);
    try testing.expectEqual(@as(u32, 36), c1.direct_sym.small_m);
    try testing.expectEqual(res_exact.distinct, @as(u64, c1.count()));

    // Verify delta canonicalization matches full recomputation on cache miss, hit, fixed-only,
    // and adjacent-parent stepping using live depth-1 packed rows.
    {
        var md: th.Model = undefined;
        try th.open_model(&md, src, cfg);
        defer md.deinit();
        var cd = try th.init_checker(
            &md,
            .{ .check_deadlock = false, .workers = 1, .dfid_depth = 2 },
        );
        defer cd.deinit();
        const fd = try cd.run();
        try testing.expectEqual(types.CheckStatus.ok, fd.status);
        try testing.expect(cd.packed_active and cd.packed_sym.flat_active);
        const stride: usize = cd.packed_schema.total_slots;
        const curr = cd.frontier.?.curr_packed.items;
        try testing.expect(curr.len >= 2 * stride);
        const row_a = curr[0..stride];
        const row_b = curr[stride..][0..stride];
        const full_b = try cd.direct_sym.packed_orbit_full_fp(
            &.{ .gpa = gpa, .pool = &cd.env.pool, .leaves = &cd.packed_leaves },
            &cd.packed_schema,
            &cd.packed_sym,
            row_b,
        );
        const full_a = try cd.direct_sym.packed_orbit_full_fp(
            &.{ .gpa = gpa, .pool = &cd.env.pool, .leaves = &cd.packed_leaves },
            &cd.packed_schema,
            &cd.packed_sym,
            row_a,
        );
        cd.direct_sym.orbit_parent_sid = no_parent;
        const d_miss = try cd.direct_sym.packed_orbit_delta_fp(
            &.{ .gpa = gpa, .pool = &cd.env.pool, .leaves = &cd.packed_leaves },
            &cd.packed_schema,
            &cd.packed_sym,
            null,
            0,
            row_a,
            row_b,
        );
        const d_hit = try cd.direct_sym.packed_orbit_delta_fp(
            &.{ .gpa = gpa, .pool = &cd.env.pool, .leaves = &cd.packed_leaves },
            &cd.packed_schema,
            &cd.packed_sym,
            null,
            0,
            row_a,
            row_b,
        );
        // Adjacent-parent stepping (sid 0 -> sid 1) and reverse delta back to row_a.
        const d_step = try cd.direct_sym.packed_orbit_delta_fp(
            &.{ .gpa = gpa, .pool = &cd.env.pool, .leaves = &cd.packed_leaves },
            &cd.packed_schema,
            &cd.packed_sym,
            null,
            1,
            row_b,
            row_a,
        );
        try testing.expect(d_miss.fp.eql(full_b));
        try testing.expect(d_hit.fp.eql(full_b));
        try testing.expect(d_step.fp.eql(full_a));
    }

    var m4: th.Model = undefined;
    try th.open_model(&m4, src, cfg);
    defer m4.deinit();
    var c4 = try th.init_checker(&m4, opts4);
    defer c4.deinit();
    c4.parallel_min_frontier = 4;
    const f4 = try c4.run();
    try testing.expectEqual(types.CheckStatus.ok, f4.status);
    try testing.expect(c4.packed_active and c4.packed_sym.flat_active);
    try testing.expectEqual(res_exact.distinct, @as(u64, c4.count()));
    try testing.expectEqual(c1.generated, c4.generated);
}

test "DirectSym drops support and permutation images on scratch ID reuse" {
    var model: th.Model = undefined;
    try th.open_model(&model, direct_sym_src, direct_sym_cfg);
    defer model.deinit();
    var checker = try th.init_checker(&model, .{});
    defer checker.deinit();
    try checker.load_symmetry();
    const ds = &checker.direct_sym;
    const pool = &model.env.pool;
    const a, const b, const fixed, _ = try sym_atoms(&model.env);
    var fwd: [max_sym_elems]u8 = ds.elem_local;
    std.mem.swap(u8, &fwd[0], &fwd[1]);
    model.env.reset_scratch();
    const root = try pool.mk_tuple(&.{ a[0], fixed });
    var saw = false;
    ds.cell_count = 2;
    ds.cells[0] = .{ .block = 0, .src = 15, .dst = 15 };
    ds.cells[1] = .{ .block = 1, .src = 7, .dst = 7 };
    _ = try ds.scan_sym(&checker, &.{root}, &saw, true);
    try testing.expect(saw);
    try testing.expectEqual(@as(u64, 1), ds.support.get(root).?);
    const img = try ds.permute_fwd(&checker, root, &fwd);
    try testing.expectEqual(a[1], pool.kid(img, 0));
    const nested = try pool.mk_tuple(&.{ root, b[0] });
    const nested_img = try ds.permute_fwd(&checker, nested, &fwd);
    try testing.expectEqual(img, pool.kid(nested_img, 0));
    std.mem.swap(u8, &fwd[4], &fwd[5]);
    const both = try ds.permute_fwd(&checker, nested, &fwd);
    try testing.expectEqual(b[1], pool.kid(both, 1));
    model.env.reset_scratch();
    const changed = try pool.mk_tuple(&.{ b[0], a[1] });
    try testing.expectEqual(root, changed);
    const changed_img = try ds.permute_fwd(&checker, changed, &fwd);
    try testing.expectEqualSlices(ValueId, &.{ b[1], a[0] }, pool.kids_slice(changed_img));
    _ = try ds.scan_sym(&checker, &.{changed}, &saw, true);
    try testing.expectEqual(@as(u64, 18), ds.support.get(changed).?);
    model.env.reset_scratch();
    const reused = try pool.mk_tuple(&.{ fixed, fixed });
    try testing.expectEqual(root, reused);
    saw = false;
    _ = try ds.scan_sym(&checker, &.{reused}, &saw, false);
    try testing.expect(!saw);
    try testing.expectEqual(@as(u64, 0), ds.support.get(reused).?);
    try testing.expectEqual(reused, try ds.permute_fwd(&checker, reused, &fwd));
}

test "DirectSym projects the brute-force minimum across two blocks with shared variables" {
    var model: th.Model = undefined;
    try th.open_model(&model, direct_sym_src, direct_sym_cfg ++ "VIEW Projection\n");
    defer model.deinit();
    var checker = try th.init_checker(&model, .{});
    defer checker.deinit();
    try checker.load_symmetry();
    const pool = &model.env.pool;
    const a, const b, _, _ = try sym_atoms(&model.env);
    const shared = try pool.mk_tuple(&.{ a[3], b[2] });
    const outer = try pool.mk_set(&.{ shared, try pool.mk_tuple(&.{ a[1], b[0] }) });
    const row = [_]ValueId{ outer, shared, a[2], b[1], shared, outer };
    const ds = &checker.direct_sym;
    var brute: [6]ValueId = undefined;
    try brute_canonical_direct(&checker, &row, ds, &brute);
    const expected = try checker.eval_view(model.env.view.?, &brute);
    for (0..2) |_| {
        const actual = try ds.canonicalize(&checker, &row);
        for (actual, brute) |x, y| try testing.expectEqual(.eq, try pool.value_cmp(x, y));
        const projection = try checker.eval_view(model.env.view.?, actual);
        try testing.expectEqual(.eq, try pool.value_cmp(expected, projection));
    }
}

test "DirectSym full, nested, partial and mixed domains match 144 explicit maps with VIEW" {
    var model: th.Model = undefined;
    try th.open_model(&model, direct_sym_src, direct_sym_cfg ++ "VIEW Projection\n");
    defer model.deinit();
    var checker = try th.init_checker(&model, .{});
    defer checker.deinit();
    const pool = &model.env.pool;
    const a, const b, const fixed, _ = try sym_atoms(&model.env);
    const ds = &checker.direct_sym;
    var keys: [4]intern.StrId = undefined;
    for (a, 0..) |v, i| keys[3 - i] = pool.str_of(v);
    try ds.add_block(checker.gpa, &keys);
    for (b, 0..) |v, i| keys[2 - i] = pool.str_of(v);
    try ds.add_block(checker.gpa, keys[0..3]);
    const scalar = try pool.mk_fcn_pairs(&a, &.{ b[2], b[0], b[0], b[1] });
    const nested = try pool.mk_fcn_pairs(&a, &.{ scalar, scalar, scalar, scalar });
    const inner = try pool.mk_fcn_pairs(&b, &.{ a[1], a[3], fixed });
    const mixed = try pool.mk_fcn_pairs(&a, &.{ inner, inner, inner, inner });
    const partial = try pool.mk_fcn_pairs(a[1..], &b);
    const other = try pool.mk_fcn_pairs(&.{ a[0], a[1], a[2], fixed }, &a);
    const plain = try pool.mk_fcn_pairs(&a, &.{ fixed, fixed, fixed, fixed });
    var row = [_]ValueId{ scalar, nested, mixed, partial, other, plain };
    for (0..row.len * 2) |round| {
        if (round == row.len) {
            ds.reset();
            for (a, 0..) |v, i| keys[i] = pool.str_of(v);
            try ds.add_block(checker.gpa, &keys);
            try testing.expectEqual(24, ds.small_m);
        }
        var brute: [6]ValueId = undefined;
        try brute_canonical_direct(&checker, &row, ds, &brute);
        const actual = try ds.canonicalize(&checker, &row);
        for (actual, brute) |x, y| try testing.expectEqual(.eq, try pool.value_cmp(x, y));
        const view = model.env.view.?;
        const expected = try checker.eval_view(view, &brute);
        const got = try checker.eval_view(view, actual);
        try testing.expectEqual(.eq, try pool.value_cmp(expected, got));
        std.mem.rotate(ValueId, &row, 1);
    }
}

test "DirectSym full domain and inverse survive scratch reuse and permutation changes" {
    const full = @import("general_bfs_dsym_full.zig");
    var model: th.Model = undefined;
    try th.open_model(&model, direct_sym_src, direct_sym_cfg);
    defer model.deinit();
    var checker = try th.init_checker(&model, .{});
    defer checker.deinit();
    try checker.load_symmetry();
    const ds = &checker.direct_sym;
    const pool = &model.env.pool;
    const a, const b, const fixed, _ = try sym_atoms(&model.env);
    var fwd = ds.elem_local;
    std.mem.rotate(u8, fwd[0..4], 1);
    model.env.reset_scratch();
    const src = try pool.mk_fcn_sorted(.scratch, &a, &.{ b[1], b[2], fixed, b[0] });
    try testing.expectEqual(0, full.block(ds, pool, src).?);
    const img = try ds.permute_fwd(&checker, src, &fwd);
    const vals = pool.kids_slice(img)[4..];
    try testing.expectEqualSlices(ValueId, &.{ b[0], b[1], b[2], fixed }, vals);
    var out: ValueId = undefined;
    const before = pool.arenas[1].entries.items.len;
    try testing.expectEqual(.eq, try full.candidate(ds, &checker, src, img, &fwd, &out));
    try testing.expectEqual(img, out);
    std.mem.rotate(u8, fwd[0..4], 1);
    try testing.expectEqual(.gt, try full.candidate(ds, &checker, src, img, &fwd, &out));
    try testing.expectEqual(before, pool.arenas[1].entries.items.len);
    model.env.reset_scratch();
    const partial = try pool.mk_fcn_sorted(.scratch, a[1..], &b);
    try testing.expectEqual(src, partial);
    try testing.expect(full.block(ds, pool, partial) == null);
    const changed = try ds.permute_fwd(&checker, partial, &fwd);
    try testing.expectEqual(3, pool.get(changed).n);
    try testing.expectEqualSlices(ValueId, &.{ a[0], a[1], a[3] }, pool.kids_slice(changed)[0..3]);
}

test "DirectSym record domains retain all tied permutations across schemas and blocks" {
    var model: th.Model = undefined;
    try th.open_model(&model, direct_sym_src, direct_sym_cfg);
    defer model.deinit();
    var checker = try th.init_checker(&model, .{});
    defer checker.deinit();
    const pool = &model.env.pool;
    const a, const b, const fixed, const names = try sym_atoms(&model.env);
    const ds = &checker.direct_sym;
    try ds.add_block(checker.gpa, &.{ pool.str_of(a[1]), pool.str_of(a[0]) });
    try ds.add_block(checker.gpa, &.{ pool.str_of(b[2]), pool.str_of(b[0]), pool.str_of(b[1]) });
    try testing.expectEqual(12, ds.small_m);
    var prng = std.Random.DefaultPrng.init(0x402105);
    const rnd = prng.random();
    for (0..100) |trial| {
        model.env.reset_scratch();
        var records: [6]ValueId = undefined;
        var values: [6]ValueId = undefined;
        for (&records, &values, 0..) |*record, *val, i| {
            const x = a[rnd.uintLessThan(usize, 2)];
            const y = b[rnd.uintLessThan(usize, 3)];
            const tail = if (trial % 2 == 0) fixed else try pool.mk_tuple(&.{ x, y });
            const fields = [_]ValueId{ x, y, tail };
            const n: usize = if (i < trial % 6) 2 else 3;
            record.* = try pool.mk_record(names[0..n], fields[0..n]);
            val.* = try pool.mk_int(@intCast(i));
        }
        const bag = try pool.mk_fcn_pairs(&records, &values);
        const tie = try pool.mk_fcn_pairs(&b, &.{ a[1], a[0], a[1] });
        const row = [_]ValueId{ bag, tie, bag, fixed, fixed, fixed };
        var brute: [6]ValueId = undefined;
        try brute_canonical_direct(&checker, &row, ds, &brute);
        const actual = try ds.canonicalize(&checker, &row);
        for (actual, brute) |x, y| try testing.expectEqual(.eq, try pool.value_cmp(x, y));
    }
}

// SANY numbers x before y in both declaration orders. A singleton tuple compares
// exactly as its element. Enumerate both complete images independently of DirectSym.
fn order_probe_view(x: u8, y: u8) u8 {
    assert(x <= 1);
    assert(y <= 1);
    var least = [2]u8{ x, y };
    for ([_]u8{ 0, 1 }) |swap| {
        const image = [2]u8{ x ^ swap, y ^ swap };
        if (std.mem.order(u8, &image, &least) == .lt) least = image;
    }
    return least[1];
}

test "OrderProbe minimizes the whole state before VIEW in both symmetry engines" {
    const head = "---- MODULE OrderProbe ----\nEXTENDS TLC\n";
    const cfg = "INIT Init\nNEXT Next\nSYMMETRY Sym\nVIEW V\nCONSTANT S = {a,b}\n";
    const direct = "CONSTANT S\nSym == Permutations(S)\n";
    // The diagonal swap cannot be represented by independent full blocks.
    const explicit = "CONSTANTS S, a, b, c, d\n" ++
        "Sym == {p \\in Permutations({a,b,c,d}) : p[a] \\in S /\\ p[b] \\in S /\\ " ++
        "((p[a] = a) <=> (p[c] = c))}\n";
    const extra = "CONSTANTS a = a b = b c = c d = d\n";
    const tuple = "V == y\nInit == y \\in S /\\ x = <<y>>\nNext == x[1] = y";
    const scalar = "V == y\nInit == y \\in S /\\ x = y\nNext == x = y";
    const tail = " /\\ x' = x /\\ y' \\in S \\ {y}\n====\n";
    const init = order_probe_view(0, 0);
    try testing.expectEqual(init, order_probe_view(1, 1));
    try testing.expectEqual(order_probe_view(0, 1), order_probe_view(1, 0));
    const distinct: u64 = 1 + @as(u64, @intFromBool(init != order_probe_view(0, 1)));
    try testing.expectEqual(2, distinct);
    inline for (.{
        .{ direct, "VARIABLES x, y\n", tuple, "" },
        .{ direct, "VARIABLES y, x\n", tuple, "" },
        .{ direct, "VARIABLES x, y\n", scalar, "" },
        .{ explicit, "VARIABLES x, y\n", tuple, extra },
    }) |case| {
        const src = head ++ case[0] ++ case[1] ++ case[2] ++ tail;
        var model: th.Model = undefined;
        try th.open_model(&model, src, cfg ++ case[3]);
        defer model.deinit();
        for ([_]u32{ 1, 4 }) |workers| {
            for ([_]bool{ false, true }) |exact| {
                const opts: types.CheckOptions = .{ .workers = workers, .exact_keys = exact };
                var ck = try th.init_checker(&model, opts);
                defer ck.deinit();
                ck.parallel_min_frontier = 1;
                var r = try ck.result(try ck.run());
                defer r.deinit(testing.allocator);
                try testing.expectEqual(case[3].len == 0, ck.direct_sym.active());
                try testing.expectEqual(types.CheckStatus.deadlock, r.status);
                try testing.expectEqual(3, r.generated);
                try testing.expectEqual(distinct, r.distinct);
                try testing.expectEqual(2, r.depth);
            }
        }
    }
}

test "ViewCons checks excluded successors on a seen projection" {
    const src =
        \\---- MODULE ViewCons ----
        \\EXTENDS Naturals
        \\VARIABLES x, y
        \\V == x
        \\Init == x \in 0..2047 /\ y = 0
        \\Next == x' = x /\ y' = 1
        \\C == y = 0 \/ x > 2047
        \\Inv == y = 0
        \\====
    ;
    const cfg = "INIT Init\nNEXT Next\nVIEW V\nCONSTRAINT C\nINVARIANT Inv\n";
    var model: th.Model = undefined;
    try th.open_model(&model, src, cfg);
    defer model.deinit();
    for ([_]u32{ 1, 4 }) |workers| {
        var ck = try th.init_checker(&model, .{ .workers = workers });
        defer ck.deinit();
        ck.parallel_min_frontier = 4;
        var r = try ck.result(try ck.run());
        defer r.deinit(testing.allocator);
        const c = model.env.compiled.constraints[0];
        try testing.expect(c.is_pure_total and c.masks_closed and c.code_len > 0);
        try testing.expect(ck.packed_active);
        try testing.expect(!ck.fast_constraints_only);
        try testing.expect(!ck.pure_state_constraints_only);
        try testing.expectEqual(types.CheckStatus.invariant, r.status);
        try testing.expectEqual(2049, r.generated);
        try testing.expectEqual(2048, r.distinct);
    }
}

test "explicit S9 from a cycle and transposition cannot run with a partial closure" {
    const src =
        \\---- MODULE Cycle ----
        \\EXTENDS TLC
        \\CONSTANTS a,b,c,d,e,f,g,h,i
        \\VARIABLE x
        \\Cycle9 == (a :> b) @@ (b :> c) @@ (c :> d) @@ (d :> e) @@ (e :> f) @@
        \\          (f :> g) @@ (g :> h) @@ (h :> i) @@ (i :> a)
        \\Sym == {Cycle9, (a :> b) @@ (b :> a)}
        \\Init == x = a
        \\Next == UNCHANGED x
        \\====
    ;
    const cfg = "CONSTANTS a=a b=b c=c d=d e=e f=f g=g h=h i=i\n" ++
        "INIT Init\nNEXT Next\nSYMMETRY Sym\n";
    var model: th.Model = undefined;
    try th.open_model(&model, src, cfg);
    defer model.deinit();
    // Batch the many small permutation allocations under the test leak checker.
    var arena = std.heap.ArenaAllocator.init(testing.allocator);
    defer arena.deinit();
    var r = try general_bfs.run_general_bfs(arena.allocator(), &model.env, .{}, null);
    defer r.deinit(arena.allocator());
    try testing.expectEqual(types.CheckStatus.config_error, r.status);
    try testing.expect(std.mem.indexOf(u8, r.message.?, "explicit limit") != null);
    try testing.expectEqual(0, r.generated);
}

test "DirectSym orbit hash reaches every allocated slot" {
    const size = @import("general_bfs_sym_util.zig").orbit_cache_size;
    var seen: [size]bool = @splat(false);
    for (0..size * 4) |i| {
        const slot = DirectSym.orbit_slot_idx(@intCast(i));
        try testing.expect(slot < size);
        seen[slot] = true;
    }
    try testing.expectEqual(size, std.mem.countScalar(bool, &seen, true));
}
