//! Virtual memory for visited tables, including chunk release during parallel rehash.
const builtin = @import("builtin");
const std = @import("std");
const assert = std.debug.assert;
const Allocator = std.mem.Allocator;
const plan = @import("plan.zig");
const wasm_pool = @import("aot_wasm_pool.zig");
const is_wasm_or_freestanding = builtin.target.cpu.arch == .wasm32 or
    builtin.target.os.tag == .freestanding;
const hugepage_min_bytes = plan.AotThresholds.hugepage_min_bytes;
const rehash_pol = plan.RehashPolicy.for_preset(.aot);
const rehash_chunk_bytes = rehash_pol.chunk_bytes;
const rehash_dontneed_min_bytes = rehash_pol.dontneed_min_bytes;

/// Zero-filled table mapping (all-zero = empty slot, no init pass needed on mmap).
pub fn alloc(gpa: Allocator, len: u64) error{OutOfMemory}![]u64 {
    assert(len > 0);
    if (comptime is_wasm_or_freestanding) return wasm_pool.alloc(gpa, len);
    assert(len <= std.math.maxInt(usize) / 8);
    const mem = std.posix.mmap(null, len * 8, .{ .READ = true, .WRITE = true }, .{
        .TYPE = .PRIVATE,
        .ANONYMOUS = true,
    }, -1, 0) catch return error.OutOfMemory;
    if (comptime builtin.os.tag == .linux) {
        if (len * 8 >= hugepage_min_bytes) {
            _ = std.os.linux.madvise(mem.ptr, len * 8, std.os.linux.MADV.HUGEPAGE);
        }
    }
    const words: [*]u64 = @ptrCast(@alignCast(mem.ptr));
    return words[0..len];
}

pub fn free(gpa: Allocator, tab: []u64) void {
    assert(tab.len > 0);
    if (comptime is_wasm_or_freestanding) return wasm_pool.free(gpa, tab);
    const bytes: []align(std.heap.page_size_min) u8 = @alignCast(std.mem.sliceAsBytes(tab));
    assert(bytes.len == tab.len * 8);
    std.posix.munmap(bytes);
}

pub fn release_old_chunk(old_tab: []u64, chunk_idx: u64) void {
    const old_bytes: u64 = @as(u64, old_tab.len) * @sizeOf(u64);
    assert(old_bytes >= rehash_dontneed_min_bytes);
    assert((chunk_idx + 1) * rehash_chunk_bytes <= old_bytes);
    if (comptime builtin.os.tag == .linux) {
        const base: [*]u8 = @ptrCast(old_tab.ptr);
        const ptr: [*]align(std.heap.page_size_min) u8 = @alignCast(
            base + @as(usize, @intCast(chunk_idx * rehash_chunk_bytes)),
        );
        _ = std.os.linux.madvise(ptr, rehash_chunk_bytes, std.os.linux.MADV.DONTNEED);
    }
}
