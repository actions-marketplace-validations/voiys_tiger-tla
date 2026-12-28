//! One immutable summary of the active raw parent. Every speculative miss
//! returns to the intact predicate, including a candidate counterexample.
const std = @import("std");
const assert = std.debug.assert;
const ir = @import("general_ir.zig");
const packed_row = @import("packed_row.zig");
const history = @import("general_ir_comp_history.zig");
const value = @import("value.zig");
const Pool = value.ValuePool;
const Id = value.ValueId;
const Literal = history.Literal;
const Scan = history.Scan;
const Plan = history.Plan;

const Entry = struct { key: Literal, write: u32 = 0, read: u32 = 0 };
const Record = struct { key: Literal, tag: Literal, payload: Id };

fn record(pool: *const Pool, scan: *const Scan, id: Id) ?Record {
    assert(id != value.none);
    assert(scan.key != scan.tag);
    const e = pool.get(id);
    if (e.tag != .record or e.n < 3) return null;
    const tag = pool.record_field_fast(id, scan.tag) orelse return null;
    const key = pool.record_field_fast(id, scan.key) orelse return null;
    const payload = pool.record_field_fast(id, scan.payload) orelse return null;
    const kind = Literal.from(pool.get(tag)) orelse return null;
    if (!kind.comparable(scan.write)) return null;
    return .{
        .key = Literal.from(pool.get(key)) orelse return null,
        .tag = kind,
        .payload = payload,
    };
}

fn slot(ctx: *const ir.PackedExecCtx, vi: u32) ?usize {
    const s = ctx.schema;
    assert(s.active);
    assert(vi < s.n_vars);
    if (s.nodes[s.var_roots[vi]].kind != .leaf) return null;
    return s.var_slot_start[vi];
}

