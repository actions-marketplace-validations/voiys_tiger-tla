//! Recognize guarded extremal witnesses over one indexed sequence. This pass only
//! attaches proofs to state invariants. It never rewrites the executable predicate.
const std = @import("std");
const assert = std.debug.assert;
const core = @import("core_ir.zig");
const Compiler = @import("general_ir_comp.zig").Compiler;
const types = @import("general_ir_types.zig");
const stdlib = @import("stdlib.zig");
const value = @import("value.zig");
const invalid = core.invalid_id;

pub const Literal = struct {
    tag: value.Tag,
    data: i64,
    family: u32 = 0,

    pub fn from(e: value.Entry) ?Literal {
        return switch (e.tag) {
            .int_v, .bool_v => .{ .tag = e.tag, .data = e.i },
            .str_v, .model_v => .{ .tag = e.tag, .data = e.a, .family = e.b },
            else => null,
        };
    }

    pub fn comparable(a: Literal, b: Literal) bool {
        return a.tag == b.tag and a.family == b.family;
    }
};

pub const Scan = struct {
    seq: u32,
    tag: u32,
    key: u32,
    payload: u32,
    write: Literal,
    read: ?Literal = null,
};

pub const Plan = struct {
    scan: Scan,
    guard: u32,
    expected: Literal,
    query: u32,
    compare: u32,
    prefix: bool,
};

pub fn compile(
    c: *const Compiler,
    roots: []const core.ExprId,
    preds: []types.CompiledPred,
) error{OutOfMemory}![]const Plan {
    assert(roots.len == preds.len);
    assert(c.model.var_count == c.model.var_names.len);
    if (c.model.any_shadowed_ops != 0) return &.{};
    var plans: std.ArrayList(Plan) = .empty;
    defer plans.deinit(c.gpa);
    for (roots, preds) |root, *pred| {
        if (plans.items.len >= types.invalid_u16 or pred.read_nxt_mask != 0) continue;
        if (!c.analyze_mask(root, false).parallel_safe) continue;
        var tree: Tree = .{ .c = c, .ir = c.ir() };
        if (!tree.expand(root)) continue;
        const plan = tree.recognize() orelse continue;
        pred.history_idx = @intCast(plans.items.len);
        try plans.append(c.gpa, plan);
    }
    // A latest-write proof may maintain a second witness for a compatible read proof.
    for (plans.items) |*p| {
        if (p.prefix) continue;
        for (plans.items) |q| {
            if (!q.prefix) continue;
            var scan = q.scan;
            scan.read = null;
            if (std.meta.eql(scan, p.scan)) {
                p.scan = q.scan;
                break;
            }
        }
    }
    return plans.toOwnedSlice(c.gpa);
}

const Ref = struct { id: core.ExprId, env: u16 = 0 };
const Binding = struct { sym: core.SymId, arg: Ref, prev: u16, binder: u16 = 0 };
const Node = struct {
    ref: Ref,
    first: u16 = 0,
    len: u16 = 0,
    binder: u16 = 0,
};

