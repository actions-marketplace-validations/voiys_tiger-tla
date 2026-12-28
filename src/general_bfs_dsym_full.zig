//! Functions whose complete domain is preserved by every group element.
const std = @import("std");
const assert = std.debug.assert;
const value = @import("value.zig");
const ValueId = value.ValueId;
const Pool = value.ValuePool;
const DirectSym = @import("general_bfs_dsym.zig").DirectSym;
const blocks = @import("general_bfs_dsym_blocks.zig");
const max_sym_elems = @import("general_bfs.zig").max_sym_elems;
const Forward = [max_sym_elems]u8;
const Order = std.math.Order;

// Check the actual domain on each visit. No scratch IDs survive the call.
pub inline fn block(self: *const DirectSym, pool: *const Pool, id: ValueId) ?u8 {
    const e = pool.get(id);
    if (e.tag != .fcn or !e.deep or e.n < 2) return null;
    const keys = pool.kids_slice(id)[0..e.n];
    const first = pool.get(keys[0]);
    if (first.tag != .model_v) return null;
    const idx = self.lookup_sym(first.a) orelse return null;
    const b = self.elem_block[idx];
    if (idx != self.block_off[b] or e.n != self.block_len[b]) return null;
    assert(b < self.block_count);
    assert(e.n <= max_sym_elems);
    for (keys[1..], 1..) |key, i| {
        const k = pool.get(key);
        if (k.tag != .model_v or k.a != self.elem_strs[idx + i]) return null;
    }
    return b;
}

pub fn scatter(
    self: *const DirectSym,
    pool: *Pool,
    src: ValueId,
    b: u8,
    fwd: *const Forward,
) value.Error!ValueId {
    assert(b < self.block_count);
    assert(pool.get(src).n == self.block_len[b]);
    const n = self.block_len[b];
    const off = self.block_off[b];
    var out: [max_sym_elems]ValueId = undefined;
    for (0..n) |i| {
        const child = pool.kid(src, @intCast(n + i));
        out[fwd[off + i]] = (try self.permuted_fwd(pool, child, fwd)).?;
    }
    if (std.mem.eql(ValueId, out[0..n], pool.kids_slice(src)[n..])) return src;
    // Growing scratch storage can relocate the domain. Reserve before borrowing it.
    try pool.arenas[@backingInt(value.Where.scratch)].reserve_one(pool.gpa, 2 * n);
    return pool.mk_fcn_sorted(.scratch, pool.kids_slice(src)[0..n], out[0..n]);
}

const Pair = struct { src: ValueId, best: ValueId };

// Lexicographic DFS. Unsupported shapes and excessive nesting use the generic
// builder and comparator, preserving their normalization and error semantics.
fn compare(
    self: *const DirectSym,
    pool: *Pool,
    src: ValueId,
    best: ValueId,
    fwd: *const Forward,
) value.Error!?Order {
    assert(self.memo_epoch == pool.scratch_epoch);
    assert(self.moved != 0);
    var stack: [max_sym_elems * 2]Pair = undefined;
    stack[0] = .{ .src = src, .best = best };
    var len: usize = 1;
    while (len > 0) {
        len -= 1;
        const pair = stack[len];
        const e = pool.get(pair.src);
        switch (e.tag) {
            .bool_v, .int_v, .str_v, .interval, .model_v => {
                const img = (try self.permuted_fwd(pool, pair.src, fwd)).?;
                if (img == pair.best) continue;
                const cmp = try pool.value_cmp(img, pair.best);
                if (cmp != .eq) return cmp;
            },
            .tuple, .record, .fcn => {
                const other = pool.get(pair.best);
                if (!e.deep or !other.deep or e.tag != other.tag) return null;
                if (e.n != other.n or len + e.n > stack.len) return null;
                const a = pool.kids_slice(pair.src);
                const z = pool.kids_slice(pair.best);
                const start = if (e.tag == .tuple) 0 else e.n;
                if (!std.mem.eql(ValueId, a[0..start], z[0..start])) return null;
                const off = if (e.tag == .fcn)
                    self.block_off[block(self, pool, pair.src) orelse return null]
                else
                    null;
                var i = e.n;
                while (i > 0) {
                    i -= 1;
                    const j = if (off) |o| self.inv_fwd[o + i] else i;
                    stack[len] = .{ .src = a[start + j], .best = z[start + i] };
                    len += 1;
                }
            },
            else => return null,
        }
    }
    return .eq;
}

