//! Statistics shared by static and promoted bit-packed searches.
const std = @import("std");
const assert = std.debug.assert;
const types = @import("types.zig");
const aot = @import("aot.zig");
const max_fresh = aot.max_fresh;
const deg_cap = aot.deg_cap;

pub const Stats = struct {
    generated: u64 = 0,
    distinct: u64 = 0,
    init_generated: u64 = 0,
    init_distinct: u64 = 0,
    depth: u32 = 0,
    outdegree: types.OutdegreeStats = .{},
};

/// `general_bfs.Checker.outdegree`: histogram over the fresh-successor count of every
/// expanded state.
pub fn outdegree_stats(
    hist: *const [deg_cap]u64,
    expanded: u64,
    deg_sum: u64,
) types.OutdegreeStats {
    assert(deg_sum <= expanded * max_fresh);
    if (expanded == 0) return .{};
    const rank = (expanded * 95 + 99) / 100;
    var min: ?u32 = null;
    var max: u32 = 0;
    var p95: ?u32 = null;
    var scanned: u64 = 0;
    for (hist, 0..) |freq, degree| {
        if (freq == 0) continue;
        if (min == null) min = @intCast(degree);
        max = @intCast(degree);
        scanned += freq;
        if (p95 == null and scanned >= rank) p95 = @intCast(degree);
    }
    assert(scanned == expanded);
    const avg: u32 = @intCast((deg_sum * 2 + expanded) / (2 * expanded));
    return .{ .min = min.?, .avg = avg, .p95 = p95.?, .max = max };
}
