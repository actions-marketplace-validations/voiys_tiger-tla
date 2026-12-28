//! A universal of existential equalities only observes membership in an
//! image. The search order outside the universal remains the interpreter's.
const std = @import("std");
const assert = std.debug.assert;
const et = @import("eval_types.zig");
const invalid = @import("intern.zig").invalid_id;
const levels = @import("eval_levels.zig");
const value = @import("value.zig");
const Env = @import("eval.zig").ModelEnv;
const Frame = et.Frame;
const Error = value.Error;
const probe = @import("eval_entry.zig").probe;
const stdlib = @import("stdlib.zig");

const Query = struct {
    env: u32,
    target: u32,
    cell: u32 = invalid,
    domain: u32 = invalid,
    expr: u32 = invalid,
};

fn binary(m: *Env, n: u32, kind: et.OpKind) ?[]const u32 {
    assert(n != invalid);
    const e = m.node(n);
    if (e != .op or e.op.kind != kind or e.op.args.len != 2) return null;
    return m.node_ids(e.op.args);
}

fn name(m: *Env, b: et.Bound) ?u32 {
    assert(b.names.len > 0);
    if (b.set_node == invalid or b.is_tuple or b.names.len != 1) return null;
    return m.str_ids(b.names)[0];
}

// Only forward the target as an unmodified value parameter. Every other
// actual must already be a value, so peeling cannot force unused operands.
fn peel(m: *Env, q: *Query, body: u32) Error!?u32 {
    assert(q.target != invalid);
    if (m.node(body) == .let_in) {
        const l = m.node(body).let_in;
        if (l.defs.len != 1 or l.insts.len != 0) return null;
        const id = m.store.def_ids.items[l.defs.start];
        const d = m.def_of(id);
        if (d.body == invalid or m.def_params(id).len != 0 or !m.is_ident(l.body, d.name) or
            d.name == q.target or !try independent(m, d.body, d.name)) return null;
        return d.body;
    }
    const ref = @import("eval_setup_spec.zig").ident_or_apply_ref(m.node(body)) orelse
        return null;
    const args = m.node_ids(ref.args);
    if (ref.name == q.target or ref.alias != invalid) return null;
    const r = try m.resolve_ref(ref.name, ref.alias, q.env, args);
    if (r.kind != .sym or r.sym.kind != .def or r.skip != 0 or r.scope >= m.scopes_frozen or
        m.def_over.contains(r.sym.id) or m.def_impure.items[r.sym.id]) return null;
    const params = m.def_params(r.sym.id);
    if (params.len != args.len) return null;
    var env = m.scopes.items[r.scope].root;
    var target: u32 = invalid;
    for (params, args) |param, arg| {
        if (param.arity != 0) return null;
        if (m.is_ident(arg, q.target)) {
            if (target != invalid) return null;
            target = param.name;
        } else {
            const a = m.node(arg);
            if (a != .ident and a != .int_lit and a != .bool_lit and a != .str_lit) return null;
            const v = (try m.eval_const_simple(arg, q.env)) orelse return null;
            if (m.pool.has_lazy(v)) return null;
            env = try m.bind_val(env, param.name, v);
        }
    }
    if (target == invalid) return null;
    q.env = env;
    q.target = target;
    return m.def_of(r.sym.id).body;
}

fn independent(m: *Env, n: u32, slot: u32) Error!bool {
    assert(slot != invalid);
    var work: std.ArrayList(u32) = .empty;
    defer work.deinit(m.gpa);
    try work.append(m.gpa, n);
    for (0..256) |_| {
        const node = work.pop() orelse return true;
        const e = m.node(node);
        if (m.is_ident(node, slot)) return false;
        switch (e) {
            .apply => |a| if (a.op_name == slot or a.module_alias != invalid) return false,
            .let_in, .subexpr, .apply_expr, .label => return false,
            else => {},
        }
        try m.node_children(node, &work);
    }
    return false;
}

