//! Sequence, function, and runtime-helper lowering shared by `gpu_jit_a64` and `gpu_jit_x64`.
//! Everything is comptime-dispatched through `C.mac` and `C.mac.R`; zero runtime overhead.

const std = @import("std");
const assert = std.debug.assert;
const arch = @import("gpu_jit_arch.zig");
const common = @import("gpu_jit_common.zig");
const gpu_ir = @import("gpu_ir.zig");
const ir = @import("bitpack_ir.zig");
const jrt = @import("gpu_jit_rt.zig");

const Error = common.Error;
const GpuOp = gpu_ir.GpuOp;
const max_stack = common.max_stack;

/// Constant 1-based `seq[idx_v]`: bounds-checks the length field, then reads element `idx_v`
/// directly. False (nothing emitted) when the index or element offset is out of range.
pub fn try_emit_const_seq_index(
    C: type,
    self: *C,
    t: anytype,
    r: ir.SequenceRead,
    idx_v: u64,
    h: u32,
) Error!bool {
    assert(h < max_stack);
    if (r.layout >= self.prog.sequences.len) return false;
    const seq = self.prog.sequences[r.layout];
    const sv: i64 = @bitCast(idx_v);
    const iv = std.math.cast(i32, sv) orelse return false;
    if (iv < 1 or @as(u64, @intCast(iv)) > seq.capacity) return false;
    const idx0: u32 = @intCast(iv - 1);
    const stride: u32 = if (seq.stride == 0) seq.first.width else seq.stride;
    const off: u32 = @as(u32, seq.first.offset) + idx0 * stride;
    if (off > std.math.maxInt(u16)) return false;
    var ef = seq.first;
    ef.offset = @intCast(off);
    try self.emit_read_field(t, .{ .field = seq.len, .source = r.source }, h);
    try self.load_slot(t, C.mac.R.acc, h);
    try C.mac.cmp_u64_imm(&self.a, C.mac.R.acc, seq.capacity);
    try self.emit_bail_cond(t, .hi);
    try C.mac.cmp_u64_imm(&self.a, C.mac.R.acc, @intCast(iv));
    try self.emit_bail_cond(t, .lo);
    try self.emit_read_field(t, .{ .field = ef, .source = r.source }, h);
    assert(self.a.pos() > 0);
    return true;
}

pub fn emit_src_ptr(
    C: type,
    self: *C,
    t: anytype,
    src: ir.StateSource,
    dst: C.mac.Reg,
) Error!u32 {
    const M = C.mac;
    assert(t.ops.len > 0);
    if (src == .current) {
        try M.mov64(&self.a, dst, M.R.cur);
        return 0;
    }
    if (t.is_action) {
        try M.lea64(&self.a, dst, M.R.ctx, arch.off_os);
        return 1;
    }
    try self.emit_bail_zero(t, true, M.R.nx);
    try M.mov64(&self.a, dst, M.R.nx);
    assert(self.a.pos() > 0);
    return 0;
}

pub fn emit_helper_op(C: type, self: *C, t: anytype, op: GpuOp, h: u32) Error!void {
    const M = C.mac;
    assert(t.ops.len > 0);
    switch (op) {
        .seq_len, .seq_head, .seq_index, .fcn_index, .seq_tail, .seq_copy, .seq_append => {
            if (try try_dense_index(C, self, t, op, h)) return;
            try emit_seq_fcn_helper(C, self, t, op, h);
        },
        .except_update => |lay| {
            try self.load_slot(t, M.R.arg[2], h - 2);
            try self.load_slot(t, M.R.arg[3], h - 1);
            try self.flush_cache(t, h - 2);
            try M.mov64(&self.a, M.R.arg[0], M.R.ctx);
            try M.movi32(&self.a, M.R.arg[1], lay);
            try M.call_abs(&self.a, @intFromPtr(&jrt.jit_except_update));
        },
        .lut_lookup => |r| {
            const values = self.prog.values;
            if (r.len == 0 or r.start > values.len or r.len > values.len - r.start) {
                t.cache_slot = .{ -1, -1 };
                return self.emit_bail_jmp(t);
            }
            // JitProg borrows the immutable program (including its values) for its lifetime.
            try self.load_slot(t, M.R.acc, h - 1);
            try M.cmp_u64_imm(&self.a, M.R.acc, r.len);
            try self.emit_bail_cond(t, .hs);
            try M.movi64(&self.a, M.R.t1, @intFromPtr(&values[r.start]));
            try M.ld64_idx_lsl3(&self.a, M.R.acc, M.R.t1, M.R.acc);
            return self.store_slot(t, h - 1, M.R.acc);
        },
        .patch_bit_set_dyn => {
            try self.load_slot(t, M.R.arg[1], h - 1);
            try self.flush_cache(t, h - 1);
            try M.mov64(&self.a, M.R.arg[0], M.R.ctx);
            try M.call_abs(&self.a, @intFromPtr(&jrt.jit_patch_bit_set_dyn));
        },
        else => unreachable,
    }
    try self.emit_bail_nonzero(t, false, M.R.acc);
    assert(self.a.pos() > 0);
}

