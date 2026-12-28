//! Optional, disposable proofs for fail-fast successor checks. The action list comes
//! from the same frozen, split environment as the evaluator. No Init, constraint,
//! or post-state type assumptions are asserted to the solver.
const std = @import("std");
const assert = std.debug.assert;
const eval = @import("eval.zig");
const core = @import("core_ir.zig");
const ValueId = @import("value.zig").ValueId;
const smt = @import("smt.zig");
const Prover = @import("symbolic_prover.zig").Prover;
const Checker = @import("general_bfs_checker.zig").Checker;
const Kind = @import("symbolic_schema.zig").SchemaKind;
const Expr = core.ExprId;
pub const Matrix = [64]u64;
const empty: Matrix = @splat(0);

pub fn init(ck: *Checker) void {
    assert(ck.env.frozen);
    ck.action_preserves_inv = build(ck);
    ck.has_action_preserves = any(&ck.action_preserves_inv);
}

pub fn any(m: *const Matrix) bool {
    assert(m.len == 64);
    assert(empty[0] == 0);
    var acc: u64 = 0;
    for (m.*) |bits| acc |= bits;
    return acc != 0;
}

pub inline fn mask(ck: *const Checker, ai: i32, verified: bool) u64 {
    if (!ck.has_action_preserves or !verified or ai < 0 or ai >= 64) return 0;
    return ck.action_preserves_inv[@intCast(ai)];
}

fn eligible(ck: *const Checker) bool {
    const env = ck.env;
    const cm = &env.compiled;
    assert(env.frozen);
    assert(ck.n == env.var_count());
    if (ck.opts.continue_on_error or ck.exact_keys_active() or ck.opts.recover_dir != null or
        ck.opts.force_zero_fp or ck.hooks != null or ck.opts.por or ck.opts.auto_symmetry or
        env.symmetry != null or env.view != null or env.loaded_trace_len != 0 or
        env.any_shadowed_ops != 0 or env.def_over.count() != 0 or env.builtin_over.count() != 0 or
        env.const_op_entries.items.len != 0 or !cm.parallel_safe) return false;
    if (ck.n == 0 or ck.n > 32 or cm.actions.len == 0 or cm.actions.len > 64 or
        cm.invariants.len == 0 or cm.invariants.len > 64 or
        cm.invariants.len != env.invariants.items.len or cm.actions.len != env.actions.items.len or
        env.store.nodes.items.len > 384 or cm.code.len < 12) return false;
    for (cm.actions) |a| {
        if (!a.masks_closed) return false;
        for (cm.invariants) |inv| {
            if (inv.masks_closed and inv.read_cur_mask & a.write_mask != 0) return true;
        }
    }
    return false;
}

pub fn build(ck: *const Checker) Matrix {
    if (comptime @import("builtin").cpu.arch.isWasm()) return empty;
    if (!eligible(ck)) return empty;
    const io = ck.env.ctx.io orelse return empty;
    const start = std.Io.Timestamp.now(io, .awake).nanoseconds;
    // Leave room for disposal before the 3 ms setup ceiling.
    const deadline: Deadline = .{ .io = io, .end = start + 2 * std.time.ns_per_ms };
    if (!@import("general_bfs_recovery.zig").pure(ck.env) or deadline.expired()) return empty;
    const result = prove(ck, &deadline) catch return empty;
    if (deadline.expired()) return empty;
    return result;
}

const Deadline = struct {
    io: std.Io,
    end: i96,

    fn expired(d: *const Deadline) bool {
        return std.Io.Timestamp.now(d.io, .awake).nanoseconds >= d.end;
    }
};

fn prove(ck: *const Checker, deadline: *const Deadline) !Matrix {
    assert(ck.env.frozen);
    assert(ck.n <= 32);
    const storage = try ck.gpa.alloc(u8, 1024 * 1024);
    defer ck.gpa.free(storage);
    var bounded = std.heap.FixedBufferAllocator.init(storage);
    const gpa = bounded.allocator();
    var p: Prover = .{ .gpa = gpa, .env = ck.env, .opts = .{ .smt_budget = .{
        .max_conflicts = 128,
        .max_pivots = 128,
        .max_bb_nodes = 8,
        .max_bb_depth = 4,
        .max_gmi_cuts = 0,
        .clock = &deadline.io,
        .deadline_ns = deadline.end,
    } } };
    defer p.deinit();
    try p.setup();
    const groups = &p.rt.groups;
    const env = ck.env;
    if (deadline.expired() or groups.actions.len != env.actions.items.len or
        groups.invariants.len != env.invariants.items.len or groups.init.len != 1) return empty;
    var typed: u64 = 0;
    for (groups.invariants, env.invariants.items) |inv, original| {
        if (inv.name != original.name or !audit(&p, inv, .invariant, &typed)) return empty;
    }
    // A verified conjunction of interval memberships also establishes parent types.
    // In that case an unsupported sibling action needs no certificate of its own.
    const typed_by_parent = @popCount(typed) == p.var_schemas.len;
    if (!typed_by_parent and !audit(&p, groups.init[0], .init, &typed)) return empty;
    var eligible_actions: u64 = 0;
    for (groups.actions, env.actions.items, 0..) |a, original, i| {
        if (a.name != original.name) return empty;
        if (audit(&p, a, .action, &typed)) {
            eligible_actions |= @as(u64, 1) << @intCast(i);
        } else if (!typed_by_parent) return empty;
    }
    if (eligible_actions == 0) return empty;
    assert(groups.invariants.len <= 64);
    assert(groups.actions.len <= 64);
    if (deadline.expired()) return empty;
    return query(&p, deadline, eligible_actions);
}

