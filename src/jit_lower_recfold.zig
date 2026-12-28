//! Inline the private fold watermark and append. Growth and exhausted frame space
//! use the ordinary builder helper with the original stack and frame still intact.
const std = @import("std");
const assert = std.debug.assert;
const ir = @import("general_ir.zig");
const jc = @import("jit_common.zig");
const rt = @import("jit_rt.zig");
const Vm = ir.VmExec;
const Frame = @TypeOf(@as(Vm, undefined).builds[0]);
const Buffer = std.ArrayList(@import("value.zig").ValueId);
const items = @offsetOf(Vm, "build_buf") + @offsetOf(Buffer, "items");
const len = items + @sizeOf(usize);
const capacity = @offsetOf(Vm, "build_buf") + @offsetOf(Buffer, "capacity");

pub fn emit(self: anytype, inst: ir.Inst, pc: u32) error{OutOfMemory}!void {
    const C = @TypeOf(self.*);
    const m = C.mac;
    const w = C.R;
    const a = &self.a;
    assert(inst.flags == 4);
    assert(inst.op == .build_begin or inst.op == .build_push_val);
    try self.flush_tos();
    try m.ld64(a, w.w0, w.ctx, jc.off_vm);
    try m.ld64(a, w.w1, w.w0, len);
    const miss = if (inst.op == .build_begin) blk: {
        try m.ld32(a, w.w2, w.ctx, jc.off_bp);
        try m.cmpi32(a, w.w2, ir.max_vm_loops);
        const full = try m.jcc(a, .hs);
        try m.mul_idx64(a, w.w3, w.w2, @sizeOf(Frame));
        try m.add64(a, w.w3, w.w0);
        try m.lea64(a, w.w3, w.w3, @offsetOf(Vm, "builds"));
        try m.st64(a, w.w1, w.w3, @offsetOf(Frame, "buf_base"));
        const keys_len = @offsetOf(Vm, "build_keys") + @offsetOf(Buffer, "items") + @sizeOf(usize);
        try m.ld64(a, w.w4, w.w0, keys_len);
        try m.st64(a, w.w4, w.w3, @offsetOf(Frame, "keys_base"));
        try m.st8_imm(a, w.w3, @offsetOf(Frame, "kind"), 4, w.w4);
        try m.addi32(a, w.w2, 1);
        try m.st32(a, w.w2, w.ctx, jc.off_bp);
        try m.st32_imm(a, w.ctx, jc.off_tb_used, 1, w.w4);
        break :blk full;
    } else blk: {
        try m.ld64(a, w.w2, w.w0, capacity);
        try m.cmp64(a, w.w1, w.w2);
        const full = try m.jcc(a, .hs);
        try m.ld64(a, w.w2, w.w0, items);
        try m.subi64(a, w.sp, 4);
        try m.ld32(a, w.w3, w.sp, 0);
        try m.st32_idx(a, w.w3, w.w2, w.w1);
        try m.addi64(a, w.w1, 1);
        try m.st64(a, w.w1, w.w0, len);
        break :blk full;
    };
    const done = try m.jmp(a);
    m.bind(a, miss);
    try self.emit_tier_a_inst_stack(@intFromPtr(&rt.jit_op_build), inst, pc);
    m.bind(a, done);
}
