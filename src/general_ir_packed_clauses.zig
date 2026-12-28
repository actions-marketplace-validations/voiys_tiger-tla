//! Transpose read sets once per packed schema. Bits are local clause ordinals.
const std = @import("std");
const assert = std.debug.assert;
const ir = @import("general_ir.zig");
const packed_row = @import("packed_row.zig");
const SlotMask = packed_row.SlotMask;

/// Small clause groups scan faster linearly than through transposed var/slot bitmasks.
pub const min_indexed_clauses: u16 = 8;

pub const Index = struct {
    var_clause_mask: []u32 = &.{},
    slot_clause_mask: []u32 = &.{},
    broad_slot_mask: u32 = 0,
    var_union: u32 = 0,
    slot_union: u32 = 0,
    len: u16 = 0,

    fn add(self: *Index, ordinal: usize, reads: u64, slots: SlotMask) void {
        assert(ordinal < self.len);
        assert(self.len <= 32);
        const bit = @as(u32, 1) << @intCast(ordinal);
        var vars = reads;
        while (vars != 0) : (vars &= vars - 1) {
            self.var_clause_mask[@ctz(vars)] |= bit;
            self.var_union |= bit;
        }
        if (packed_row.slot_mask_is_all(slots)) {
            self.broad_slot_mask |= bit;
            return;
        }
        for (slots, 0..) |word, wi| {
            var rem = word;
            while (rem != 0) : (rem &= rem - 1) {
                const si = wi * 64 + @ctz(rem);
                if (si >= self.slot_clause_mask.len) {
                    // Unexpected padding cannot be indexed. Keep the exact scan for this group.
                    self.len = 0;
                    return;
                }
                self.slot_clause_mask[si] |= bit;
                self.slot_union |= bit;
            }
        }
    }

    fn active(self: *const Index, changed: u64, dirty: SlotMask) u32 {
        assert(self.len > 0);
        assert(self.var_clause_mask.len == 64);
        // Unions exclude clauses with empty read sets, just like the linear intersections.
        var vc: u32 = 0;
        if (changed == std.math.maxInt(u64)) {
            vc = self.var_union;
        } else {
            var vars = changed;
            while (vars != 0) : (vars &= vars - 1) vc |= self.var_clause_mask[@ctz(vars)];
        }
        if (vc == 0) return 0;
        if (packed_row.slot_mask_is_all(dirty)) {
            return vc & (self.slot_union | self.broad_slot_mask);
        }
        if (self.slot_union == 0) {
            const any_dirty = (dirty[0] | dirty[1] | dirty[2] | dirty[3]) != 0;
            return if (any_dirty) vc & self.broad_slot_mask else 0;
        }
        var sc: u32 = 0;
        for (dirty, 0..) |word, wi| {
            if (word == 0) continue;
            sc |= self.broad_slot_mask;
            var rem = word;
            while (rem != 0) : (rem &= rem - 1) {
                const si = wi * 64 + @ctz(rem);
                if (si < self.slot_clause_mask.len) sc |= self.slot_clause_mask[si];
            }
        }
        return vc & sc;
    }
};

pub fn build(
    gpa: std.mem.Allocator,
    model: *const ir.CompiledModel,
    slots: usize,
    pc: *ir.PackedCode,
) error{OutOfMemory}!void {
    assert(slots <= packed_row.max_flat_slots);
    assert(pc.clause_index.len == 0);
    const groups = [_][]const ir.CompiledPred{ model.invariants, model.constraints };
    var count: usize = 0;
    for (groups) |preds| {
        for (preds) |ci| {
            if (ci.clause_len >= min_indexed_clauses and ci.clause_len <= 32) count += 1;
        }
    }
    if (count == 0) return;
    pc.clause_index = try gpa.alloc(Index, model.inv_clauses.len);
    @memset(pc.clause_index, .{});
    pc.clause_columns = try gpa.alloc(u32, count * (64 + slots));
    @memset(pc.clause_columns, 0);
    var columns = pc.clause_columns;
    for (groups) |preds| {
        for (preds) |ci| {
            if (ci.clause_len < min_indexed_clauses or ci.clause_len > 32) continue;
            const start = ci.clause_start;
            const idx = &pc.clause_index[start];
            idx.* = .{
                .len = ci.clause_len,
                .var_clause_mask = columns[0..64],
                .slot_clause_mask = columns[64..][0..slots],
            };
            columns = columns[64 + slots ..];
            for (model.inv_clauses[start..][0..ci.clause_len], 0..) |cl, off| {
                const cid = start + off;
                const masks = pc.clause_slot_masks;
                const mask = if (cid < masks.len) masks[cid] else packed_row.slot_mask_all;
                idx.add(off, cl.read_cur_mask, mask);
                if (idx.len == 0) break;
            }
        }
    }
    assert(columns.len == 0);
}

pub fn active_mask(
    pc: ?*const ir.PackedCode,
    ci: ir.CompiledPred,
    changed: u64,
    dirty: SlotMask,
) ?u32 {
    assert(ci.clause_len > 0);
    const code = pc orelse return null;
    if (ci.clause_len < min_indexed_clauses or ci.clause_len > 32 or
        ci.clause_start >= code.clause_index.len) return null;
    const idx = &code.clause_index[ci.clause_start];
    if (idx.len != ci.clause_len) return null;
    assert(idx.len <= 32);
    return idx.active(changed, dirty);
}

pub const Selection = struct {
    indexed: bool = false,
    remaining: u32 = 0,
    cursor: usize = 0,

    pub fn init(
        pc: ?*const ir.PackedCode,
        ci: ir.CompiledPred,
        changed: u64,
        dirty: SlotMask,
    ) Selection {
        assert(ci.clause_len > 0);
        const mask = active_mask(pc, ci, changed, dirty) orelse return .{};
        return .{ .indexed = true, .remaining = mask };
    }

    pub inline fn next(self: *Selection, len: usize) ?usize {
        assert(self.cursor <= len);
        if (self.indexed) {
            if (self.remaining == 0) return null;
            // Taking the lowest bit preserves the first failure or evaluation error.
            const off = @ctz(self.remaining);
            assert(off < len);
            self.remaining &= self.remaining - 1;
            return off;
        }
        if (self.cursor == len) return null;
        self.cursor += 1;
        return self.cursor - 1;
    }
};
