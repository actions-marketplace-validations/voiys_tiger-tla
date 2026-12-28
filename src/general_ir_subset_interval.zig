//! Ordered choices for a checked leading conjunction over one SUBSET binder.
//! Keep masks in normalized universe order. Every survivor runs the unchanged action.
const std = @import("std");
const assert = std.debug.assert;
const value = @import("value.zig");
const Pool = value.ValuePool;
const Id = value.ValueId;
const Vm = @import("general_ir.zig").VmExec;
const core = @import("core_ir.zig");
const Compiler = @import("general_ir_comp.zig").Compiler;
const Expr = core.ExprId;
const stdlib = @import("stdlib.zig");

pub const Bounds = struct {
    lower: u64 = 0,
    upper: u64,
    min: i64 = 0,
    max: i64,

    pub fn all(n: u32) Bounds {
        assert(n <= 20);
        const mask = (@as(u64, 1) << @intCast(n)) - 1;
        assert(@popCount(mask) == n);
        return .{ .upper = mask, .max = n };
    }

    fn lowest(bits: u64, count: u32) u64 {
        assert(count <= @popCount(bits));
        var rest = bits;
        for (0..count) |_| rest &= rest - 1;
        assert(@popCount(bits ^ rest) == count);
        return bits ^ rest;
    }

    pub fn first(b: Bounds) ?u64 {
        const k = @max(b.min, @as(i64, @popCount(b.lower)));
        if (b.lower & ~b.upper != 0 or k > b.max or k > @popCount(b.upper)) return null;
        assert(k >= 0);
        const result = b.lower | lowest(b.upper & ~b.lower, @intCast(k - @popCount(b.lower)));
        assert(@popCount(result) == k);
        return result;
    }

    pub fn next(b: Bounds, mask: u64) ?u64 {
        assert(mask & b.lower == b.lower);
        assert(mask & ~b.upper == 0);
        const free = b.upper & ~b.lower;
        const chosen = mask & free;
        var prefix = chosen;
        var suffix: u32 = 0;
        // Move the rightmost movable free index, resetting all indices after it.
        while (prefix != 0) : (suffix += 1) {
            const bit = @as(u64, 1) << @intCast(63 - @clz(prefix));
            prefix ^= bit;
            const after = free & ~(bit | (bit - 1));
            if (@popCount(after) > suffix) return b.lower | prefix | lowest(after, suffix + 1);
        }
        if (@popCount(mask) >= b.max or mask == b.upper) return null;
        return b.lower | lowest(free, @popCount(chosen) + 1);
    }
};

const Source = struct {
    kind: enum { variable, local, constant },
    index: u16,

    fn read(s: Source, vm: *Vm, rc: *const Vm.RunCtx, st: *Vm.VmState) !?Id {
        assert(rc.pool.empty_set != value.none);
        const i = s.index;
        switch (s.kind) {
            .constant => return rc.model.consts[i],
            .local => return vm.locals[st.local_base + i],
            .variable => {
                if (rc.packed_ctx) |p| {
                    if (try vm.read_cur_var_packed(p, rc.pool, i, st) != .ok) return null;
                    assert(st.sp > 0);
                    st.sp -= 1;
                    return vm.stack[st.sp];
                }
                if (i >= rc.cur.len) return null;
                return rc.cur[i];
            },
        }
    }
};

const Kind = enum { lower, upper, exclude, require, forbid, predicate, size };
const Guard = struct {
    kind: Kind,
    source: ?Source = null,
    key: ?Source = null,
    fields: [4]u32 = undefined,
    depth: u8 = 0,
    min: i64 = 0,
    max: i64 = 20,
};

pub const Plan = struct {
    guards: [8]Guard = undefined,
    len: u8 = 0,

    pub fn resolve(
        plan: *const Plan,
        vm: *Vm,
        rc: *const Vm.RunCtx,
        st: *Vm.VmState,
        set: Id,
    ) error{OutOfMemory}!Bounds {
        const p = rc.pool;
        const full = Bounds.all(p.elem_count(set));
        assert(plan.len > 0);
        assert(plan.len <= plan.guards.len);
        if (!p.is_sorted_set(set) or st.primed_swap_depth != 0) return full;
        var b = full;
        for (plan.guards[0..plan.len]) |g| {
            if (g.kind == .size) {
                b.min = @max(b.min, g.min);
                b.max = @min(b.max, g.max);
                continue;
            }
            var arg = (try g.source.?.read(vm, rc, st)) orelse return full;
            if (arg == value.none) return full;
            if (g.key) |key| {
                const k = (try key.read(vm, rc, st)) orelse return full;
                if (k == value.none) return full;
                arg = p.fcn_apply_fast(arg, k) orelse return full;
            }
            if (!restrict(&b, p, p.set_kids_slice(set), g, arg)) return full;
        }
        return b;
    }
};