pub fn candidate(
    self: *DirectSym,
    checker: anytype,
    src: ValueId,
    best: ValueId,
    fwd: *const Forward,
    out: *ValueId,
) value.Error!Order {
    assert(src != value.none);
    assert(best != value.none);
    const pool = &checker.env.pool;
    blocks.begin_fwd(self, pool, fwd);
    if (self.moved == 0 and pool.get(src).deep) {
        out.* = src;
        return if (src == best) .eq else pool.value_cmp(src, best);
    }
    if (self.moved != 0 and pool.tag(src) == .fcn) {
        if (try compare(self, pool, src, best, fwd)) |cmp| {
            out.* = if (cmp == .lt) try self.permute_fwd(checker, src, fwd) else best;
            return cmp;
        }
    }
    out.* = try self.permute_fwd(checker, src, fwd);
    if (out.* == best and pool.get(best).deep) return .eq;
    return pool.value_cmp(out.*, best);
}

// For small groups, filter the precomputed permutations by the cells left
// after deterministic refinement. Only tied images can win a later slot.
pub const Small = struct {
    const limit = 24;
    const elements = @import("general_bfs_sym_util.zig").max_small_elems;
    forward: [limit]Forward = undefined,
    sends: [elements][elements]u32 = @splat(@splat(0)),

    pub fn init(self: *Small, ds: *const DirectSym) void {
        assert(ds.small_m <= limit);
        assert(ds.elem_count <= elements);
        self.sends = @splat(@splat(0));
        for (0..ds.small_m) |p| {
            for (0..ds.elem_count) |i| {
                const t = ds.small_elem_img[i][p];
                self.forward[p][i] = t;
                self.sends[i][t] |= @as(u32, 1) << @intCast(p);
            }
        }
    }

    fn survivors(self: *const Small, ds: *const DirectSym) u32 {
        assert(ds.small_m <= limit);
        var mask = (@as(u32, 1) << @intCast(ds.small_m)) - 1;
        for (ds.cells[0..ds.cell_count]) |cell| {
            const off = ds.block_off[cell.block];
            if (@popCount(cell.src) == ds.block_len[cell.block]) continue;
            var src = cell.src;
            while (src != 0) : (src &= src - 1) {
                var dst = cell.dst;
                var allowed: u32 = 0;
                while (dst != 0) : (dst &= dst - 1) {
                    allowed |= self.sends[off + @ctz(src)][@ctz(dst)];
                }
                mask &= allowed;
            }
        }
        assert(mask != 0);
        return mask;
    }

    // A permutation cannot change record arity or field names. Within a run
    // of identical schemas, minimize the next sorted key one field at a time.
    // Each bit in remaining[i] means key i has yet to be emitted in that image.
    pub fn record_domain(
        self: *const Small,
        ds: *const DirectSym,
        pool: *const Pool,
        v: ValueId,
        initial: u32,
    ) u32 {
        const e = pool.get(v);
        if (!e.deep or e.tag != .fcn or e.n > 32 or e.n == 0) return initial;
        const keys = pool.kids_slice(v)[0..e.n];
        for (keys) |key| if (pool.tag(key) != .record) return initial;
        assert(initial != 0);
        assert(e.n <= 32);
        var mask = initial;
        var start: usize = 0;
        while (start < keys.len) {
            const n = pool.get(keys[start]).n;
            const names = pool.kids_slice(keys[start])[0..n];
            var end = start + 1;
            while (end < keys.len) : (end += 1) {
                if (pool.get(keys[end]).n != n) break;
                if (!std.mem.eql(u32, names, pool.kids_slice(keys[end])[0..n])) break;
            }
            var remaining: [32]u32 = @splat(mask);
            for (start..end) |_| {
                var tied: [32]u32 = undefined;
                for (start..end) |i| tied[i] = remaining[i] & mask;
                for (n..2 * n) |field| {
                    mask = self.least_field(
                        ds,
                        pool,
                        keys[start..end],
                        tied[start..end],
                        field,
                    ) orelse return mask;
                    if (@popCount(mask) == 1) return mask;
                }
                // Distinct domain keys stay distinct under a bijection.
                for (start..end) |i| remaining[i] &= ~tied[i];
            }
            start = end;
        }
        return mask;
    }

    fn least_field(
        self: *const Small,
        ds: *const DirectSym,
        pool: *const Pool,
        keys: []const ValueId,
        tied: []u32,
        field: usize,
    ) ?u32 {
        assert(keys.len == tied.len);
        assert(keys.len > 0);
        var least: value.Entry = undefined;
        var keep: u32 = 0;
        for (keys, tied, 0..) |key, *bits, i| {
            if (bits.* == 0) continue;
            var entry = pool.get(pool.kids_slice(key)[field]);
            if (!Pool.is_scalar_tag(entry.tag)) return null;
            if (entry.tag == .model_v) {
                if (ds.lookup_sym(entry.a)) |idx| {
                    const b = ds.elem_block[idx];
                    for (self.sends[idx][0..ds.block_len[b]], 0..) |sends, t| {
                        if (bits.* & sends == 0) continue;
                        bits.* &= sends;
                        entry.a = ds.elem_strs[ds.block_off[b] + t];
                        break;
                    }
                }
            }
            const cmp = if (keep == 0) Order.lt else Pool.cmp_scalar_entries(
                entry,
                least,
            ) orelse return null;
            switch (cmp) {
                .gt => bits.* = 0,
                .eq => keep |= bits.*,
                .lt => {
                    @memset(tied[0..i], 0);
                    least = entry;
                    keep = bits.*;
                },
            }
        }
        assert(keep != 0);
        return keep;
    }

    pub fn minimize(
        self: *const Small,
        ds: *DirectSym,
        checker: anytype,
        v: ValueId,
        mask: u32,
        best: *ValueId,
    ) value.Error!u32 {
        assert(mask != 0);
        assert(v != value.none);
        best.* = try ds.permute_fwd(checker, v, &self.forward[@ctz(mask)]);
        var keep = mask & (~mask + 1);
        var rest = mask & (mask - 1);
        while (rest != 0) : (rest &= rest - 1) {
            const bit = rest & (~rest + 1);
            var img: ValueId = undefined;
            switch (try candidate(ds, checker, v, best.*, &self.forward[@ctz(rest)], &img)) {
                .gt => {},
                .eq => keep |= bit,
                .lt => {
                    keep = bit;
                    best.* = img;
                },
            }
        }
        return keep;
    }

    pub fn canonical(
        self: *const Small,
        ds: *DirectSym,
        checker: anytype,
        base: []const ValueId,
    ) value.Error![]const ValueId {
        assert(ds.small_m > 0);
        assert(ds.small_m <= limit);
        const order = checker.perm_order.items;
        const best = checker.perm_best.items;
        var k: usize = 0;
        while (k < order.len and ds.cell_count < ds.elem_count) : (k += 1) {
            if (try ds.refine_value(checker, base[order[k]]) == .need_branch) break;
        }
        // Every completion has the same minimum prefix. Delay building it until
        // a winner is known, so a single forward map serves all remaining images.
        var mask = self.survivors(ds);
        var end = k;
        while (end < order.len and @popCount(mask) > 1) : (end += 1) {
            const slot = order[end];
            mask = self.record_domain(ds, &checker.env.pool, base[slot], mask);
            if (@popCount(mask) == 1) break;
            mask = try self.minimize(ds, checker, base[slot], mask, &best[slot]);
        }
        const winner = &self.forward[@ctz(mask)];
        for (order, 0..) |slot, i| {
            if (i >= k and i < end) continue;
            best[slot] = try ds.permute_fwd(checker, base[slot], winner);
        }
        return best;
    }
};