const Test = struct { field: u32, rhs: u16 };
const Match = struct { tag: u32, key: u32, query: u32, literal: Literal };
const Tree = struct {
    c: *const Compiler,
    ir: *const core.CoreIr,
    nodes: [192]Node = undefined,
    binds: [128]Binding = undefined,
    count: u16 = 1,
    bound: u16 = 0,

    fn bind(t: *Tree, b: Binding) ?u16 {
        assert(b.prev <= t.bound);
        assert(b.sym < t.ir.syms.len);
        if (t.bound == t.binds.len or t.ir.syms[b.sym].nxt_phase_lost) return null;
        t.binds[t.bound] = b;
        t.bound += 1;
        return t.bound;
    }

    fn lookup(t: *const Tree, r: Ref) ?Binding {
        assert(r.id < t.ir.tags.len);
        assert(r.env <= t.bound);
        var head = r.env;
        while (head != 0) {
            const b = t.binds[head - 1];
            if (b.sym == t.ir.a[r.id]) return b;
            head = b.prev;
        }
        return null;
    }

    fn call(t: *Tree, r: Ref) ?Ref {
        assert(r.id < t.ir.tags.len);
        assert(t.ir.tags[r.id] == .op_call);
        const ci = t.ir;
        const sym = ci.syms[ci.a[r.id]];
        if (sym.nxt_phase_lost or sym.def_in_nxt or sym.is_rec) return null;
        var body: Ref = undefined;
        var params: []const u32 = undefined;
        if (t.lookup(r)) |b| {
            if (b.binder != 0 or ci.tags[b.arg.id] != .lambda) return null;
            params = ci.syms_slice(ci.a[b.arg.id], ci.b[b.arg.id]);
            body = .{ .id = ci.c[b.arg.id], .env = b.arg.env };
        } else {
            if (sym.def_idx >= t.c.model.defs.len) return null;
            const def = t.c.def_of(sym.def_idx);
            if (def.is_recursive or def.impure or def.body == invalid) return null;
            params = t.c.def_params(sym.def_idx);
            body = .{ .id = def.body };
        }
        const args = ci.ids_slice(ci.b[r.id], ci.c[r.id]);
        assert(body.id < ci.tags.len);
        if (args.len != params.len) return null;
        for (params, args) |s, a| {
            body.env = t.bind(.{
                .sym = s,
                .prev = body.env,
                .arg = .{ .id = a, .env = r.env },
            }) orelse return null;
        }
        return body;
    }

    // Substitutions remember the caller's lexical environment. Each expansion of
    // a quantifier gets a fresh identity, including repeated calls to the same def.
    fn resolve(t: *Tree, n: *Node) bool {
        const ci = t.ir;
        for (0..64) |_| {
            const r = n.ref;
            const i = r.id;
            assert(i < ci.tags.len);
            assert(r.env <= t.bound);
            switch (ci.tags[i]) {
                .let_bind => {
                    n.ref.env = t.bind(.{
                        .sym = ci.a[i],
                        .arg = .{ .id = ci.b[i], .env = r.env },
                        .prev = r.env,
                    }) orelse return false;
                    n.ref.id = ci.c[i];
                },
                .local_ref => {
                    const b = t.lookup(r) orelse return false;
                    if (b.binder != 0) {
                        n.binder = b.binder;
                        return true;
                    }
                    n.ref = b.arg;
                },
                .op_call => n.ref = t.call(r) orelse return false,
                .state_var => return ci.b[i] == 0 and ci.a[i] < t.c.model.var_count,
                else => return true,
            }
        }
        return false;
    }

    fn expand(t: *Tree, root: u32) bool {
        const ci = t.ir;
        assert(root < ci.tags.len);
        assert(t.count == 1);
        t.nodes[0] = .{ .ref = .{ .id = root } };
        var k: u16 = 0;
        while (k < t.count) : (k += 1) {
            const n = &t.nodes[k];
            if (!t.resolve(n)) return false;
            const i = n.ref.id;
            var pair: [2]u32 = undefined;
            var env = n.ref.env;
            const args = switch (ci.tags[i]) {
                .state_var, .local_ref, .int_lit, .str_lit, .bool_lit, .const_val => continue,
                .op, .builtin_call => ci.ids_slice(ci.b[i], ci.c[i]),
                .field_get => ci.a[i..][0..1],
                .fcn_apply => blk: {
                    if (ci.c[i] != 1) return false;
                    pair = .{ ci.a[i], ci.ids_slice(ci.b[i], 1)[0] };
                    break :blk &pair;
                },
                .set_map, .set_filter, .quant_ex, .choose => blk: {
                    n.binder = k + 1;
                    env = t.bind(.{
                        .sym = ci.a[i],
                        .prev = env,
                        .binder = n.binder,
                        .arg = n.ref,
                    }) orelse return false;
                    pair = .{ ci.b[i], ci.c[i] };
                    break :blk &pair;
                },
                else => return false,
            };
            if (args.len > t.nodes.len - t.count) return false;
            n.first = t.count;
            n.len = @intCast(args.len);
            for (args, 0..) |arg, j| {
                t.nodes[t.count] = .{ .ref = .{
                    .id = arg,
                    .env = if (j == 0) n.ref.env else env,
                } };
                t.count += 1;
            }
        }
        return true;
    }

    fn tag(t: *const Tree, x: u16) core.ExprTag {
        assert(x < t.count);
        assert(t.nodes[x].ref.id < t.ir.tags.len);
        return t.ir.tags[t.nodes[x].ref.id];
    }

    fn op(t: *const Tree, x: u16, kind: core.CoreOp, len: u16) ?u16 {
        assert(x < t.count);
        assert(t.nodes[x].first + t.nodes[x].len <= t.count);
        const n = t.nodes[x];
        if (t.tag(x) != .op or n.len != len or t.ir.op_of(n.ref.id) != kind) return null;
        return n.first;
    }

    fn variable(t: *const Tree, x: u16) ?u32 {
        assert(x < t.count);
        assert(t.nodes[x].ref.id < t.ir.tags.len);
        if (t.tag(x) != .state_var) return null;
        return t.ir.a[t.nodes[x].ref.id];
    }

    fn literal(t: *const Tree, x: u16) ?Literal {
        assert(x < t.count);
        assert(t.nodes[x].ref.id < t.ir.tags.len);
        const i = t.nodes[x].ref.id;
        const a = t.ir.a[i];
        return switch (t.tag(x)) {
            .int_lit => blk: {
                const v = t.ir.int_lit_val(i);
                if (v < value.tlc_int_min or v > value.tlc_int_max) return null;
                break :blk .{ .tag = .int_v, .data = v };
            },
            .str_lit => .{ .tag = .str_v, .data = a },
            .bool_lit => .{ .tag = .bool_v, .data = a },
            .const_val => Literal.from((t.ir.const_pool orelse t.c.pool).get(t.ir.consts[a])),
            else => null,
        };
    }

    fn bound_ref(t: *const Tree, x: u16, binder: u16) bool {
        assert(binder != 0);
        assert(binder <= t.count);
        return t.tag(x) == .local_ref and t.nodes[x].binder == binder;
    }

    fn indexed(t: *const Tree, x: u16, seq: u32, binder: u16) bool {
        assert(seq < t.c.model.var_count);
        assert(binder != 0);
        if (t.tag(x) != .fcn_apply) return false;
        const a = t.nodes[x].first;
        return t.variable(a) == seq and t.bound_ref(a + 1, binder);
    }

    fn one(t: *const Tree, x: u16) bool {
        assert(x < t.count);
        assert(t.nodes[x].ref.id < t.ir.tags.len);
        const v = t.literal(x) orelse return false;
        return v.tag == .int_v and v.data == 1;
    }

    fn range(t: *const Tree, x: u16, seq: u32, prefix: bool, after: ?u16) bool {
        assert(seq < t.c.model.var_count);
        assert(x < t.count);
        if (!prefix) return t.variable(t.op(x, .domain, 1) orelse return false) == seq;
        const args = t.op(x, .dot_dot, 2) orelse return false;
        if (after) |binder| {
            const add = t.op(args, .add, 2) orelse return false;
            if (!t.bound_ref(add, binder) or !t.one(add + 1)) return false;
        } else if (!t.one(args)) return false;
        const sub = t.op(args + 1, .sub, 2) orelse return false;
        if (!t.one(sub + 1) or t.tag(sub) != .builtin_call) return false;
        const len = t.nodes[sub];
        const bi = t.ir.a[len.ref.id];
        if (bi >= stdlib.table.len or stdlib.table[bi].info.id != .len) return false;
        return len.len == 1 and t.variable(len.first) == seq;
    }

    fn field_test(t: *const Tree, x: u16, seq: u32, binder: u16, image: bool) ?Test {
        assert(binder != 0);
        assert(seq < t.c.model.var_count);
        const eq = t.op(x, .eq, 2) orelse return null;
        const left = t.tag(eq) == .field_get;
        const field = if (left) eq else eq + 1;
        if (t.tag(field) != .field_get) return null;
        const base = t.nodes[field].first;
        if (image) {
            if (!t.bound_ref(base, binder)) return null;
        } else if (!t.indexed(base, seq, binder)) return null;
        return .{ .field = t.ir.b[t.nodes[field].ref.id], .rhs = if (left) eq + 1 else eq };
    }

    fn match(t: *const Tree, x: u16, seq: u32, binder: u16, image: bool) ?Match {
        assert(x < t.count);
        assert(binder != 0);
        const a = t.op(x, .and_, 2) orelse return null;
        return t.tests(a, a + 1, seq, binder, image);
    }

    fn tests(t: *const Tree, a: u16, b: u16, seq: u32, binder: u16, image: bool) ?Match {
        assert(a < t.count);
        assert(b < t.count);
        const lhs = t.field_test(a, seq, binder, image) orelse return null;
        const rhs = t.field_test(b, seq, binder, image) orelse return null;
        const first = t.variable(rhs.rhs) != null;
        const key = if (first) rhs else lhs;
        const kind = if (first) lhs else rhs;
        if (key.field == kind.field) return null;
        return .{
            .tag = kind.field,
            .key = key.field,
            .query = t.variable(key.rhs) orelse return null,
            .literal = t.literal(kind.rhs) orelse return null,
        };
    }

    const Parts = struct { test_pair: Match, last: u16 };

    fn parts(t: *const Tree, x: u16, seq: u32, binder: u16) ?Parts {
        assert(x < t.count);
        assert(binder != 0);
        if (t.op(x, .and_, 3)) |a| return .{
            .test_pair = t.tests(a, a + 1, seq, binder, false) orelse return null,
            .last = a + 2,
        };
        const a = t.op(x, .and_, 2) orelse return null;
        if (t.op(a + 1, .and_, 2)) |b| return .{
            .test_pair = t.tests(a, b, seq, binder, false) orelse return null,
            .last = b + 1,
        };
        return .{ .test_pair = t.match(a, seq, binder, false) orelse return null, .last = a + 1 };
    }

    const Witness = struct { event: Match, write: Literal };

    fn witness(t: *const Tree, x: u16, seq: u32, prefix: bool) ?Witness {
        assert(t.tag(x) == .choose or t.tag(x) == .quant_ex);
        assert(t.nodes[x].binder != 0);
        const outer = t.nodes[x];
        if (!t.range(outer.first, seq, prefix, null)) return null;
        const p = t.parts(outer.first + 1, seq, outer.binder) orelse return null;
        const ex = t.op(p.last, .not_op, 1) orelse return null;
        if (t.tag(ex) != .quant_ex) return null;
        const inner = t.nodes[ex];
        assert(inner.binder != 0);
        assert(inner.binder != outer.binder);
        if (!t.range(inner.first, seq, prefix, outer.binder)) return null;
        const w = if (prefix)
            t.match(inner.first + 1, seq, inner.binder, false) orelse return null
        else blk: {
            const q = t.parts(inner.first + 1, seq, inner.binder) orelse return null;
            const gt = t.op(q.last, .gt, 2) orelse return null;
            if (!t.bound_ref(gt, inner.binder) or !t.bound_ref(gt + 1, outer.binder)) return null;
            break :blk q.test_pair;
        };
        var expected = p.test_pair;
        if (prefix) {
            if (!w.literal.comparable(expected.literal) or w.literal.data == expected.literal.data)
                return null;
            expected.literal = w.literal;
        }
        if (!std.meta.eql(w, expected)) return null;
        return .{ .event = p.test_pair, .write = w.literal };
    }

    fn nonempty(t: *const Tree, x: u16, seq: u32) ?Match {
        assert(x < t.count);
        assert(seq < t.c.model.var_count);
        if (t.tag(x) == .quant_ex) {
            const q = t.nodes[x];
            if (!t.range(q.first, seq, false, null)) return null;
            return t.match(q.first + 1, seq, q.binder, false);
        }
        const ne = t.op(x, .ne, 2) orelse return null;
        const f = if (t.tag(ne) == .set_filter) ne else ne + 1;
        if (t.tag(f) != .set_filter) return null;
        const empty = if (f == ne) ne + 1 else ne;
        if (!t.c.is_empty_set_lit(t.nodes[empty].ref.id)) return null;
        const filter = t.nodes[f];
        if (t.tag(filter.first) != .set_map) return null;
        const map = t.nodes[filter.first];
        if (!t.range(map.first, seq, false, null)) return null;
        if (!t.indexed(map.first + 1, seq, map.binder)) return null;
        return t.match(filter.first + 1, seq, filter.binder, true);
    }

    fn recognize(t: *const Tree) ?Plan {
        assert(t.count > 0);
        assert(t.count <= t.nodes.len);
        const imp = t.op(0, .imp, 2) orelse return null;
        const nested = t.op(imp + 1, .imp, 2);
        assert(imp + 1 < t.count);
        const guard = if (nested != null) imp else t.op(imp, .and_, 2) orelse return null;
        const exists = nested orelse guard + 1;
        const g = t.op(guard, .eq, 2) orelse return null;
        const gv = t.variable(g) != null;
        const eq = t.op(if (nested != null) exists + 1 else imp + 1, .eq, 2) orelse return null;
        const lhs = t.tag(eq) == .field_get;
        const f = if (lhs) eq else eq + 1;
        if (t.tag(f) != .field_get) return null;
        const base = t.nodes[f].first;
        if (t.tag(base) != .fcn_apply) return null;
        const a = t.nodes[base].first;
        const seq = t.variable(a) orelse return null;
        if (t.tag(a + 1) != .choose) return null;
        const prefix = t.op(t.nodes[a + 1].first, .dot_dot, 2) != null;
        const w = t.witness(a + 1, seq, prefix) orelse return null;
        if (prefix) {
            if (t.tag(exists) != .quant_ex) return null;
            const e = t.witness(exists, seq, true) orelse return null;
            if (!std.meta.eql(e, w)) return null;
        } else {
            const e = t.nonempty(exists, seq) orelse return null;
            if (!std.meta.eql(e, w.event)) return null;
        }
        const payload = t.ir.b[t.nodes[f].ref.id];
        if (payload == w.event.key or payload == w.event.tag) return null;
        return .{
            .guard = t.variable(if (gv) g else g + 1) orelse return null,
            .expected = t.literal(if (gv) g + 1 else g) orelse return null,
            .query = w.event.query,
            .compare = t.variable(if (lhs) eq + 1 else eq) orelse return null,
            .prefix = prefix,
            .scan = .{
                .seq = seq,
                .key = w.event.key,
                .tag = w.event.tag,
                .payload = payload,
                .write = w.write,
                .read = if (prefix) w.event.literal else null,
            },
        };
    }
};