fn match(m: *Env, q: *Query, root: u32) Error!bool {
    assert(q.env < m.cells.items.len);
    assert(q.target != invalid);
    var n = root;
    for (0..8) |_| {
        if (m.node(n) == .quant) break;
        n = (try peel(m, q, n)) orelse return false;
        if (n == invalid) return false;
    } else return false;
    const ex = m.node(n).quant;
    if (ex.is_forall or ex.bounds.len != 1) return false;
    const b = m.bound_at(ex.bounds.start);
    q.cell = name(m, b) orelse return false;
    if (q.target == q.cell) return false;
    q.domain = b.set_node;
    const eq = binary(m, ex.body, .eq) orelse return false;
    if (m.is_ident(eq[0], q.target)) {
        q.expr = eq[1];
    } else if (m.is_ident(eq[1], q.target)) {
        q.expr = eq[0];
    } else return false;
    return try independent(m, q.domain, q.target) and try independent(m, q.expr, q.target);
}

// Dynamic captures are only immutable values. The level walk sees the
// lexical root and precisely those extra local value names.
fn pure(m: *Env, q: Query, node: u32, with_cell: bool) Error!bool {
    assert(node != invalid);
    assert(q.cell != invalid);
    var slots: [16]u32 = undefined;
    slots[0] = q.cell;
    var len: usize = @intFromBool(with_cell);
    var env = q.env;
    while (m.cells.items[env].kind != .root) {
        const c = m.cells.items[env];
        if (len == slots.len or c.kind != .val or m.pool.has_lazy(c.a)) return false;
        slots[len] = c.name;
        len += 1;
        env = c.next;
    }
    return levels.cacheable_body(m, node, env, slots[0..len]);
}

const Targets = struct {
    domain: u32 = value.none,
    lo: i64 = 0,
    count: u32,

    fn at(w: Targets, m: *Env, i: u32) Error!u32 {
        assert(i < w.count);
        if (w.domain == value.none) return m.pool.mk_int(w.lo + i);
        return m.pool.elem_at(w.domain, i);
    }
};

/// Called only after the universal's own enumeration checks. A failed
/// speculative evaluation leaves the original target cursor untouched.
pub fn solve(m: *Env, f: Frame, bound: et.Bound, body: u32) Error!?bool {
    assert(f.step == 2);
    assert(f.b == 0);
    if (m.has_cur_state or m.init_mode or !m.frozen or !m.can_rewind_eval() or
        m.step_budget != null or m.prime_depth != 0 or m.any_shadowed_ops != 0) return null;
    const w: Targets = if (f.x == 0)
        .{ .domain = f.a, .count = m.pool.elem_count(f.a) }
    else blk: {
        const cur = &m.cursors.items[f.a];
        if (cur.done) return true;
        if (cur.kind != .interval) return null;
        break :blk .{ .lo = cur.lo, .count = @intCast(cur.hi - cur.lo + 1) };
    };
    if (w.count == 0) return true;
    if (w.count > 65536) return null;
    const q: Query = .{ .env = f.env, .target = name(m, bound) orelse return null };
    const mark = m.pool.push_scratch_mark();
    const saved = m.mark_scratch();
    defer {
        m.rewind_to_state(
            mark,
            @intCast(saved.cells),
            @intCast(saved.scopes),
            @intCast(saved.lazy),
        );
        m.pool.pop_scratch_mark(mark);
    }
    const msg = m.pool.err_msg;
    m.pool.err_msg = .empty;
    const origin = m.pool.fault_origin;
    const op = m.pool.fault_operator;
    const wrapper = m.pool.fault_wrapper;
    defer {
        m.pool.err_msg.deinit(m.gpa);
        m.pool.err_msg = msg;
        m.pool.fault_origin = origin;
        m.pool.fault_operator = op;
        m.pool.fault_wrapper = wrapper;
    }
    return evaluate(m, q, body, w) catch |err| switch (err) {
        error.OutOfMemory => return err,
        error.EvalFailed => return null,
    };
}

fn evaluate(m: *Env, query: Query, body: u32, w: Targets) Error!?bool {
    assert(w.count > 0);
    assert(m.step_budget == null);
    var q = query;
    if (!try match(m, &q, body) or !try pure(m, q, q.domain, false)) return null;
    const domain = (try probe(m, q.domain, q.env)) orelse return null;
    if (!m.pool.is_set(domain) or !m.pool.enumerable(domain) or m.pool.has_lazy(domain))
        return null;
    if (try linear(m, q, domain, w)) |ok| return ok;
    const size = m.pool.known_size(domain);
    if (size < 0 or size > 4096 or !try pure(m, q, q.expr, true)) return null;
    return finite(m, q, domain, w);
}

