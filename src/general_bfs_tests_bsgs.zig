//! Independent small closures and the explicit-list overflow boundary.
const std = @import("std");
const testing = std.testing;
const gpa = testing.allocator;
const chain = @import("general_bfs_sym_bsgs.zig");
const Map = @import("general_bfs_sym_util.zig").PermMap;
const th = @import("general_bfs_test_helpers.zig");
const disk = @import("disk_store.zig");
const types = @import("types.zig");

fn sparse(images: []const u32) !Map {
    var map: Map = .empty;
    errdefer map.deinit(gpa);
    for (images, 0..) |y, i| {
        if (i != y) try map.put(gpa, @intCast(i), y);
    }
    return map;
}

fn small_group(a: []const u32, b: []const u32, order: usize, full: bool) !void {
    var gens = [_]Map{ try sparse(a), try sparse(b), .empty };
    defer for (&gens) |*gen| gen.deinit(gpa);
    // Enumerate the monoid by direct action on the last row, independently
    // of the triangular sifter, its chosen base and its composition helper.
    var expected: [36][6]u32 = undefined;
    for (0..a.len) |i| expected[0][i] = @intCast(i);
    var n: usize = 1;
    var cur: usize = 0;
    while (cur < n) : (cur += 1) {
        outer: for ([_][]const u32{ a, b }) |gen| {
            var next: [6]u32 = undefined;
            for (0..a.len) |i| next[i] = gen[expected[cur][i]];
            for (expected[0..n]) |v| {
                if (std.mem.eql(u32, v[0..a.len], next[0..a.len])) continue :outer;
            }
            expected[n] = next;
            n += 1;
        }
    }
    try testing.expectEqual(order, n);
    for ([_]bool{ false, true }) |reverse| {
        if (reverse) std.mem.swap(Map, &gens[0], &gens[1]);
        var group = try chain.BsgsGroup.build(gpa, &.{ gens[0], gens[1], gens[0], gens[2] });
        defer group.deinit();
        try testing.expectEqual(order, group.order_at_most(order).?);
        try testing.expect(group.order_at_most(order - 1) == null);
        try testing.expectEqual(full, group.full_product());
        var seen: [36]bool = @splat(false);
        for (0..n) |word| {
            var idx = word;
            var image = expected[0];
            for (0..group.base.len) |i| {
                const count = group.children(i);
                var out: [6]u32 = undefined;
                group.descend(i, idx % count, image[0..a.len], out[0..a.len]);
                image = out;
                idx /= count;
            }
            for (expected[0..n], 0..) |e, i| {
                if (!std.mem.eql(u32, image[0..a.len], e[0..a.len])) continue;
                try testing.expect(!seen[i]);
                seen[i] = true;
                break;
            } else return error.TestUnexpectedResult;
        }
    }
}

test "BSGS exhaustive C3, C4, D4, A4, independent and diagonal S3" {
    try small_group(&.{ 1, 2, 0 }, &.{ 0, 1, 2 }, 3, false);
    try small_group(&.{ 1, 2, 3, 0 }, &.{ 1, 2, 3, 0 }, 4, false);
    try small_group(&.{ 1, 2, 3, 0 }, &.{ 0, 3, 2, 1 }, 8, false);
    try small_group(&.{ 1, 2, 0, 3 }, &.{ 0, 2, 3, 1 }, 12, false);
    try small_group(&.{ 1, 2, 0, 4, 3, 5 }, &.{ 1, 0, 2, 4, 5, 3 }, 36, true);
    try small_group(&.{ 1, 2, 0, 4, 5, 3 }, &.{ 1, 0, 2, 4, 3, 5 }, 6, false);
    var out: [3]u32 = undefined;
    chain.compose(&.{ 1, 2, 0 }, &.{ 1, 0, 2 }, &out);
    try testing.expectEqualSlices(u32, &.{ 0, 2, 1 }, &out);
}