fn emit_seq_len_head(
    C: type,
    self: *C,
    t: anytype,
    r: ir.SequenceRead,
    h: u32,
    is_head: bool,
) Error!void {
    const M = C.mac;
    assert(t.ops.len > 0);
    assert(h < max_stack);
    const at = self.a.pos();
    if (r.layout >= self.prog.sequences.len) {
        t.cache_slot = .{ -1, -1 };
        return self.emit_bail_jmp(t);
    }
    const seq = self.prog.sequences[r.layout];
    try self.emit_read_field(t, .{ .field = seq.len, .source = r.source }, h);
    try self.load_slot(t, M.R.acc, h);
    if (is_head) try self.emit_bail_zero(t, true, M.R.acc);
    try M.cmp_u64_imm(&self.a, M.R.acc, seq.capacity);
    try self.emit_bail_cond(t, .hi);
    if (is_head) try self.emit_read_field(t, .{ .field = seq.first, .source = r.source }, h);
    try M.set_bool(&self.a, M.R.acc, false);
    assert(self.a.pos() > at);
}

fn emit_seq_fcn_helper(C: type, self: *C, t: anytype, op: GpuOp, h: u32) Error!void {
    const M = C.mac;
    assert(t.ops.len > 0);
    switch (op) {
        .seq_len => |r| try emit_seq_len_head(C, self, t, r, h, false),
        .seq_head => |r| try emit_seq_len_head(C, self, t, r, h, true),
        .seq_index, .fcn_index => {
            const src = if (op == .seq_index) op.seq_index.source else op.fcn_index.source;
            const lay = if (op == .seq_index) op.seq_index.layout else op.fcn_index.layout;
            try self.load_slot(t, M.R.arg[4], h - 1);
            try self.flush_cache(t, h - 1);
            const check_oa = try emit_src_ptr(C, self, t, src, M.R.arg[1]);
            try M.mov64(&self.a, M.R.arg[0], M.R.ctx);
            try M.movi32(&self.a, M.R.arg[2], lay);
            try M.movi32(&self.a, M.R.arg[3], check_oa);
            try M.lea64(&self.a, M.R.arg[5], M.R.sp, C.slot_disp(h - 1));
            const fp = if (op == .seq_index)
                @intFromPtr(&jrt.jit_seq_index)
            else
                @intFromPtr(&jrt.jit_fcn_index);
            try M.call_abs(&self.a, fp);
        },
        .seq_tail, .seq_copy => |sw| {
            try self.flush_cache(t, h);
            const check_oa = try emit_src_ptr(C, self, t, sw.from.source, M.R.arg[1]);
            try M.mov64(&self.a, M.R.arg[0], M.R.ctx);
            try M.movi32(&self.a, M.R.arg[2], sw.from.layout);
            try M.movi32(&self.a, M.R.arg[3], sw.to);
            try M.movi32(&self.a, M.R.arg[4], check_oa);
            try M.movi32(&self.a, M.R.arg[5], @intFromBool(sw.patch));
            const fp = if (op == .seq_tail)
                @intFromPtr(&jrt.jit_seq_tail)
            else
                @intFromPtr(&jrt.jit_seq_copy);
            try M.call_abs(&self.a, fp);
        },
        .seq_append => |sw| {
            try self.load_slot(t, M.R.arg[4], h - 1);
            try self.flush_cache(t, h - 1);
            const check_oa = try emit_src_ptr(C, self, t, sw.from.source, M.R.arg[1]);
            try M.mov64(&self.a, M.R.arg[0], M.R.ctx);
            try M.movi32(&self.a, M.R.arg[2], sw.from.layout);
            try M.movi32(&self.a, M.R.arg[3], sw.to);
            const flags: u32 = check_oa | (@as(u32, @intFromBool(sw.patch)) << 1);
            try M.movi32(&self.a, M.R.arg[5], flags);
            try M.call_abs(&self.a, @intFromPtr(&jrt.jit_seq_append));
        },
        else => unreachable,
    }
    assert(self.a.pos() > 0);
}