fn scalar(m: *Env, v: u32) ?u64 {
    assert(v != value.none);
    const e = m.pool.get(v);
    return switch (e.tag) {
        .int_v => @as(u64, @intCast(e.i - value.tlc_int_min)),
        .bool_v => (@as(u64, 1) << 32) + @as(u64, @intFromBool(m.pool.bool_of(v))),
        .str_v => (@as(u64, 2) << 32) + m.pool.str_of(v),
        else => null,
    };
}

fn finite(m: *Env, q: Query, domain: u32, w: Targets) Error!?bool {
    assert(w.count > 0);
    assert(m.pool.known_size(domain) <= 4096);
    var image: std.AutoHashMapUnmanaged(u64, void) = .empty;
    defer image.deinit(m.gpa);
    const elements = try m.pool.elems(domain);
    var kind: ?value.Tag = null;
    for (0..m.pool.elem_count(elements)) |i| {
        const c = m.pool.elem_at(elements, @intCast(i));
        const env = try m.bind_val(q.env, q.cell, c);
        const v = (try probe(m, q.expr, env)) orelse return null;
        if (kind) |tag| if (m.pool.tag(v) != tag) return null;
        kind = m.pool.tag(v);
        try image.put(m.gpa, scalar(m, v) orelse return null, {});
    }
    for (0..w.count) |i| {
        const v = try w.at(m, @intCast(i));
        if (kind) |tag| if (m.pool.tag(v) != tag) return null;
        const key = scalar(m, v) orelse return null;
        if (!image.contains(key)) return false;
    }
    return true;
}

const Sums = struct {
    // At most 4097 attainable integer positions, inclusive of both endpoints.
    bits: [65]u64 = @splat(0),
    min: i64 = 0,
    max: i64 = 0,
    negative: i64 = 0,
    positive: i64 = 0,

    fn add(s: *Sums, coeff: i64, lo: i64, hi: i64) bool {
        assert(lo <= hi);
        assert(s.min <= s.max);
        if (coeff < value.tlc_int_min or coeff > value.tlc_int_max or
            lo < value.tlc_int_min or hi > value.tlc_int_max) return false;
        const a = coeff * lo;
        const b = coeff * hi;
        const low = @min(a, b);
        const high = @max(a, b);
        // Enclose every partial sum, irrespective of source association.
        if (low < value.tlc_int_min or high > value.tlc_int_max) return false;
        s.negative += @min(0, low);
        s.positive += @max(0, high);
        if (s.negative < value.tlc_int_min or s.positive > value.tlc_int_max) return false;
        const prev = s.bits;
        const words: usize = @intCast(@divFloor(s.max - s.min, 64) + 1);
        s.min += low;
        s.max += high;
        if (s.max - s.min > 4096) return false;
        @memset(&s.bits, 0);
        var r = lo;
        while (r <= hi) : (r += 1) {
            const shift: usize = @intCast(coeff * r - low);
            const offset = shift / 64;
            const rem: u6 = @intCast(shift % 64);
            for (prev[0..words], 0..) |word, i| {
                s.bits[i + offset] |= word << rem;
                if (rem != 0 and i + offset + 1 < s.bits.len)
                    s.bits[i + offset + 1] |= word >> (0 -% rem);
            }
        }
        return true;
    }

    fn contains(s: *const Sums, x: i64) bool {
        assert(s.min <= s.max);
        assert(s.max - s.min <= 4096);
        if (x < s.min or x > s.max) return false;
        const i: usize = @intCast(x - s.min);
        return s.bits[i / 64] & (@as(u64, 1) << @intCast(i % 64)) != 0;
    }
};

