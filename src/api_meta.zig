//! Model metadata extraction and ITF counterexample encoding for the public `api` facade.
//!
//! Pure memory-buffer helpers (zero host I/O, zero recursion, WASM-safe).

const std = @import("std");
const assert = std.debug.assert;
const eval = @import("eval.zig");
const itf = @import("itf.zig");

const Allocator = std.mem.Allocator;

/// Static specification metadata extracted from a prepared `ModelEnv`.
pub const ModelMetadata = struct {
    gpa: Allocator,
    module: []u8,
    variables: [][]u8 = &.{},
    actions: [][]u8 = &.{},
    constants: [][]u8 = &.{},
    invariants: [][]u8 = &.{},
    properties: [][]u8 = &.{},
    has_next: bool = false,
    check_deadlock: bool = true,

    pub fn deinit(self: *ModelMetadata) void {
        assert(self.module.len > 0);
        assert(self.variables.len <= std.math.maxInt(u32));
        self.gpa.free(self.module);
        free_owned_strs(self.gpa, self.variables);
        free_owned_strs(self.gpa, self.actions);
        free_owned_strs(self.gpa, self.constants);
        free_owned_strs(self.gpa, self.invariants);
        free_owned_strs(self.gpa, self.properties);
        self.* = undefined;
    }
};

pub fn dupe_strs(gpa: Allocator, src: []const []const u8) error{OutOfMemory}![][]u8 {
    assert(src.len <= std.math.maxInt(u32));
    if (src.len == 0) return &.{};
    const out = try gpa.alloc([]u8, src.len);
    var filled: usize = 0;
    errdefer {
        for (out[0..filled]) |s| gpa.free(s);
        gpa.free(out);
    }
    for (src) |s| {
        out[filled] = try gpa.dupe(u8, s);
        filled += 1;
    }
    assert(filled == src.len);
    return out;
}

pub fn free_owned_strs(gpa: Allocator, list: [][]u8) void {
    assert(list.len <= std.math.maxInt(u32));
    for (list) |s| gpa.free(s);
    if (list.len > 0) gpa.free(list);
    assert(list.len <= std.math.maxInt(u32));
}

fn str_less(_: void, a: []u8, b: []u8) bool {
    return std.mem.lessThan(u8, a, b);
}

fn finish_sorted_unique(
    gpa: Allocator,
    list: *std.ArrayList([]u8),
) error{OutOfMemory}![][]u8 {
    assert(list.items.len <= std.math.maxInt(u32));
    if (list.items.len == 0) return &.{};
    std.mem.sort([]u8, list.items, {}, str_less);
    var write: usize = 1;
    var read: usize = 1;
    while (read < list.items.len) : (read += 1) {
        if (std.mem.eql(u8, list.items[write - 1], list.items[read])) {
            gpa.free(list.items[read]);
        } else {
            list.items[write] = list.items[read];
            write += 1;
        }
    }
    list.items.len = write;
    assert(write >= 1);
    return list.toOwnedSlice(gpa);
}

fn free_list(gpa: Allocator, list: *std.ArrayList([]u8)) void {
    assert(list.items.len <= std.math.maxInt(u32));
    for (list.items) |s| gpa.free(s);
    list.deinit(gpa);
    list.* = .empty;
    assert(list.items.len == 0);
}

fn append_named(
    gpa: Allocator,
    env: *const eval.ModelEnv,
    items: anytype,
    list: *std.ArrayList([]u8),
) error{OutOfMemory}!void {
    assert(env.frozen);
    const before = list.items.len;
    for (items) |item| {
        const text = env.name_text(item.name);
        if (text.len > 0) try list.append(gpa, try gpa.dupe(u8, text));
    }
    assert(list.items.len >= before);
}