fn query(p: *Prover, deadline: *const Deadline, eligible_actions: u64) !Matrix {
    var low = try p.make_lowerer();
    defer low.deinit();
    low.step_budget = 25_000;
    const src = try low.alloc_state(p.var_schemas);
    const dst = try low.alloc_state(p.var_schemas);
    const groups = &p.rt.groups;
    const cm = &p.env.compiled;
    var post: [64]?smt.Lit = @splat(null);
    for (groups.invariants) |inv| {
        if (deadline.expired()) return empty;
        const lit = try low.lower_pred(inv.root, src, null, .pos, 0, false);
        const good = try low.solver.mk_and(&.{ lit, low.last_def });
        try low.solver.assert_lit(good);
    }
    var out = empty;
    for (groups.actions, cm.actions, 0..) |act, a, ai| {
        if (a.action_id != ai) return empty;
        if (!a.masks_closed) continue;
        if (eligible_actions & (@as(u64, 1) << @intCast(ai)) == 0) continue;
        var relation: ?smt.Lit = null;
        for (groups.invariants, cm.invariants, 0..) |inv, pred, j| {
            if (!pred.masks_closed or pred.read_cur_mask & a.write_mask == 0) continue;
            if (deadline.expired()) return empty;
            if (relation == null) {
                const r = try low.lower_pred(act.root, src, dst, .pos, 1, true);
                // An undefined action never strengthens the relation.
                relation = try low.solver.mk_or(&.{ r, smt.neg(low.last_def) });
            }
            if (post[j] == null) {
                const lit = try low.lower_pred(inv.root, dst, null, .neg, 0, false);
                post[j] = try low.solver.mk_and(&.{ lit, low.last_def });
            }
            assert(relation != null);
            assert(post[j] != null);
            if (deadline.expired()) return empty;
            const result = try low.solver.solve(&.{ relation.?, smt.neg(post[j].?) });
            if (result == .unsat and !low.solver.overflowed and !deadline.expired())
                out[ai] |= @as(u64, 1) << @intCast(j);
        }
    }
    return out;
}

const Role = enum { init, action, invariant };

fn kind(p: *const Prover, vi: u32) Kind {
    assert(vi < p.var_schemas.len);
    const id = p.var_schemas[vi];
    assert(id < p.schemas.nodes.items.len);
    return p.schemas.nodes.items[id].kind;
}

fn literal(ci: *const core.CoreIr, e: Expr) ?i32 {
    assert(e < ci.tags.len);
    if (ci.tags[e] != .int_lit) return null;
    return std.math.cast(i32, ci.int_lit_val(e));
}

fn atom(p: *const Prover, e: Expr) ?Kind {
    const ci = &p.rt.model.ir;
    assert(e < ci.tags.len);
    if (literal(ci, e) != null) return .int;
    if (ci.tags[e] == .bool_lit) return .bool_t;
    if (ci.tags[e] != .state_var or ci.b[e] != 0 or ci.c[e] != 0) return null;
    const k = kind(p, ci.a[e]);
    return if (k == .int or k == .bool_t) k else null;
}

const Limits = struct {
    inc: u64 = 0,
    dec: u64 = 0,

    fn rhs(l: Limits, p: *const Prover, e: Expr) ?Kind {
        if (atom(p, e)) |k| return k;
        const ci = &p.rt.model.ir;
        if (ci.tags[e] != .op or ci.c[e] != 2) return null;
        const args = ci.ids_slice(ci.b[e], 2);
        const x = args[0];
        if (ci.tags[x] != .state_var or atom(p, x) != .int or literal(ci, args[1]) != 1)
            return null;
        const safe = switch (ci.op_of(e)) {
            .add => l.inc,
            .sub => l.dec,
            else => return null,
        };
        return if (safe & bit(ci.a[x]) != 0) .int else null;
    }
};

fn bit(i: u32) u64 {
    assert(i < 32);
    return @as(u64, 1) << @intCast(i);
}