test "BSGS certifies Sym(9), rejects a non-bijection and permits 73 moved atoms" {
    var cycle = try sparse(&.{ 1, 2, 3, 4, 5, 6, 7, 8, 0 });
    defer cycle.deinit(gpa);
    var swap = try sparse(&.{ 1, 0 });
    defer swap.deinit(gpa);
    var s9 = try chain.BsgsGroup.build(gpa, &.{ cycle, swap });
    defer s9.deinit();
    try testing.expect(s9.full_product());
    try testing.expectEqual(362880, s9.order_at_most(362880).?);
    try cycle.put(gpa, 8, 1);
    try testing.expectError(error.EvalFailed, chain.BsgsGroup.build(gpa, &.{cycle}));
    for (0..73) |i| try cycle.put(gpa, @intCast(i), @intCast((i + 1) % 73));
    var large = try chain.BsgsGroup.build(gpa, &.{cycle});
    defer large.deinit();
    try testing.expectEqual(73, large.names.len);
    try testing.expectEqual(73, large.order_at_most(73).?);
    try testing.expect(!large.full_product());
}

test "BSGS 47 atoms need the inverse at power 120119, also through VIEW" {
    var source: std.ArrayList(u8) = .empty;
    defer source.deinit(gpa);
    var cfg: std.ArrayList(u8) = .empty;
    defer cfg.deinit(gpa);
    try source.appendSlice(gpa, "---- MODULE Cycles ----\nEXTENDS TLC\nCONSTANTS ");
    try cfg.appendSlice(gpa, "INIT Init\nNEXT Next\nSYMMETRY Sym\nVIEW V\nCONSTANTS ");
    for (0..47) |i| {
        if (i > 0) try source.appendSlice(gpa, ",");
        try source.print(gpa, "q{d}", .{i});
        try cfg.print(gpa, "q{d}=q{d} ", .{ i, i });
    }
    try source.appendSlice(gpa, "\nVARIABLE x\ng == ");
    var start: usize = 0;
    for ([_]usize{ 3, 5, 7, 8, 11, 13 }) |length| {
        for (0..length) |i| {
            if (start + i > 0) try source.appendSlice(gpa, " @@ ");
            try source.print(gpa, "(q{d} :> q{d})", .{ start + i, start + (i + 1) % length });
        }
        start += length;
    }
    try source.appendSlice(gpa, "\nSym == {g}\nV == x\nInit == x = <<");
    for (0..47) |i| try source.print(gpa, "{s}q{d}", .{ if (i > 0) "," else "", i });
    try source.appendSlice(gpa, ">>\nNext == x' = [i \\in DOMAIN x |-> g[x[i]]]\n====\n");
    var model: th.Model = undefined;
    try th.open_model(&model, source.items, cfg.items);
    defer model.deinit();
    for ([_]u32{ 1, 4 }) |workers| {
        var ck = try th.init_checker(&model, .{ .workers = workers, .exact_keys = true });
        defer ck.deinit();
        ck.parallel_min_frontier = 1;
        var r = try ck.result(try ck.run());
        defer r.deinit(gpa);
        try testing.expectEqual(types.CheckStatus.ok, r.status);
        try testing.expect(!ck.packed_active and ck.has_symmetry());
        try testing.expectEqual(120120, ck.bsgs.?.order_at_most(120120).?);
        try testing.expectEqual(2, r.generated);
        try testing.expectEqual(1, r.distinct);
    }
}

test "BSGS never promotes the non-bijective transformation accepted by TLC" {
    const src =
        \\---- MODULE Bad ----
        \\EXTENDS TLC
        \\CONSTANTS a,b
        \\VARIABLE x
        \\Sym == {(a :> b) @@ (b :> b)}
        \\Init == x \in {a,b}
        \\Next == UNCHANGED x
        \\====
    ;
    var model: th.Model = undefined;
    try th.open_model(&model, src, "CONSTANTS a=a b=b\nINIT Init\nNEXT Next\nSYMMETRY Sym\n");
    defer model.deinit();
    var ck = try th.init_checker(&model, .{});
    defer ck.deinit();
    var r = try ck.result(try ck.run());
    defer r.deinit(gpa);
    try testing.expectEqual(types.CheckStatus.ok, r.status);
    try testing.expectEqual(4, r.generated);
    try testing.expectEqual(2, r.distinct);
    try testing.expect(!ck.direct_sym.active() and ck.bsgs == null);
}

