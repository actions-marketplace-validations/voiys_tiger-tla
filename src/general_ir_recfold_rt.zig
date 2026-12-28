//! A mapped recursive fold pins a builder suffix while the base executes. Only offsets
//! survive nested producers. Reduction consumes this suffix without a tuple or a cursor.
const std = @import("std");
const assert = std.debug.assert;
const intern = @import("intern.zig");
const eqvar = @import("general_ir_vm_eqvar.zig");
const ir = @import("general_ir.zig");
const rt = @import("jit_rt.zig");
const value = @import("value.zig");
const Vm = ir.VmExec;
const Pool = value.ValuePool;
const Id = value.ValueId;
const StrId = intern.StrId;

pub const Operand = struct {
    id: Id = value.none,
    fields: Vm.FastDyadic = undefined,

    fn read(self: Operand, vm: *Vm, pool: *Pool) ?Vm.FastDyadic {
        assert(pool.empty_set != value.none);
        if (self.id != value.none) return vm.read_dyadic_cached(pool, self.id);
        assert(valid(self.fields));
        return self.fields;
    }

    pub fn materialize(self: Operand, pool: *Pool) value.Error!Id {
        if (self.id != value.none) return self.id;
        const d = self.fields;
        assert(valid(d));
        assert(d.den == 1 or d.num & 1 != 0);
        return Vm.mk_dyadic_fast(pool, d.num, d.den, d.fnames, d.den_first);
    }
};

inline fn valid(d: Vm.FastDyadic) bool {
    const un: u64 = @bitCast(d.num -% value.tlc_int_min);
    return d.den > 0 and d.den <= (@as(i64, 1) << 30) and
        d.den & (d.den - 1) == 0 and un <= 0xffff_ffff;
}

inline fn canonical(d: Vm.FastDyadic) bool {
    return valid(d) and (d.den == 1 or (d.num & 1) != 0);
}

inline fn read_dyadic_hoisted(
    pool: *const Pool,
    id: Id,
    den_str: StrId,
    num_str: StrId,
) ?struct { num: i64, den: i64 } {
    assert(id != value.none);
    const e = pool.get(id);
    if (e.tag != .record or e.n != 2) return null;
    const kids = pool.kids_slice(id)[0..4];
    const v0 = eqvar.try_int_of(pool, kids[2]) orelse return null;
    const v1 = eqvar.try_int_of(pool, kids[3]) orelse return null;
    if (kids[0] == den_str and kids[1] == num_str) return .{ .num = v1, .den = v0 };
    if (kids[0] == num_str and kids[1] == den_str) return .{ .num = v0, .den = v1 };
    return null;
}

/// Null requests the original checked builtin with both operands still available.
pub fn add(vm: *Vm, pool: *Pool, left: Operand, right: Operand) ?Operand {
    const p = left.read(vm, pool) orelse return null;
    if (p.num == 0 and p.den == 1) return right;
    const q = right.read(vm, pool) orelse return null;
    if (!valid(p) or !valid(q)) return null;
    if (q.num == 0 and q.den == 1 and (p.den == 1 or p.num & 1 != 0)) return left;
    const tp: u6 = @intCast(@ctz(@as(u64, @intCast(p.den))));
    const tq: u6 = @intCast(@ctz(@as(u64, @intCast(q.den))));
    const scale: u6 = @max(tp, tq);
    // Products fit i64 by construction. Check each TLC operation before cancellation.
    const qn = q.num << (scale - tq);
    const pn = p.num << (scale - tp);
    const sum = qn + pn;
    const uq: u64 = @bitCast(qn -% value.tlc_int_min);
    const up: u64 = @bitCast(pn -% value.tlc_int_min);
    const us: u64 = @bitCast(sum -% value.tlc_int_min);
    if ((uq | up | us) > 0xffff_ffff) return null;
    const shift: u6 = @intCast(@min(@ctz(@abs(sum)), @as(u64, scale)));
    return .{ .fields = .{
        .num = sum >> shift,
        .den = @as(i64, 1) << (scale - shift),
        .fnames = p.fnames,
        .den_first = p.den_first,
    } };
}

