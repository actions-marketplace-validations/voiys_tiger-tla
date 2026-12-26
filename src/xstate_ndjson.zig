//! XState v6 inspection NDJSON detector and decoder (`--trace-format xstate` / `auto`).
//!
//! Converts an XState v6 `createActor(machine, { inspect })` NDJSON stream containing
//! `@xstate.actor` and `@xstate.transition` events into `ttla` observation NDJSON lines
//! (`{"state":{...}}` for initial state, `{"action":"<eventType>","state":{...}}` for
//! transitions) suitable for `ttla --trace` and `ttla conform`.
//!
//! Pure memory-buffer API (zero host I/O, zero recursion, explicit stack, WASM-safe).

const std = @import("std");
const assert = std.debug.assert;
const json_doc = @import("json_doc.zig");
const json_parse = @import("json_parse.zig");
const trace_parse = @import("trace_parse.zig");

const Allocator = std.mem.Allocator;
const JsonDoc = json_doc.JsonDoc;

pub const DecodeError = error{
    OutOfMemory,
    InvalidJson,
    InvalidXState,
    DepthExceeded,
};

const RootIdentity = struct {
    root_id_node: ?u32 = null,
    actor_id_node: ?u32 = null,
};

fn trim_ws(s: []const u8) []const u8 {
    assert(s.len <= 1 << 28);
    return std.mem.trim(u8, s, " \t\r");
}

fn next_non_empty_line(src: []const u8, pos: *usize) ?struct { start: usize, end: usize } {
    assert(pos.* <= src.len);
    while (pos.* < src.len) {
        const line_start = pos.*;
        while (pos.* < src.len and src[pos.*] != '\n') : (pos.* += 1) {}
        const line_end = pos.*;
        if (pos.* < src.len and src[pos.*] == '\n') pos.* += 1;
        if (trim_ws(src[line_start..line_end]).len > 0) {
            return .{ .start = line_start, .end = line_end };
        }
    }
    return null;
}

/// Fast, strict check for `--trace-format auto`: true when the first non-empty line is a JSON
/// object whose `"type"` field is `"@xstate.actor"` or `"@xstate.transition"`.
pub fn is_xstate_ndjson(src: []const u8) bool {
    assert(src.len <= 1 << 28);
    var pos: usize = 0;
    const first = next_non_empty_line(src, &pos) orelse return false;
    const line = trim_ws(src[first.start..first.end]);
    if (line.len < 2 or line[0] != '{') return false;
    if (std.mem.indexOf(u8, line, "\"@xstate.actor\"") == null and
        std.mem.indexOf(u8, line, "\"@xstate.transition\"") == null)
    {
        return false;
    }
    const has_type = std.mem.indexOf(u8, line, "\"type\"") != null;
    assert(!has_type or line[0] == '{');
    return has_type;
}

fn write_escaped_str(
    gpa: Allocator,
    out: *std.ArrayList(u8),
    s: []const u8,
) error{OutOfMemory}!void {
    assert(s.len <= 1 << 26);
    var aw: std.Io.Writer.Allocating = .init(gpa);
    defer aw.deinit();
    json_doc.write_json_string(&aw.writer, s) catch return error.OutOfMemory;
    const written = aw.written();
    assert(written.len >= 2);
    try out.appendSlice(gpa, written);
}

fn emit_snapshot_state_obj(
    gpa: Allocator,
    doc: *const JsonDoc,
    snap_id: u32,
    out: *std.ArrayList(u8),
) DecodeError!void {
    assert(snap_id < doc.nodes.items.len);
    if (doc.node(snap_id).kind != .obj) return error.InvalidXState;

    const before = out.items.len;
    try out.append(gpa, '{');
    var wrote_any = false;
    var context_has_value = false;

    if (doc.get(snap_id, "context")) |ctx_id| {
        if (doc.node(ctx_id).kind == .obj) {
            const count = doc.entry_count(ctx_id);
            var k: u32 = 0;
            while (k < count) : (k += 1) {
                const key = doc.entry_key(ctx_id, k);
                if (std.mem.eql(u8, key, "value")) context_has_value = true;
                if (wrote_any) try out.append(gpa, ',');
                try write_escaped_str(gpa, out, key);
                try out.append(gpa, ':');
                try out.appendSlice(gpa, doc.raw(doc.entry_val(ctx_id, k)));
                wrote_any = true;
            }
        }
    }

    if (!context_has_value) {
        if (doc.get(snap_id, "value")) |val_id| {
            if (doc.node(val_id).kind != .null) {
                if (wrote_any) try out.append(gpa, ',');
                try out.appendSlice(gpa, "\"value\":");
                try out.appendSlice(gpa, doc.raw(val_id));
            }
        }
    }

    try out.append(gpa, '}');
    assert(out.items.len >= before + 2);
}