fn interval_type(p: *const Prover, x: Expr, range: Expr) bool {
    const ci = &p.rt.model.ir;
    assert(x < ci.tags.len);
    assert(range < ci.tags.len);
    if (ci.tags[x] != .state_var or atom(p, x) != .int) return false;
    if (ci.tags[range] != .op or ci.op_of(range) != .dot_dot or ci.c[range] != 2) return false;
    const args = ci.ids_slice(ci.b[range], 2);
    const lo = literal(ci, args[0]) orelse return false;
    const hi = literal(ci, args[1]) orelse return false;
    return lo <= hi and @as(i64, hi) - lo < std.math.maxInt(i32);
}

fn comparison(p: *const Prover, op: core.CoreOp, x: Expr, y: Expr) bool {
    const k = atom(p, x) orelse return false;
    if (atom(p, y) != k) return false;
    if (op == .eq or op == .ne) return true;
    return k == .int and (op == .lt or op == .gt or op == .le or op == .ge);
}

fn comparison_pair(p: *const Prover, x: Expr, y: Expr) bool {
    const ci = &p.rt.model.ir;
    for ([_]Expr{ x, y }) |e| {
        assert(e < ci.tags.len);
        if (ci.tags[e] != .op or ci.c[e] != 2) return false;
        const args = ci.ids_slice(ci.b[e], 2);
        if (!comparison(p, ci.op_of(e), args[0], args[1])) return false;
    }
    return true;
}

/// Establish scalar types by induction, independently of schema inference. Every Init
/// and transition must assign all variables unless parent guards establish types.
/// A strict comparison with an i32 literal must precede each unit increment or decrement.
/// Invariants have no arithmetic.
fn audit(p: *const Prover, group: core.PinsGroup, role: Role, typed: *u64) bool {
    assert(group.root < p.rt.model.ir.tags.len);
    if (group.impure or group.params.len != 0) return false;
    const ci = &p.rt.model.ir;
    var pending: [96]Expr = undefined;
    pending[0] = group.root;
    var n: usize = 1;
    var assigned: u64 = 0;
    var limits: Limits = .{};
    for (0..256) |_| {
        if (n == 0) return role == .invariant or @popCount(assigned) == p.var_schemas.len;
        n -= 1;
        const e = pending[n];
        if (ci.meta[e].flags.impure) return false;
        if (ci.tags[e] == .op_call and ci.c[e] == 0) {
            const idx = ci.syms[ci.a[e]].def_idx;
            if (idx >= p.rt.model.defs.len) return false;
            const d = p.rt.model.defs[idx];
            if (d.is_recursive or d.impure or d.params.len != 0) return false;
            pending[n] = d.body;
            n += 1;
            continue;
        }
        if (ci.tags[e] != .op) return false;
        const op = ci.op_of(e);
        const args = ci.ids_slice(ci.b[e], ci.c[e]);
        if (op == .and_) {
            if (args.len > pending.len - n) return false;
            for (args, 0..) |arg, i| pending[n + args.len - 1 - i] = arg;
            n += args.len;
            continue;
        }
        if (args.len != 2) return false;
        const x = args[0];
        const y = args[1];
        if (role != .invariant and op == .eq and ci.tags[x] == .state_var and
            ci.b[x] == @intFromBool(role == .action) and ci.c[x] == 0)
        {
            if (role == .init and ci.tags[y] != .int_lit and ci.tags[y] != .bool_lit)
                return false;
            const vi = ci.a[x];
            if (limits.rhs(p, y) != kind(p, vi)) return false;
            assigned |= bit(vi);
            continue;
        }
        if (role == .init) return false;
        if (op == .in_set and role == .invariant) {
            if (!interval_type(p, x, y)) return false;
            typed.* |= bit(ci.a[x]);
            continue;
        }
        if (op == .or_ and role == .invariant) {
            if (!comparison_pair(p, x, y)) return false;
            continue;
        }
        if (!comparison(p, op, x, y)) return false;
        if (ci.tags[x] == .state_var and literal(ci, y) != null) {
            if (op == .lt) limits.inc |= bit(ci.a[x]);
            if (op == .gt) limits.dec |= bit(ci.a[x]);
        }
    }
    return false;
}

pub fn shadow(env: *eval.ModelEnv, row: []const ValueId, certified: u64) !bool {
    assert(row.len == env.var_count());
    assert(env.invariants.items.len <= 64);
    for (env.invariants.items, 0..) |pred, i| {
        if ((certified >> @intCast(i)) & 1 == 0) continue;
        if (!(env.eval_pred(pred, row, null) catch |err| switch (err) {
            error.OutOfMemory => return err,
            error.EvalFailed => return false,
        })) return false;
    }
    return true;
}