pub const Summary = struct {
    parent: Id = value.none,
    scan: Scan = undefined,
    entries: [16]Entry = undefined,
    len: u8 = 0,
    payload_kind: ?Literal = null,
    sample: Id = value.none,
    sid: u32 = value.none,
    holds: u64 = 0,
    misses: u64 = 0,
    builds: u64 = 0,

    pub fn begin(self: *Summary, sid: u32) void {
        assert(sid != value.none);
        assert(self.len <= self.entries.len);
        if (self.sid != sid) self.parent = value.none;
        self.sid = sid;
    }

    fn find(self: *const Summary, key: Literal) ?usize {
        assert(self.len <= self.entries.len);
        for (self.entries[0..self.len], 0..) |e, i| {
            assert(e.key.comparable(key));
            if (e.key.data == key.data) return i;
        }
        return null;
    }

    // Normalizing a set image can demand even unprojected fields. Require the
    // same scalar types in every record, including any extra columns.
    fn compatible(self: *const Summary, pool: *const Pool, id: Id, r: Record) bool {
        assert(id != value.none);
        assert(pool.get(id).tag == .record);
        const sample = if (self.sample == value.none) id else self.sample;
        const n = pool.get(id).n;
        if (pool.get(sample).n != n) return false;
        if (n > 3) {
            const a = pool.kids_slice(sample);
            const b = pool.kids_slice(id);
            if (!std.mem.eql(u32, a[0..n], b[0..n])) return false;
            for (a[n..][0..n], b[n..][0..n]) |x, y| {
                const lhs = Literal.from(pool.get(x)) orelse return false;
                const rhs = Literal.from(pool.get(y)) orelse return false;
                if (!lhs.comparable(rhs)) return false;
            }
        }
        const payload = Literal.from(pool.get(r.payload)) orelse return false;
        if (self.payload_kind) |kind| if (!kind.comparable(payload)) return false;
        return self.len == 0 or self.entries[0].key.comparable(r.key);
    }

    fn build(self: *Summary, pool: *const Pool, scan: *const Scan, parent: Id) bool {
        assert(pool.get(parent).tag == .tuple);
        assert(!Pool.is_scratch(parent));
        self.parent = value.none;
        self.len = 0;
        self.payload_kind = null;
        self.sample = value.none;
        for (pool.kids_slice(parent)[0..pool.get(parent).n], 1..) |id, i| {
            const r = record(pool, scan, id) orelse return false;
            if (!self.compatible(pool, id, r)) return false;
            if (self.len == 0) {
                self.sample = id;
                self.payload_kind = Literal.from(pool.get(r.payload));
            }
            const j = self.find(r.key) orelse blk: {
                if (self.len == self.entries.len) return false;
                self.entries[self.len] = .{ .key = r.key };
                self.len += 1;
                break :blk self.len - 1;
            };
            const e = &self.entries[j];
            if (r.tag.data == scan.write.data) {
                e.write = @intCast(i);
                e.read = 0;
            } else if (scan.read) |read| {
                // Normalized CHOOSE over an interval takes its least witness.
                if (e.read == 0 and r.tag.data == read.data) e.read = @intCast(i);
            }
        }
        self.scan = scan.*;
        self.parent = parent;
        self.builds += 1;
        return true;
    }

    pub fn prove(
        self: *Summary,
        pool: *Pool,
        plan: *const Plan,
        parent: Id,
        child: Id,
        query: Id,
        compare: Id,
    ) value.Error!bool {
        assert(parent != value.none);
        assert(child != value.none);
        const tail = ir.appended_element(pool, parent, child) orelse return false;
        return self.prove_tail(pool, plan, parent, tail, query, compare);
    }

    fn prove_tail(
        self: *Summary,
        pool: *Pool,
        plan: *const Plan,
        parent: Id,
        tail: Id,
        query: Id,
        compare: Id,
    ) value.Error!bool {
        const scan = &plan.scan;
        assert(scan.payload != scan.key);
        assert(!plan.prefix or scan.read != null);
        const key = Literal.from(pool.get(query)) orelse return false;
        const cmp = Literal.from(pool.get(compare)) orelse return false;
        if (Pool.is_scratch(parent)) return false;
        const r = record(pool, scan, tail) orelse return false;
        if (!r.key.comparable(key)) return false;
        if (self.parent != parent or !std.meta.eql(self.scan, scan.*)) {
            if (!self.build(pool, scan, parent)) return false;
        }
        if (!self.compatible(pool, tail, r)) return false;
        if (self.len == self.entries.len and self.find(r.key) == null) return false;
        const pos = if (self.find(key)) |i|
            (if (plan.prefix) self.entries[i].read else self.entries[i].write)
        else
            0;
        const use_tail = !plan.prefix and r.tag.data == scan.write.data and r.key.data == key.data;
        if (!use_tail and pos == 0) return true;
        const payload = if (use_tail)
            r.payload
        else
            pool.record_field_fast(pool.kids_slice(parent)[pos - 1], scan.payload).?;
        if (!cmp.comparable(Literal.from(pool.get(payload)).?)) return false;
        return pool.value_eq(payload, compare);
    }

    fn check(
        self: *Summary,
        pool: *Pool,
        plan: *const Plan,
        ctx: *ir.PackedExecCtx,
        prev: []const packed_row.LeafId,
    ) value.Error!bool {
        assert(ctx.parent_invariant_verified);
        assert(ctx.nxt_slots == null);
        const next = ctx.cur_slots;
        const g = slot(ctx, plan.guard) orelse return false;
        const guard = Literal.from(pool.get(ctx.leaf_val(next[g]))) orelse return false;
        if (!plan.expected.comparable(guard)) return false;
        if (guard.data != plan.expected.data) return true;
        const h = slot(ctx, plan.scan.seq) orelse return false;
        const k = slot(ctx, plan.query) orelse return false;
        const v = slot(ctx, plan.compare) orelse return false;
        const parent = ctx.leaf_val(prev[h]);
        const child = ctx.leaf_val(next[h]);
        if (ctx.append_slot != h) {
            _ = ir.appended_element(pool, parent, child) orelse return false;
            ctx.append_slot = @intCast(h);
        }
        const tail = pool.kids_slice(child)[pool.get(parent).n];
        return self.prove_tail(
            pool,
            plan,
            parent,
            tail,
            ctx.leaf_val(next[k]),
            ctx.leaf_val(next[v]),
        );
    }

    pub noinline fn holds_packed(
        self: *Summary,
        pool: *Pool,
        plan: *const Plan,
        ctx: *ir.PackedExecCtx,
        prev: []const packed_row.LeafId,
    ) value.Error!bool {
        assert(ctx.parent_invariant_verified);
        assert(prev.len == ctx.cur_slots.len);
        const ok = try self.check(pool, plan, ctx, prev);
        if (ok) self.holds += 1 else self.misses += 1;
        return ok;
    }
};