test "BSGS checkpoint C3 last winner resumes and one past the list is corrupt" {
    if (comptime disk.is_wasm) return;
    const src =
        \\---- MODULE Rotate ----
        \\EXTENDS Naturals, TLC
        \\CONSTANTS a,b,c
        \\VARIABLES x,y
        \\Sym == {(a :> b) @@ (b :> c) @@ (c :> a)}
        \\Init == x = b /\ y = 0
        \\Next == y < 3 /\ y' = y + 1 /\ UNCHANGED x
        \\====
    ;
    const cfg = "INIT Init\nNEXT Next\nSYMMETRY Sym\nCONSTANTS a=a b=b c=c\n";
    var tio = @import("test_support.zig").TmpIo.init(gpa);
    defer tio.deinit();
    const dir = try tio.dir_path(gpa);
    defer gpa.free(dir);
    var m: th.Model = undefined;
    try th.open_model(&m, src, cfg);
    defer m.deinit();
    m.env.ctx.io = tio.io();
    var ref = try m.check(.{});
    defer ref.deinit(gpa);
    {
        var ck = try th.init_checker(&m, .{
            .checkpoint_dir = dir,
            .checkpoint_levels = 1,
            .dfid_depth = 2,
        });
        defer ck.deinit();
        var part = try ck.result(try ck.run());
        defer part.deinit(gpa);
        try testing.expectEqual(2, ck.perms.items.len);
        try testing.expectEqual(2, ck.state_perm.items[0]);
        try testing.expectEqual(2, part.distinct);
    }
    var resumed = try m.check(.{ .recover_dir = dir });
    defer resumed.deinit(gpa);
    try th.expect_results_exact(&ref, &resumed);
    const bytes = try disk.read_verified_file(gpa, tio.io(), dir, "checkpoint.tgrd", .checkpoint);
    defer gpa.free(bytes);
    var cursor: disk.Cursor = .{ .data = bytes };
    var ck = try th.init_checker(&m, .{});
    defer ck.deinit();
    try ck.load_symmetry();
    const hdr = try @import("general_bfs.zig").Checker.read_ckpt_header(&cursor);
    var bad: disk.Cursor = .{ .data = &.{ 2, 0, 0, 0, 3, 0, 0, 0, 2, 0, 0, 0 } };
    try testing.expectError(error.CorruptData, ck.decode_ckpt_perm_outdeg(&bad, hdr));
}

test "BSGS explicit S9 from a cycle and transposition promotes after certification" {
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
    var ck = try th.init_checker(&model, .{});
    defer ck.deinit();
    var r = try ck.result(try ck.run());
    defer r.deinit(testing.allocator);
    try testing.expectEqual(types.CheckStatus.ok, r.status);
    try testing.expectEqual(9, ck.direct_sym.elem_count);
    try testing.expectEqual(1, ck.direct_sym.block_count);
    try testing.expectEqual(0, ck.perms.items.len);
    try testing.expect(ck.bsgs == null);
}

test "BSGS order certificate separates diagonal S21 even beyond u64" {
    var cycle: Map = .empty;
    defer cycle.deinit(gpa);
    var swap: Map = .empty;
    defer swap.deinit(gpa);
    for ([_]u32{ 0, 21 }) |off| {
        for (0..21) |i| try cycle.put(gpa, off + @as(u32, @intCast(i)), off +
            @as(u32, @intCast((i + 1) % 21)));
        try swap.put(gpa, off, off + 1);
        try swap.put(gpa, off + 1, off);
        var group = try chain.BsgsGroup.build(gpa, &.{ cycle, swap });
        defer group.deinit();
        try testing.expect(group.order_at_most(std.math.maxInt(u64)) == null);
        try testing.expectEqual(off == 0, group.full_product());
    }
}

test "BSGS malformed evaluated generator has Java's diagnostic and exit code" {
    const src =
        \\---- MODULE Range ----
        \\EXTENDS TLC
        \\CONSTANTS a,b
        \\VARIABLE x
        \\All == {(a :> 1), (a :> a) @@ (b :> b), (a :> b) @@ (b :> a)}
        \\Sym == All
        \\Init == x \in {a,b}
        \\Next == UNCHANGED x
        \\====
    ;
    var model: th.Model = undefined;
    try th.open_model(&model, src, "CONSTANTS a=a b=b\nINIT Init\nNEXT Next\nSYMMETRY Sym\n");
    defer model.deinit();
    var r = try model.check(.{});
    defer r.deinit(gpa);
    try testing.expectEqual(255, r.exit_code());
    try testing.expectEqualStrings(
        "Symmetry function must have model values as domain and range.",
        r.message.?,
    );
}
