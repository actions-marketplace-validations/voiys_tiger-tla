//! A universal over independent cells selects a stable subsequence of each
//! mixed-radix digit. Keep every rejection speculative until the last test.
const std = @import("std");
const assert = std.debug.assert;
const et = @import("eval_types.zig");
const invalid = @import("intern.zig").invalid_id;
const levels = @import("eval_levels.zig");
const value = @import("value.zig");
const Env = @import("eval.zig").ModelEnv;
const Cursor = value.ProductCursor;
const probe = @import("eval_entry.zig").probe;

fn independent(m: *Env, body: u32, f: u32, k: u32) value.Error!bool {
    assert(f != k);
    assert(body != invalid);
    var work: std.ArrayList(u32) = .empty;
    defer work.deinit(m.gpa);
    try work.append(m.gpa, body);
    for (0..256) |_| {
        const node = work.pop() orelse return true;
        if (m.is_fcn_at(node, f, k)) continue;
        switch (m.node(node)) {
            .ident => |i| if (i.name == f) return false,
            .apply => |a| if (a.op_name == f or a.module_alias != invalid) return false,
            .quant => |q| {
                for (0..q.bounds.len) |i| {
                    const b = m.bound_at(q.bounds.start + @as(u32, @intCast(i)));
                    for (m.str_ids(b.names)) |name| if (name == f or name == k) return false;
                }
            },
            .op, .bool_lit, .str_lit, .int_lit, .fcn_apply, .field_access, .if_expr => {},
            else => return false,
        }
        try m.node_children(node, &work);
    }
    return false;
}

const Cell = struct {
    env: u32,
    f: u32,
    k: u32,
    body: u32,

    fn accepts(c: Cell, m: *Env, cur: *const Cursor, key: u32, index: u32) value.Error!?bool {
        assert(index < cur.range_n);
        assert(c.env < m.cells_frozen);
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
        const v = if (cur.range_is_intv)
            try m.pool.mk_int(cur.range_lo + index)
        else
            m.pool.kid(cur.b, index);
        const single = try m.pool.mk_fcn_sorted(.scratch, &.{key}, &.{v});
        const env = try m.bind_val(try m.bind_val(c.env, c.f, single), c.k, key);
        const answer = (try probe(m, c.body, env)) orelse return null;
        if (m.pool.tag(answer) != .bool_v) return null;
        return m.pool.bool_of(answer);
    }
};

pub fn select(
    m: *Env,
    cur: *Cursor,
    set: u32,
    bound: et.Bound,
    pred: u32,
    env: u32,
) value.Error!void {
    assert(cur.kind == .fcn_set);
    assert(cur.n > 0);
    assert(cur.range_n > 0);
    if (!m.frozen or !m.can_rewind_eval() or m.step_budget != null or
        m.has_cur_state or m.prime_depth != 0 or m.any_shadowed_ops != 0 or
        env >= m.cells_frozen or bound.is_tuple or bound.names.len != 1 or
        cur.n > 65536 / cur.range_n or m.pool.has_lazy(set)) return;
    var parts: [32]u32 = undefined;
    const count = m.flatten_conjs(pred, &parts);
    if (count == 0 or m.node(parts[0]) != .quant) return;
    const q = m.node(parts[0]).quant;
    if (!q.is_forall or q.bounds.len != 1) return;
    const b = m.bound_at(q.bounds.start);
    if (b.is_tuple or b.names.len != 1 or b.set_node == invalid) return;
    const f = m.str_ids(bound.names)[0];
    const k = m.str_ids(b.names)[0];
    if (f == k or !try independent(m, q.body, f, k)) return;
    if (!try levels.cacheable_body(m, b.set_node, env, &.{})) return;
    if (!try levels.cacheable_body(m, q.body, env, &.{ f, k })) return;
    const e = m.pool.get(set);
    if (m.pool.tag(e.b) != .interval and !m.pool.is_sorted_set(cur.b)) return;
    const blocked = try m.bind_val(env, f, m.pool.empty_tuple);
    defer value.truncate_list(&m.cells, blocked);
    const dom = (try m.eval_const_simple(b.set_node, blocked)) orelse return;
    if (dom != e.a) {
        if (m.pool.tag(dom) != .interval or m.pool.tag(e.a) != .interval or
            m.pool.get(dom).i != m.pool.get(e.a).i or
            m.pool.interval_hi(dom) != m.pool.interval_hi(e.a)) return;
    }
    const cell: Cell = .{ .env = env, .f = f, .k = k, .body = q.body };
    try cur.ordinals.resize(m.gpa, cur.n * cur.range_n);
    try cur.sizes.resize(m.gpa, cur.n);
    var empty = false;
    for (cur.comps.items, cur.sizes.items, 0..) |key, *size, i| {
        size.* = 0;
        for (0..cur.range_n) |j| {
            const index: u32 = @intCast(j);
            const ok = (try cell.accepts(m, cur, key, index)) orelse return;
            if (!ok) continue;
            cur.ordinals.items[i * cur.range_n + size.*] = index;
            size.* += 1;
        }
        if (size.* == 0) empty = true;
    }
    cur.selected = true;
    cur.done = empty;
    cur.certified = count == 1;
}

// Resume each containing conjunction exactly as ev_junction would after
// its leftmost child succeeded. No other operand has been evaluated yet.
pub fn resume_filter(m: *Env, root: u32, env: u32, lazy: bool) value.Error!void {
    assert(env < m.cells.items.len);
    assert(root != invalid);
    var n = root;
    for (0..32) |_| {
        const e = m.node(n);
        if (e != .op or (e.op.kind != .and_op and e.op.kind != .conj_list) or
            e.op.args.len == 0) break;
        try m.push_eval(n, env, lazy);
        m.top().step = 1;
        n = m.node_ids(e.op.args)[0];
    }
    if (m.node(n) != .quant) return m.push_eval(n, env, lazy);
    try m.vstack.append(m.gpa, m.pool.mk_bool(true));
}