fn projected(p: *const Pool, item: Id, g: Guard) ?Id {
    assert(g.kind == .predicate);
    assert(g.depth <= g.fields.len);
    var result = item;
    var depth = g.depth;
    while (depth > 0) {
        depth -= 1;
        const e = p.get(result);
        if (e.tag != .record) return null;
        const kids = p.kids_slice(result);
        const i = std.mem.indexOfScalar(u32, kids[0..e.n], g.fields[depth]) orelse return null;
        result = kids[e.n + i];
    }
    return result;
}

fn same_shape(p: *const Pool, a: Id, b: Id) bool {
    if (p.tag(a) != p.tag(b)) return false;
    switch (p.tag(a)) {
        .int_v, .str_v, .bool_v, .model_v => return p.try_cmp_scalar(a, b) != null,
        .tuple => {
            const x = p.kids_slice(a);
            const y = p.kids_slice(b);
            if (x.len != y.len or x.len > 4) return false;
            for (x, y) |u, v| {
                if (p.tag(u) != p.tag(v) or p.try_cmp_scalar(u, v) == null) return false;
            }
            return true;
        },
        else => return false,
    }
}

fn restrict(b: *Bounds, p: *const Pool, universe: []const Id, g: Guard, arg: Id) bool {
    assert(universe.len <= 20);
    assert(arg != value.none);
    if (g.kind == .predicate) {
        for (universe, 0..) |u, i| {
            const v = projected(p, u, g) orelse return false;
            if (!same_shape(p, v, arg)) return false;
            if ((p.try_cmp_scalar_tuple(v, arg) orelse return false) != .eq)
                b.upper &= ~(@as(u64, 1) << @intCast(i));
        }
        return true;
    }
    const singleton = g.kind == .require or g.kind == .forbid;
    if (!singleton and !p.is_sorted_set(arg)) return false;
    const elements = if (singleton) &[_]Id{arg} else p.set_kids_slice(arg);
    var matches: u64 = 0;
    for (elements) |v| {
        for (universe, 0..) |u, i| {
            if (!same_shape(p, u, v)) return false;
            if ((p.try_cmp_scalar_tuple(u, v) orelse return false) == .eq)
                matches |= @as(u64, 1) << @intCast(i);
        }
    }
    switch (g.kind) {
        .require, .lower => {
            if (@popCount(matches) != elements.len) b.max = -1;
            b.lower |= matches;
        },
        .upper => b.upper &= matches,
        .exclude, .forbid => b.upper &= ~matches,
        else => unreachable,
    }
    return true;
}

fn source(c: *Compiler, root: Expr, head: u16) !?Source {
    const ci = c.ir();
    var e = root;
    var bl = head;
    for (0..8) |_| {
        assert(e < ci.tags.len);
        switch (ci.tags[e]) {
            .local_ref => {
                const binding = c.lookup_bind(ci.a[e], bl) orelse return null;
                switch (binding.kind) {
                    .slot => {
                        if (ci.syms[ci.a[e]].kind != .binder) return null;
                        return .{ .kind = .local, .index = binding.slot };
                    },
                    .thunk => {
                        e = binding.expr;
                        bl = binding.bind_base;
                    },
                    .const_val => return .{
                        .kind = .constant,
                        .index = (try c.intern_const(binding.val)) orelse return null,
                    },
                    else => return null,
                }
            },
            .state_var => {
                const vi = c.as_cur_var_id(e) orelse return null;
                if (vi >= 64) return null;
                return .{ .kind = .variable, .index = @intCast(vi) };
            },
            .op, .const_val, .int_lit, .str_lit, .bool_lit => {
                if (ci.tags[e] == .op) {
                    if (ci.op_of(e) != .set_enum) return null;
                    for (ci.ids_slice(ci.b[e], ci.c[e])) |child| switch (ci.tags[child]) {
                        .const_val, .int_lit, .str_lit, .bool_lit => {},
                        else => return null,
                    };
                }
                const id = (try c.eval_promoted_const(e)) orelse return null;
                assert(id != value.none);
                return .{ .kind = .constant, .index = (try c.intern_const(id)) orelse return null };
            },
            else => return null,
        }
    }
    return null;
}