fn reduce_dyadic_canonical(
    vm: *Vm,
    pool: *Pool,
    base: usize,
    end_ptr: *usize,
    base_id: Id,
) ?Operand {
    assert(base <= end_ptr.*);
    assert(base_id != value.none);
    const init = vm.read_dyadic_cached(pool, base_id) orelse return null;
    if (!canonical(init)) return null;
    const den_str = vm.dyadic_den_str;
    const num_str = vm.dyadic_num_str;
    var acc_num = init.num;
    var acc_tz: u6 = @intCast(@ctz(@as(u64, @intCast(init.den))));
    var touched = false;
    var end = end_ptr.*;
    const items = vm.build_buf.items;
    while (end > base) {
        const item = read_dyadic_hoisted(pool, items[end - 1], den_str, num_str) orelse break;
        const d = item.den;
        const n = item.num;
        const un: u64 = @bitCast(n -% value.tlc_int_min);
        if (d <= 0 or d > (@as(i64, 1) << 30) or (d & (d - 1)) != 0 or
            (d != 1 and (n & 1) == 0) or un > 0xffff_ffff) break;
        const p_tz: u6 = @intCast(@ctz(@as(u64, @intCast(d))));
        const scale: u6 = @max(p_tz, acc_tz);
        const qn = acc_num << (scale - acc_tz);
        const pn = n << (scale - p_tz);
        const sum = qn + pn;
        const uq: u64 = @bitCast(qn -% value.tlc_int_min);
        const up: u64 = @bitCast(pn -% value.tlc_int_min);
        const us: u64 = @bitCast(sum -% value.tlc_int_min);
        if ((uq | up | us) > 0xffff_ffff) break;
        const tz: u6 = @intCast(@min(@ctz(@abs(sum)), @as(u64, scale)));
        acc_num = sum >> tz;
        acc_tz = scale - tz;
        touched = true;
        end -= 1;
    }
    end_ptr.* = end;
    if (!touched or (acc_num == init.num and acc_tz == @ctz(@as(u64, @intCast(init.den)))))
        return .{ .id = base_id };
    return .{ .fields = .{
        .num = acc_num,
        .den = @as(i64, 1) << acc_tz,
        .fnames = init.fnames,
        .den_first = init.den_first,
    } };
}

pub noinline fn finish(
    vm: *Vm,
    rc: *const Vm.RunCtx,
    inst: ir.Inst,
    sp: usize,
    bp: anytype,
) error{OutOfMemory}!Vm.StepStatus {
    assert(inst.op == .rec_fold_rev_reduce);
    assert(bp.* > 0);
    assert(sp > 0);
    bp.* -= 1;
    const frame = vm.builds[bp.*];
    assert(frame.kind == 4);
    const base = frame.buf_base;
    defer value.truncate_list(&vm.build_buf, base);
    const base_id = vm.stack[sp - 1];
    var end = vm.build_buf.items.len;
    var acc: Operand = .{ .id = base_id };
    const is_dyadic = inst.a == @backingInt(@import("stdlib.zig").Fn.dyadic_add);
    if (is_dyadic and end > base) {
        if (reduce_dyadic_canonical(vm, rc.pool, base, &end, base_id)) |fast| {
            acc = fast;
            if (end == base) {
                vm.stack[sp - 1] = acc.materialize(rc.pool) catch |err| return Vm.map_err(err);
                return .ok;
            }
        }
    }
    const call: ir.Inst = .{ .op = .call_builtin, .a = inst.a, .b = 2 };
    while (end > base) {
        end -= 1;
        const item: Operand = .{ .id = vm.build_buf.items[end] };
        const left = if (inst.flags == 0) item else acc;
        const right = if (inst.flags == 0) acc else item;
        if (is_dyadic) {
            if (add(vm, rc.pool, left, right)) |result| {
                acc = result;
                continue;
            }
        }
        if (sp >= ir.max_vm_stack) return .fallback;
        vm.stack[sp - 1] = left.materialize(rc.pool) catch |err| return Vm.map_err(err);
        vm.stack[sp] = right.materialize(rc.pool) catch |err| return Vm.map_err(err);
        var top = sp + 1;
        const status = try vm.exec_builtin_slow(rc, call, &top);
        if (status != .ok) return status;
        assert(top == sp);
        acc = .{ .id = vm.stack[sp - 1] };
    }
    vm.stack[sp - 1] = acc.materialize(rc.pool) catch |err| return Vm.map_err(err);
    return .ok;
}

pub fn jit_reduce(ctx: *rt.JitCtx, bits: u64) callconv(.c) u32 {
    const vm: *Vm = @ptrFromInt(ctx.vm_ptr);
    const rc: *const Vm.RunCtx = @ptrFromInt(ctx.rc_ptr);
    assert(ctx.tier_b_used != 0);
    assert(ctx.bp > 0);
    const base = vm.builds[ctx.bp - 1].buf_base;
    const count = vm.build_buf.items.len - base;
    ctx.steps_rem -= @intCast(count + 1);
    if (ctx.steps_rem <= 0) {
        ctx.bp -= 1;
        value.truncate_list(&vm.build_buf, base);
        return rt.status_to_u32(ctx, .fallback);
    }
    const sp = (ctx.sp_ptr - ctx.stack_base) >> 2;
    defer rt.refresh_perm(ctx, rc.pool);
    const status = finish(vm, rc, @bitCast(bits), sp, &ctx.bp) catch {
        ctx.outcome_tag = rt.out_oom;
        return 1;
    };
    return rt.status_to_u32(ctx, status);
}