fn emit_observation_line(
    gpa: Allocator,
    doc: *const JsonDoc,
    action_opt: ?[]const u8,
    snap_id: u32,
    out: *std.ArrayList(u8),
) DecodeError!void {
    assert(snap_id < doc.nodes.items.len);
    try out.append(gpa, '{');
    if (action_opt) |act| {
        assert(act.len > 0);
        try out.appendSlice(gpa, "\"action\":");
        try write_escaped_str(gpa, out, act);
        try out.append(gpa, ',');
    }
    try out.appendSlice(gpa, "\"state\":");
    try emit_snapshot_state_obj(gpa, doc, snap_id, out);
    try out.appendSlice(gpa, "}\n");
    assert(out.items.len >= 12);
}

fn obj_str_node(doc: *const JsonDoc, obj_id: u32, key: []const u8) ?u32 {
    assert(doc.node(obj_id).kind == .obj);
    const fid = doc.get(obj_id, key) orelse return null;
    if (doc.node(fid).kind != .str) return null;
    return fid;
}

fn obj_str_field(doc: *const JsonDoc, obj_id: u32, key: []const u8) ?[]const u8 {
    assert(doc.node(obj_id).kind == .obj);
    const fid = obj_str_node(doc, obj_id, key) orelse return null;
    return doc.str(fid);
}

fn actor_ref_session_node(doc: *const JsonDoc, obj_id: u32) ?u32 {
    assert(doc.node(obj_id).kind == .obj);
    const ref_id = doc.get(obj_id, "actorRef") orelse return null;
    if (doc.node(ref_id).kind == .str) return ref_id;
    if (doc.node(ref_id).kind != .obj) return null;
    return obj_str_node(doc, ref_id, "sessionId") orelse obj_str_node(doc, ref_id, "id");
}

fn actor_ref_id_node(doc: *const JsonDoc, obj_id: u32) ?u32 {
    assert(doc.node(obj_id).kind == .obj);
    const ref_id = doc.get(obj_id, "actorRef") orelse return null;
    if (doc.node(ref_id).kind == .str) return ref_id;
    if (doc.node(ref_id).kind != .obj) return null;
    return obj_str_node(doc, ref_id, "id");
}

fn has_non_null_parent(doc: *const JsonDoc, obj_id: u32) bool {
    assert(doc.node(obj_id).kind == .obj);
    const pid = doc.get(obj_id, "parentRef") orelse return false;
    return doc.node(pid).kind != .null;
}

fn is_root_transition(doc: *const JsonDoc, obj_id: u32, root: RootIdentity) bool {
    assert(doc.node(obj_id).kind == .obj);
    const session = if (actor_ref_session_node(doc, obj_id)) |n| doc.str(n) else null;
    const aid = if (actor_ref_id_node(doc, obj_id)) |n| doc.str(n) else null;
    const event_root = obj_str_field(doc, obj_id, "rootId");
    const target_root = if (root.root_id_node) |n| doc.str(n) else event_root;
    const root_aid = if (root.actor_id_node) |n| doc.str(n) else null;
    if (session) |s| {
        if (target_root) |r| {
            if (std.mem.eql(u8, s, r)) return true;
            if (aid != null and root_aid != null and std.mem.eql(u8, aid.?, root_aid.?)) {
                return true;
            }
            return false;
        }
    }
    if (aid != null and root_aid != null) {
        return std.mem.eql(u8, aid.?, root_aid.?);
    }
    assert(session == null or target_root == null);
    return true;
}

fn transition_event_type(doc: *const JsonDoc, obj_id: u32) ?[]const u8 {
    assert(doc.node(obj_id).kind == .obj);
    if (obj_str_field(doc, obj_id, "eventType")) |et| {
        if (et.len > 0) return et;
    }
    const ev_id = doc.get(obj_id, "event") orelse return null;
    if (doc.node(ev_id).kind != .obj) return null;
    const et = obj_str_field(doc, ev_id, "type") orelse return null;
    return if (et.len > 0) et else null;
}

fn flush_pending_init(
    gpa: Allocator,
    doc: *const JsonDoc,
    pending_init: *?u32,
    emitted_init: *bool,
    out: *std.ArrayList(u8),
) DecodeError!void {
    assert(doc.nodes.items.len <= std.math.maxInt(u32));
    if (pending_init.*) |snap_id| {
        if (!emitted_init.*) {
            try emit_observation_line(gpa, doc, null, snap_id, out);
            emitted_init.* = true;
        }
        pending_init.* = null;
    }
    assert(pending_init.* == null);
}