fn refers(ci: *const core.CoreIr, e: Expr, sym: u32) bool {
    return ci.tags[e] == .local_ref and ci.a[e] == sym;
}

fn operand(c: *Compiler, kind: Kind, expr: Expr, bl: u16) !?Guard {
    const ci = c.ir();
    assert(expr < ci.tags.len);
    var g: Guard = .{ .kind = kind };
    var e = expr;
    if (ci.tags[e] == .fcn_apply and ci.c[e] == 1) {
        const key = ci.ids_slice(ci.b[e], 1)[0];
        g.key = (try source(c, key, bl)) orelse return null;
        e = ci.a[e];
    }
    g.source = (try source(c, e, bl)) orelse return null;
    assert(g.source != null);
    return g;
}

fn size_guard(ci: *const core.CoreIr, sym: u32, op: core.CoreOp, lhs: Expr, rhs: Expr) ?Guard {
    if (ci.tags[lhs] != .builtin_call or ci.c[lhs] != 1 or ci.tags[rhs] != .int_lit) return null;
    if (stdlib.table[ci.a[lhs]].info.id != .cardinality) return null;
    if (!refers(ci, ci.ids_slice(ci.b[lhs], 1)[0], sym)) return null;
    const n = ci.int_lit_val(rhs);
    if (n < 0 or n > value.tlc_int_max) return null;
    return switch (op) {
        .le => .{ .kind = .size, .max = n },
        .lt => .{ .kind = .size, .max = n - 1 },
        .ge => .{ .kind = .size, .min = n },
        .gt => .{ .kind = .size, .min = n + 1 },
        .eq => .{ .kind = .size, .min = n, .max = n },
        else => null,
    };
}

fn match(c: *Compiler, sym: u32, e: Expr, bl: u16) !?Guard {
    const ci = c.ir();
    assert(e < ci.tags.len);
    if (ci.meta[e].flags.impure) return null;
    const all = ci.tags[e] == .quant_all;
    const test_expr = if (all) ci.c[e] else e;
    if (ci.tags[test_expr] != .op or ci.c[test_expr] != 2) return null;
    const op = ci.op_of(test_expr);
    const args = ci.ids_slice(ci.b[test_expr], 2);
    const x = args[0];
    const y = args[1];
    if (all) {
        if (op != .eq or !refers(ci, ci.b[e], sym)) return null;
        var g = (try operand(c, .predicate, y, bl)) orelse return null;
        var v = x;
        while (ci.tags[v] == .field_get) {
            if (g.depth == g.fields.len) return null;
            g.fields[g.depth] = ci.b[v];
            g.depth += 1;
            v = ci.a[v];
        }
        return if (refers(ci, v, ci.a[e])) g else null;
    }
    const left = refers(ci, x, sym);
    const right = refers(ci, y, sym);
    if (op == .subseteq and left) return operand(c, .upper, y, bl);
    if (op == .subseteq and right) return operand(c, .lower, x, bl);
    if (op == .in_set and right) return operand(c, .require, x, bl);
    if (op == .not_in_set and right) return operand(c, .forbid, x, bl);
    if (op == .ne and left and c.is_empty_set_lit(y)) return .{ .kind = .size, .min = 1 };
    if (op == .eq and ci.tags[x] == .op and ci.op_of(x) == .cap and ci.c[x] == 2) {
        const a = ci.ids_slice(ci.b[x], 2);
        if (!refers(ci, a[0], sym)) return null;
        if (right) return operand(c, .upper, a[1], bl);
        if (c.is_empty_set_lit(y)) return operand(c, .exclude, a[1], bl);
    }
    assert(args.len == 2);
    return size_guard(ci, sym, op, x, y);
}

pub fn compile(c: *Compiler, sym: u32, body: Expr, bl: u16) !?u16 {
    assert(body < c.ir().tags.len);
    if (c.in_enabled or c.ps_filters.items.len >= @import("general_ir_common.zig").max_ps_filters)
        return null;
    var terms: [32]Expr = undefined;
    const count = c.flatten_pred_conjs(body, &terms) orelse return null;
    var plan: Plan = .{};
    for (terms[0..@min(count, plan.guards.len)]) |e| {
        plan.guards[plan.len] = (try match(c, sym, e, bl)) orelse break;
        plan.len += 1;
    }
    if (plan.len == 0) return null;
    assert(plan.len <= count);
    const idx: u16 = @intCast(c.ps_filters.items.len);
    try c.ps_filters.append(c.gpa, .{ .interval = plan });
    return idx;
}