fn linear(m: *Env, q: Query, domain: u32, w: Targets) Error!?bool {
    assert(w.count > 0);
    const e = m.pool.get(domain);
    if (e.tag != .fcn_set or m.pool.tag(e.a) != .interval or
        m.pool.tag(e.b) != .interval or m.pool.get(e.a).i != 1) return null;
    const last = m.pool.interval_hi(e.a);
    const lo = m.pool.get(e.b).i;
    const hi = m.pool.interval_hi(e.b);
    if (last < 1 or last > 64 or hi < lo or hi - lo > 4096) return null;
    const n: usize = @intCast(last);
    var coeffs: [64]i64 = undefined;
    if (!try sequence(m, q, coeffs[0..n]) and !try direct(m, q, coeffs[0..n])) return null;
    var sums: Sums = .{};
    sums.bits[0] = 1;
    for (coeffs[0..n]) |x| if (!sums.add(x, lo, hi)) return null;
    for (0..w.count) |i| {
        const v = try w.at(m, @intCast(i));
        if (m.pool.tag(v) != .int_v) return null;
        if (!sums.contains(m.pool.int_of(v))) return false;
    }
    return true;
}

fn builtin(m: *Env, n: u32, env: u32, id: stdlib.Fn) Error!?[]const u32 {
    assert(n != invalid);
    const e = m.node(n);
    if (e != .apply) return null;
    const a = e.apply;
    const args = m.node_ids(a.args);
    const r = try m.resolve_ref(a.op_name, a.module_alias, env, args);
    if (r.kind != .builtin or r.skip != 0 or m.builtin_over.contains(r.builtin)) return null;
    const info = stdlib.table[r.builtin].info;
    if (info.id != id or args.len != info.arity) return null;
    return args;
}

fn zero(m: *Env, n: u32) bool {
    assert(n != invalid);
    const e = m.node(n);
    return e == .int_lit and e.int_lit == 0;
}

// Prove exactly the recurrence IF Len(s)=0 THEN 0 ELSE Head(s)+sum(Tail(s)).
fn sum_arg(m: *Env, q: Query) Error!?u32 {
    assert(q.expr != invalid);
    const e = m.node(q.expr);
    if (e != .apply) return null;
    if (e.apply.op_name == q.cell or e.apply.module_alias != invalid) return null;
    if (try builtin(m, q.expr, q.env, .fold_function)) |args| {
        if (!zero(m, args[1]) or m.node(args[0]) != .lambda) return null;
        const l = m.node(args[0]).lambda;
        const ps = m.store.params.items[l.params.start..][0..l.params.len];
        if (ps.len != 2 or ps[0].arity != 0 or ps[1].arity != 0) return null;
        const op = binary(m, l.body, .add) orelse return null;
        if (!m.is_ident(op[0], ps[0].name) or !m.is_ident(op[1], ps[1].name)) return null;
        return args[2];
    }
    const a = e.apply;
    const args = m.node_ids(a.args);
    if (args.len != 1 or a.op_name == q.cell) return null;
    const r = try m.resolve_ref(a.op_name, a.module_alias, q.env, args);
    if (r.kind != .sym or r.sym.kind != .def or r.skip != 0 or r.scope >= m.scopes_frozen or
        m.def_over.contains(r.sym.id) or m.def_impure.items[r.sym.id]) return null;
    const ps = m.def_params(r.sym.id);
    if (ps.len != 1 or ps[0].arity != 0) return null;
    const s = ps[0].name;
    const env = m.scopes.items[r.scope].root;
    const body = m.def_of(r.sym.id).body;
    if (body == invalid or m.node(body) != .if_expr) return null;
    const cond = m.node(body).if_expr;
    if (!zero(m, cond.then_br)) return null;
    const eq = binary(m, cond.cond, .eq) orelse return null;
    const len = (try builtin(m, eq[0], env, .len)) orelse return null;
    if (!zero(m, eq[1]) or !m.is_ident(len[0], s)) return null;
    const add = binary(m, cond.else_br, .add) orelse return null;
    const head = (try builtin(m, add[0], env, .head)) orelse return null;
    if (!m.is_ident(head[0], s) or m.node(add[1]) != .apply) return null;
    const rec = m.node(add[1]).apply;
    const rest = m.node_ids(rec.args);
    if (rest.len != 1 or rec.op_name == s) return null;
    const call = try m.resolve_ref(rec.op_name, rec.module_alias, env, rest);
    if (call.kind != .sym or call.sym.kind != .def or call.sym.id != r.sym.id or
        call.scope != r.scope or call.skip != 0) return null;
    const tail = (try builtin(m, rest[0], env, .tail)) orelse return null;
    return if (m.is_ident(tail[0], s)) args[0] else null;
}