fn collect_variables(
    gpa: Allocator,
    env: *const eval.ModelEnv,
) error{OutOfMemory}![][]u8 {
    assert(env.frozen);
    assert(env.vars.items.len <= std.math.maxInt(u32));
    if (env.vars.items.len == 0) return &.{};
    const out = try gpa.alloc([]u8, env.vars.items.len);
    var filled: usize = 0;
    errdefer {
        for (out[0..filled]) |s| gpa.free(s);
        gpa.free(out);
    }
    for (env.vars.items) |sid| {
        out[filled] = try gpa.dupe(u8, env.name_text(sid));
        filled += 1;
    }
    assert(filled == env.vars.items.len);
    return out;
}

fn collect_named_unique(
    gpa: Allocator,
    env: *const eval.ModelEnv,
    items: anytype,
) error{OutOfMemory}![][]u8 {
    assert(env.frozen);
    var list: std.ArrayList([]u8) = .empty;
    errdefer free_list(gpa, &list);
    try append_named(gpa, env, items, &list);
    assert(list.items.len <= items.len);
    return finish_sorted_unique(gpa, &list);
}

fn collect_constants(
    gpa: Allocator,
    env: *const eval.ModelEnv,
) error{OutOfMemory}![][]u8 {
    assert(env.frozen);
    assert(env.root_module < env.store.modules.items.len);
    var list: std.ArrayList([]u8) = .empty;
    errdefer free_list(gpa, &list);
    const c_span = env.store.modules.items[env.root_module].constants;
    const params = env.store.params.items[c_span.start .. c_span.start + c_span.len];
    try append_named(gpa, env, params, &list);
    try append_named(gpa, env, env.cfg.constants.items, &list);
    return finish_sorted_unique(gpa, &list);
}

fn collect_properties(
    gpa: Allocator,
    env: *const eval.ModelEnv,
) error{OutOfMemory}![][]u8 {
    assert(env.frozen);
    var list: std.ArrayList([]u8) = .empty;
    errdefer free_list(gpa, &list);
    try append_named(gpa, env, env.implied_inits.items, &list);
    try append_named(gpa, env, env.implied_actions.items, &list);
    try append_named(gpa, env, env.live_props.items, &list);
    const max_props = env.implied_inits.items.len + env.implied_actions.items.len +
        env.live_props.items.len;
    assert(list.items.len <= max_props);
    return finish_sorted_unique(gpa, &list);
}

/// Extracts static specification metadata from a frozen `ModelEnv`.
pub fn extract_metadata(
    gpa: Allocator,
    env: *const eval.ModelEnv,
) error{OutOfMemory}!ModelMetadata {
    assert(env.frozen);
    assert(env.root_module < env.store.modules.items.len);
    const mod_name = env.name_text(env.store.modules.items[env.root_module].name);
    var out: ModelMetadata = .{
        .gpa = gpa,
        .module = try gpa.dupe(u8, if (mod_name.len > 0) mod_name else "<root>"),
        .has_next = env.has_next,
        .check_deadlock = env.check_deadlock,
    };
    errdefer out.deinit();
    out.variables = try collect_variables(gpa, env);
    out.actions = try collect_named_unique(gpa, env, env.actions.items);
    out.constants = try collect_constants(gpa, env);
    out.invariants = try collect_named_unique(gpa, env, env.invariants.items);
    out.properties = try collect_properties(gpa, env);
    assert(out.variables.len == env.vars.items.len);
    return out;
}

/// Encodes a counterexample's `trace_text` into compact ADR-015 ITF JSON bytes.
/// Returns `null` when `trace_text` is absent or cannot be parsed back to ITF.
pub fn encode_check_itf(
    gpa: Allocator,
    trace_text_opt: ?[]const u8,
    status_label: []const u8,
    violated_name: ?[]const u8,
    loop_to: ?i64,
) error{OutOfMemory}!?[]u8 {
    assert(status_label.len > 0);
    const trace_text = trace_text_opt orelse return null;
    if (trace_text.len == 0) return null;
    const loop_idx: ?u32 = if (loop_to) |lt|
        (if (lt >= 0 and lt <= std.math.maxInt(u32)) @intCast(lt) else null)
    else
        null;
    const bytes = itf.encode_from_trace_text(gpa, trace_text, .{
        .status = status_label,
        .violated = violated_name,
        .loop_to = loop_idx,
    }, .{ .pretty = false }) catch |err| switch (err) {
        error.OutOfMemory => return error.OutOfMemory,
        else => return null,
    };
    assert(bytes.len >= 2);
    assert(bytes[0] == '{');
    return bytes;
}