fn fits_lane(f: ir.Field, count: u32, stride: u16, bits: u32) bool {
    if (count == 0 or f.width == 0 or f.width >= 64) return false;
    const end = f.offset + @as(u64, count - 1) * stride + f.width;
    assert(end > f.offset);
    if (end > bits) return false;
    assert(end != 0);
    return (end - 1) >> 6 == f.offset >> 6;
}

fn try_dense_index(C: type, self: *C, t: anytype, op: GpuOp, h: u32) Error!bool {
    const M = C.mac;
    const prog = self.prog;
    var layout: ir.Function = undefined;
    var length: ?ir.Field = null;
    switch (op) {
        .fcn_index => |r| {
            if (r.source != .current or r.layout >= prog.functions.len) return false;
            layout = prog.functions[r.layout];
            if (layout.keys != null) return false;
        },
        .seq_index => |r| {
            if (r.source != .current or r.layout >= prog.sequences.len) return false;
            const seq = prog.sequences[r.layout];
            if (!fits_lane(seq.len, 1, 0, prog.total_bits)) return false;
            length = seq.len;
            layout = .{
                .first = seq.first,
                .count = seq.capacity,
                .key_base = 1,
                .stride = seq.stride,
            };
        },
        else => return false,
    }
    const f = layout.first;
    const stride = if (layout.stride == 0) f.width else layout.stride;
    if (!fits_lane(f, layout.count, stride, prog.total_bits)) return false;
    assert(h > 0);
    assert(stride > 0);
    try self.load_slot(t, M.R.acc, h - 1);
    try M.as_int_jcc(&self.a, M.R.acc, M.R.t2);
    try self.emit_bail_cond(t, .ne);
    try M.add_i64_imm(&self.a, M.R.acc, M.R.acc, -@as(i64, layout.key_base));
    if (length) |len| {
        // Preserve the full delta while reading and decoding the length into acc.
        try M.mov64(&self.a, M.R.t4, M.R.acc);
        try self.emit_read_field(t, .{ .field = len }, h - 1);
        try M.cmp_u64_imm(&self.a, M.R.acc, layout.count);
        try self.emit_bail_cond(t, .hi);
        try M.cmp64(&self.a, M.R.t4, M.R.acc);
        try self.emit_bail_cond(t, .hs);
        try M.mov64(&self.a, M.R.acc, M.R.t4);
    } else {
        try M.cmp_u64_imm(&self.a, M.R.acc, layout.count);
        try self.emit_bail_cond(t, .hs);
    }
    if (stride != 1) try M.mul_idx64(&self.a, M.R.acc, M.R.acc, stride);
    try M.add_i64_imm(&self.a, M.R.acc, M.R.acc, f.offset & 63);
    try M.ld64(&self.a, M.R.t2, M.R.cur, (f.offset >> 6) * 8);
    try M.shr_r64(&self.a, M.R.t2, M.R.t2, M.R.acc);
    try M.mov64(&self.a, M.R.acc, M.R.t2);
    try M.and_imm64(&self.a, M.R.acc, M.R.acc, ir.mask64(f.width));
    try @import("gpu_jit_lower_read.zig").finish_read(self, t, f, h - 1);
    return true;
}