fn sequence(m: *Env, q: Query, coeffs: []i64) Error!bool {
    assert(coeffs.len > 0);
    const arg = (try sum_arg(m, q)) orelse return false;
    if (m.node(arg) != .fcn_def) return false;
    const fd = m.node(arg).fcn_def;
    if (fd.bounds.len != 1 or fd.rec_name != invalid) return false;
    const b = m.bound_at(fd.bounds.start);
    const index = name(m, b) orelse return false;
    if (index == q.cell or !try independent(m, b.set_node, q.cell)) return false;
    const dom = (try m.eval_const_simple(b.set_node, q.env)) orelse return false;
    if (m.pool.tag(dom) != .interval or m.pool.get(dom).i != 1 or
        m.pool.interval_hi(dom) != coeffs.len) return false;
    const mul = binary(m, fd.body, .mul) orelse return false;
    const other = if (m.is_fcn_at(mul[0], q.cell, index))
        mul[1]
    else if (m.is_fcn_at(mul[1], q.cell, index))
        mul[0]
    else
        return false;
    if (m.node(other) != .fcn_apply) return false;
    const fa = m.node(other).fcn_apply;
    if (fa.args.len != 1 or !m.is_ident(m.node_ids(fa.args)[0], index) or
        m.is_ident(fa.fcn, q.cell) or m.is_ident(fa.fcn, index)) return false;
    const p = (try m.eval_const_simple(fa.fcn, q.env)) orelse return false;
    if (m.pool.tag(p) != .tuple or m.pool.get(p).n < coeffs.len) return false;
    for (coeffs, 0..) |*x, i| {
        const v = m.pool.kid(p, @intCast(i));
        if (m.pool.tag(v) != .int_v) return false;
        x.* = m.pool.int_of(v);
    }
    return true;
}

fn direct(m: *Env, q: Query, coeffs: []i64) Error!bool {
    assert(coeffs.len <= 64);
    var work: [64]u32 = undefined;
    var count: usize = 1;
    work[0] = q.expr;
    var seen: u64 = 0;
    while (count != 0) {
        count -= 1;
        const node = work[count];
        if (binary(m, node, .add)) |pair| {
            if (count + 2 > work.len) return false;
            @memcpy(work[count..][0..2], pair);
            count += 2;
            continue;
        }
        const mul = binary(m, node, .mul) orelse return false;
        for (0..2) |j| {
            const e = m.node(mul[j]);
            if (e != .fcn_apply or !m.is_ident(e.fcn_apply.fcn, q.cell)) continue;
            const args = m.node_ids(e.fcn_apply.args);
            if (args.len != 1 or m.node(args[0]) != .int_lit) return false;
            const k = m.node(args[0]).int_lit;
            if (k < 1 or k > coeffs.len) return false;
            const bit = @as(u64, 1) << @intCast(k - 1);
            if (seen & bit != 0) return false;
            seen |= bit;
            if (!try independent(m, mul[1 - j], q.cell)) return false;
            const v = (try coefficient(m, mul[1 - j], q.env)) orelse return false;
            if (m.pool.tag(v) != .int_v) return false;
            coeffs[@intCast(k - 1)] = m.pool.int_of(v);
            break;
        } else return false;
    }
    return @popCount(seen) == coeffs.len;
}

fn coefficient(m: *Env, n: u32, env: u32) Error!?u32 {
    assert(n != invalid);
    assert(env < m.cells.items.len);
    const e = m.node(n);
    if (e != .fcn_apply) return m.eval_const_simple(n, env);
    const fa = e.fcn_apply;
    if (fa.args.len != 1) return null;
    const tuple = (try m.eval_const_simple(fa.fcn, env)) orelse return null;
    const index = (try m.eval_const_simple(m.node_ids(fa.args)[0], env)) orelse return null;
    if (m.pool.tag(tuple) != .tuple or m.pool.tag(index) != .int_v) return null;
    const i = m.pool.int_of(index);
    if (i < 1 or i > m.pool.get(tuple).n) return null;
    return m.pool.kid(tuple, @intCast(i - 1));
}
