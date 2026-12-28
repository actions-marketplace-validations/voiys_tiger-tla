//! Iterative coset search for a certified subgroup. Keep the winning map, not
//! scratch IDs. Only the final materialization escapes the per-candidate mark.
const std = @import("std");
const assert = std.debug.assert;
const value = @import("value.zig");
const bfs = @import("general_bfs.zig");
const unpacked = @import("general_bfs_seval_unpacked.zig");
const Group = @import("general_bfs_sym_bsgs.zig").BsgsGroup;
const Id = value.ValueId;

const Images = struct {
    group: *const Group,
    memo: *value.EpochMap(u64, Id),
    lanes: [2][]const u32,

    fn lookup(img: *const Images, pool: *value.ValuePool, id: Id, lane: u32) value.Error!?Id {
        assert(lane < img.lanes.len);
        assert(id != value.none);
        const e = pool.get(id);
        switch (e.tag) {
            .bool_v, .int_v, .str_v, .interval => return id,
            .model_v => {
                const i = img.group.index.get(e.a) orelse return id;
                return try pool.mk_model(img.group.names[img.lanes[lane][i]]);
            },
            .tuple, .fcn, .record, .set_enum => if (e.n == 0) return id,
            else => {},
        }
        return img.memo.get((@as(u64, lane) << 32) | id);
    }
};

// A suffix whose next base point is b fixes all dense indices < b.
// Lazy or unfamiliar shapes defer comparison to a complete map.
fn fixed_below(
    ck: anytype,
    group: *const Group,
    root: Id,
) value.Error!u32 {
    assert(root != value.none);
    assert(ck.perm_work.items.len == 0);
    const pool = &ck.env.pool;
    var bound: u32 = 0;
    defer ck.perm_work.clearRetainingCapacity();
    try ck.perm_work.append(ck.gpa, .{ .id = root });
    while (ck.perm_work.pop()) |f| {
        const e = pool.get(f.id);
        switch (e.tag) {
            .model_v => if (group.index.get(e.a)) |i| {
                bound = @max(bound, i + 1);
            },
            .bool_v, .int_v, .str_v, .interval => {},
            .tuple, .record, .fcn, .set_enum => {
                if (!e.deep) return @intCast(group.names.len);
                const start = if (e.tag == .record) e.n else 0;
                for (pool.kids_slice(f.id)[start..]) |id| {
                    try ck.perm_work.append(ck.gpa, .{ .id = id });
                }
            },
            else => return @intCast(group.names.len),
        }
    }
    return bound;
}

fn compare(ck: anytype, img: *const Images, prefix: []const Id) value.Error!std.math.Order {
    assert(prefix.len <= ck.n);
    assert(img.memo == &ck.perm_memo);
    const pool = &ck.env.pool;
    const mark = pool.push_scratch_mark();
    defer {
        img.memo.clear();
        pool.rewind_scratch(mark);
        pool.pop_scratch_mark(mark);
    }
    for (prefix) |id| {
        const a = try unpacked.permute_with(ck, id, 0, img, Images.lookup);
        const b = try unpacked.permute_with(ck, id, 1, img, Images.lookup);
        const cmp = try pool.value_cmp(a, b);
        if (cmp != .eq) return cmp;
    }
    return .eq;
}

pub fn canonical(ck: anytype, base: []const Id) value.Error![]const Id {
    const group = if (@TypeOf(ck) == *bfs.Checker) &ck.bsgs.? else ck.bsgs.?;
    assert(ck.n == base.len);
    assert(group.base.len != 0);
    const n = group.names.len;
    const k = group.base.len;
    const gpa = ck.gpa;
    const words = std.math.mul(usize, k + 1, n) catch return error.OutOfMemory;
    const stack = try gpa.alloc(u32, words);
    defer gpa.free(stack);
    const next = try gpa.alloc(u32, k);
    defer gpa.free(next);
    const bounds = try gpa.alloc(u32, base.len);
    defer gpa.free(bounds);
    for (bounds, base) |*b, id| b.* = try fixed_below(ck, group, id);
    for (stack[0..n], 0..) |*x, i| x.* = @intCast(i);
    const best = try gpa.dupe(u32, stack[0..n]);
    defer gpa.free(best);
    ck.perm_memo.clear();
    defer ck.perm_memo.clear();
    var img: Images = .{ .group = group, .memo = &ck.perm_memo, .lanes = .{ best, best } };
    var depth: usize = 0;
    next[0] = 0;
    while (true) {
        if (next[depth] == group.children(depth)) {
            if (depth == 0) break;
            depth -= 1;
            continue;
        }
        const prefix = stack[depth * n ..][0..n];
        const child = stack[(depth + 1) * n ..][0..n];
        group.descend(depth, next[depth], prefix, child);
        next[depth] += 1;
        const fixed = if (depth + 1 == k) n else group.base[depth + 1];
        var end: usize = 0;
        while (end < bounds.len and bounds[end] <= fixed) end += 1;
        img.lanes[0] = child;
        const cmp = if (end == 0) std.math.Order.eq else try compare(ck, &img, base[0..end]);
        if (cmp == .gt) continue;
        if (end == base.len) {
            if (cmp == .lt) @memcpy(best, child);
            continue;
        }
        depth += 1;
        assert(depth < k);
        next[depth] = 0;
    }
    try ck.perm_best.resize(gpa, base.len);
    for (ck.perm_best.items, base) |*dst, id| {
        dst.* = try unpacked.permute_with(ck, id, 1, &img, Images.lookup);
    }
    return ck.perm_best.items;
}
