//! Exact tuple extension proofs shared by packed predicates and orbit evaluation.
const std = @import("std");
const assert = std.debug.assert;
const intern = @import("intern.zig");
const value = @import("value.zig");
const ValuePool = value.ValuePool;
const ValueId = value.ValueId;
const none = value.none;

// Append copies child IDs in the same live pool. Decline any other representation.
pub fn appended_element(pool: *const ValuePool, parent: ValueId, child: ValueId) ?ValueId {
    assert(parent != none);
    assert(child != none);
    const prev = pool.get(parent);
    const next = pool.get(child);
    if (prev.tag != .tuple or next.tag != .tuple or next.n != prev.n + 1) return null;
    if (next.n > value.tlc_int_max) return null;
    const kids = pool.kids_slice(child);
    if (!std.mem.eql(ValueId, pool.kids_slice(parent)[0..prev.n], kids[0..prev.n])) return null;
    return kids[prev.n];
}

// Packed type sets are constants. A tail needing the membership VM takes the full path.
pub fn verified_sequence_extension(
    pool: *const ValuePool,
    parent: ValueId,
    child: ValueId,
    set: ValueId,
) ?bool {
    assert(!ValuePool.is_scratch(set));
    assert(pool.get(set).tag == .seq_set);
    const prev = pool.get(parent);
    const next = pool.get(child);
    if (prev.tag != .tuple or next.tag != .tuple or next.n < prev.n) return null;
    if (!next.deep or !pool.task_done(.prep, set)) return null;
    const kids = pool.kids_slice(child)[0..next.n];
    if (!std.mem.eql(ValueId, pool.kids_slice(parent)[0..prev.n], kids[0..prev.n])) return null;
    return pool.mem_check_slice_mid(pool.get(set).a, kids[prev.n..]);
}

test "packed sequence verifies the entire extension and declines uncertain prefixes" {
    const testing = std.testing;
    var strings: intern.StringPool = undefined;
    try strings.init_in_place(testing.allocator);
    defer strings.deinit(testing.allocator);
    var pool: ValuePool = undefined;
    try pool.init_in_place(testing.allocator, &strings);
    defer pool.deinit();
    const seq = try pool.promote_preserve_derived(try pool.mk_seq_set(try pool.mk_interval(1, 2)));
    try pool.ensure(.prep, seq);
    const one = try pool.mk_int(1);
    const two = try pool.mk_int(2);
    const bad = try pool.mk_int(3);
    const parent = try pool.promote(try pool.mk_tuple(&.{ one, two }));
    const good = try pool.mk_tuple_append(parent, one);
    const tail = try pool.mk_tuple_append(good, bad);
    const changed = try pool.mk_tuple(&.{ one, bad, two });
    const short = try pool.mk_tuple(&.{bad});
    try testing.expect(!ValuePool.is_scratch(parent));
    try testing.expect(ValuePool.is_scratch(good));
    try testing.expectEqual(true, verified_sequence_extension(&pool, parent, good, seq).?);
    try testing.expectEqual(false, verified_sequence_extension(&pool, parent, tail, seq).?);
    for ([_]ValueId{ changed, short, one }) |other| {
        try testing.expect(verified_sequence_extension(&pool, parent, other, seq) == null);
    }
    try testing.expect(verified_sequence_extension(&pool, one, good, seq) == null);
}