fn process_event_line(
    gpa: Allocator,
    doc: *const JsonDoc,
    obj_id: u32,
    root: *RootIdentity,
    pending_init: *?u32,
    emitted_init: *bool,
    out: *std.ArrayList(u8),
) DecodeError!void {
    assert(obj_id < doc.nodes.items.len);
    if (doc.node(obj_id).kind != .obj) return error.InvalidXState;
    const ev_kind = obj_str_field(doc, obj_id, "type") orelse return error.InvalidXState;

    if (std.mem.eql(u8, ev_kind, "@xstate.actor")) {
        if (!has_non_null_parent(doc, obj_id)) {
            if (root.root_id_node == null) {
                root.root_id_node = obj_str_node(doc, obj_id, "rootId") orelse
                    actor_ref_session_node(doc, obj_id);
            }
            if (root.actor_id_node == null) {
                root.actor_id_node = obj_str_node(doc, obj_id, "id") orelse
                    actor_ref_id_node(doc, obj_id);
            }
            if (!emitted_init.*) {
                if (doc.get(obj_id, "snapshot")) |snap_id| {
                    if (doc.node(snap_id).kind == .obj) pending_init.* = snap_id;
                }
            }
        }
        return;
    }

    if (!std.mem.eql(u8, ev_kind, "@xstate.transition")) return error.InvalidXState;
    if (root.root_id_node == null) root.root_id_node = obj_str_node(doc, obj_id, "rootId");
    if (!is_root_transition(doc, obj_id, root.*)) return;

    const snap_id = doc.get(obj_id, "snapshot") orelse return error.InvalidXState;
    const et = transition_event_type(doc, obj_id) orelse return error.InvalidXState;
    if (std.mem.eql(u8, et, "xstate.init")) {
        pending_init.* = null;
        if (!emitted_init.*) {
            try emit_observation_line(gpa, doc, null, snap_id, out);
            emitted_init.* = true;
        }
        return;
    }
    if (std.mem.eql(u8, et, "xstate.stop")) return;

    try flush_pending_init(gpa, doc, pending_init, emitted_init, out);
    try emit_observation_line(gpa, doc, et, snap_id, out);
    emitted_init.* = true;
}

/// Converts an XState v6 inspection NDJSON stream into standard `ttla` observation NDJSON.
pub fn decode_to_ndjson(gpa: Allocator, src: []const u8) DecodeError![]u8 {
    assert(src.len <= 1 << 28);
    var doc: JsonDoc = .{ .src = src };
    defer doc.deinit(gpa);
    var jp = json_parse.Parser.init(gpa);
    defer jp.deinit();

    var out: std.ArrayList(u8) = .empty;
    errdefer out.deinit(gpa);

    var root: RootIdentity = .{};
    var pending_init: ?u32 = null;
    var emitted_init = false;
    var pos: usize = 0;
    var line_no: u32 = 1;
    var parsed_any = false;
    var f: json_parse.Failure = .{};

    while (next_non_empty_line(src, &pos)) |span| : (line_no += 1) {
        const opts = trace_parse.parse_opts(line_no);
        const obj_id = jp.parse_span(&doc, span.start, span.end, opts, &f) catch |err| {
            return switch (err) {
                error.OutOfMemory => error.OutOfMemory,
                error.InvalidJson => if (f.kind == .depth)
                    error.DepthExceeded
                else
                    error.InvalidJson,
            };
        };
        parsed_any = true;
        try process_event_line(
            gpa,
            &doc,
            obj_id,
            &root,
            &pending_init,
            &emitted_init,
            &out,
        );
    }

    if (!parsed_any) return error.InvalidXState;
    try flush_pending_init(gpa, &doc, &pending_init, &emitted_init, &out);
    assert(pending_init == null);
    return out.toOwnedSlice(gpa);
}

const testing = std.testing;
const api = @import("api.zig");