const testing = std.testing;
const api = @import("api.zig");

test "api_meta: extract_metadata returns variables, actions, constants, invariants, properties" {
    const gpa = testing.allocator;
    const tla =
        \\---- MODULE MetaSpec ----
        \\EXTENDS Naturals
        \\CONSTANT Cap
        \\VARIABLES state, count
        \\Init == state = "idle" /\ count = 0
        \\Start == state = "idle" /\ state' = "running" /\ count' = count + 1
        \\Finish == state = "running" /\ count <= Cap /\ state' = "done" /\ UNCHANGED count
        \\Next == Start \/ Finish
        \\Spec == Init /\ [][Next]_<<state, count>> /\ WF_<<state, count>>(Finish)
        \\Inv == count <= Cap
        \\EventuallyDone == <>(state = "done")
        \\====
    ;
    const cfg =
        \\CONSTANT Cap = 2
        \\SPECIFICATION Spec
        \\INVARIANT Inv
        \\PROPERTY EventuallyDone
        \\CHECK_DEADLOCK FALSE
        \\
    ;
    const prep = try api.prepare(gpa, .{
        .root = .{ .name = "MetaSpec", .bytes = tla },
        .config = cfg,
    });
    const model = switch (prep) {
        .ready => |m| m,
        .rejected => |d| {
            var diag = d;
            diag.deinit();
            return error.TestUnexpectedResult;
        },
    };
    defer model.deinit();

    var meta = try model.metadata();
    defer meta.deinit();
    try testing.expectEqualStrings("MetaSpec", meta.module);
    try testing.expectEqual(@as(usize, 2), meta.variables.len);
    try testing.expectEqualStrings("state", meta.variables[0]);
    try testing.expectEqualStrings("count", meta.variables[1]);
    try testing.expectEqual(@as(usize, 2), meta.actions.len);
    try testing.expectEqualStrings("Finish", meta.actions[0]);
    try testing.expectEqualStrings("Start", meta.actions[1]);
    try testing.expectEqual(@as(usize, 1), meta.constants.len);
    try testing.expectEqualStrings("Cap", meta.constants[0]);
    try testing.expectEqual(@as(usize, 1), meta.invariants.len);
    try testing.expectEqualStrings("Inv", meta.invariants[0]);
    try testing.expectEqual(@as(usize, 1), meta.properties.len);
    try testing.expectEqualStrings("EventuallyDone", meta.properties[0]);
    try testing.expect(meta.has_next);
    try testing.expect(!meta.check_deadlock);
}

test "api_meta: encode_check_itf encodes counterexample and returns null when ok" {
    const gpa = testing.allocator;
    const none_itf = try encode_check_itf(gpa, null, "ok", null, null);
    try testing.expect(none_itf == null);

    const sample =
        \\State 1: <Initial predicate>
        \\/\ x = 0
        \\
        \\State 2: <Inc line 5, col 1 of module Sample>
        \\/\ x = 1
        \\
    ;
    const bytes = (try encode_check_itf(gpa, sample, "invariant", "Small", null)).?;
    defer gpa.free(bytes);
    try testing.expect(std.mem.indexOf(u8, bytes, "\"format\":\"ITF\"") != null);
    try testing.expect(std.mem.indexOf(u8, bytes, "\"action\":\"Inc\"") != null);
    try testing.expect(std.mem.indexOf(u8, bytes, "\"violated\":\"Small\"") != null);
    try testing.expect(std.mem.indexOf(u8, bytes, "\"#bigint\":\"1\"") != null);
}