test "xstate_ndjson: detects and decodes XState v6 actor + init + transitions + child filter" {
    const gpa = testing.allocator;
    const stream =
        "{\"type\":\"@xstate.actor\",\"rootId\":\"x:0\",\"id\":\"door\"," ++
        "\"actorRef\":{\"id\":\"door\",\"sessionId\":\"x:0\"},\"parentRef\":null," ++
        "\"snapshot\":{\"status\":\"active\",\"value\":\"closed\",\"context\":{\"opens\":0}}}\n" ++
        "{\"type\":\"@xstate.transition\",\"rootId\":\"x:0\"," ++
        "\"actorRef\":{\"id\":\"door\",\"sessionId\":\"x:0\"},\"eventType\":\"xstate.init\"," ++
        "\"event\":{\"type\":\"xstate.init\"},\"snapshot\":{\"status\":\"active\"," ++
        "\"value\":\"closed\",\"context\":{\"opens\":0}},\"microsteps\":[],\"actions\":[]," ++
        "\"sent\":[],\"rejections\":[]}\n" ++
        "{\"type\":\"@xstate.actor\",\"rootId\":\"x:0\",\"id\":\"sensor\"," ++
        "\"actorRef\":{\"id\":\"sensor\",\"sessionId\":\"x:1\"}," ++
        "\"parentRef\":{\"id\":\"door\",\"sessionId\":\"x:0\"}," ++
        "\"snapshot\":{\"status\":\"active\",\"value\":\"ready\",\"context\":{\"noise\":99}}}\n" ++
        "{\"type\":\"@xstate.transition\",\"rootId\":\"x:0\"," ++
        "\"actorRef\":{\"id\":\"sensor\",\"sessionId\":\"x:1\"},\"eventType\":\"PING\"," ++
        "\"event\":{\"type\":\"PING\"},\"snapshot\":{\"status\":\"active\"," ++
        "\"value\":\"busy\",\"context\":{\"noise\":100}},\"microsteps\":[],\"actions\":[]," ++
        "\"sent\":[],\"rejections\":[]}\n" ++
        "{\"type\":\"@xstate.transition\",\"rootId\":\"x:0\"," ++
        "\"actorRef\":{\"id\":\"door\",\"sessionId\":\"x:0\"},\"eventType\":\"Open\"," ++
        "\"event\":{\"type\":\"Open\"},\"snapshot\":{\"status\":\"active\"," ++
        "\"value\":\"open\",\"context\":{\"opens\":1}},\"microsteps\":[],\"actions\":[]," ++
        "\"sent\":[],\"rejections\":[]}\n" ++
        "{\"type\":\"@xstate.transition\",\"rootId\":\"x:0\"," ++
        "\"actorRef\":{\"id\":\"door\",\"sessionId\":\"x:0\"},\"eventType\":\"Close\"," ++
        "\"event\":{\"type\":\"Close\"},\"snapshot\":{\"status\":\"active\"," ++
        "\"value\":\"closed\",\"context\":{\"opens\":1}},\"microsteps\":[],\"actions\":[]," ++
        "\"sent\":[],\"rejections\":[]}\n";
    try testing.expect(is_xstate_ndjson(stream));
    try testing.expect(!is_xstate_ndjson("{\"x\":0}\n"));

    const decoded = try decode_to_ndjson(gpa, stream);
    defer gpa.free(decoded);

    const tla =
        \\---- MODULE Door ----
        \\EXTENDS Naturals
        \\VARIABLES value, opens
        \\Init == value = "closed" /\ opens = 0
        \\Open == value = "closed" /\ value' = "open" /\ opens' = opens + 1
        \\Close == value = "open" /\ value' = "closed" /\ UNCHANGED opens
        \\Next == Open \/ Close
        \\====
    ;
    const cfg = "INIT Init\nNEXT Next\nCHECK_DEADLOCK FALSE\n";
    var tr = try api.validateTrace(gpa, .{
        .root = .{ .name = "Door", .bytes = tla },
        .config = cfg,
    }, decoded, .{ .require_all_actions = true, .require_all_fields = true });
    defer tr.deinit();
    try testing.expectEqual(api.TraceStatus.ok, tr.status);
    try testing.expectEqual(@as(u32, 3), tr.states_matched);
    try testing.expectEqual(@as(usize, 2), tr.covered_actions.len);
}

test "xstate_ndjson: flushes pending actor init when no xstate.init transition appears" {
    const gpa = testing.allocator;
    const stream =
        "{\"type\":\"@xstate.actor\",\"rootId\":\"x:0\",\"id\":\"ctr\"," ++
        "\"actorRef\":{\"id\":\"ctr\",\"sessionId\":\"x:0\"}," ++
        "\"snapshot\":{\"value\":\"a\",\"context\":{\"n\":0}}}\n" ++
        "{\"type\":\"@xstate.transition\",\"rootId\":\"x:0\"," ++
        "\"actorRef\":{\"id\":\"ctr\",\"sessionId\":\"x:0\"}," ++
        "\"event\":{\"type\":\"Step\"}," ++
        "\"snapshot\":{\"value\":\"b\",\"context\":{\"n\":1}}}\n";
    const decoded = try decode_to_ndjson(gpa, stream);
    defer gpa.free(decoded);
    const expected =
        \\{"state":{"n":0,"value":"a"}}
        \\{"action":"Step","state":{"n":1,"value":"b"}}
        \\
    ;
    try testing.expectEqualStrings(expected, decoded);
}

test "xstate_ndjson: rejects unknown event types and invalid json" {
    const gpa = testing.allocator;
    try testing.expectError(error.InvalidXState, decode_to_ndjson(gpa, "{\"type\":\"other\"}\n"));
    try testing.expectError(error.InvalidJson, decode_to_ndjson(gpa, "{broken\n"));
}
