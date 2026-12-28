//! Compare primary diagnostics, recovery exits, and generated/distinct/queued counts.
const std = @import("std");
const assert = std.debug.assert;
const testing = std.testing;
const types = @import("types.zig");
const check_text = @import("pipeline_core_tests.zig").check_text;

const cfg = "SPECIFICATION Spec\nPROPERTY Prop\n";
const head = "---- MODULE Recovery ----\nEXTENDS Integers, Sequences\nVARIABLE x\n";

const Initial = struct {
    init: []const u8 = "x = 0",
    next: []const u8 = "UNCHANGED x",
    inv: ?[]const u8 = null,
    prop: []const u8 = first,
    exit: u8 = 255,
    generated: u64 = 1,
    distinct: u64 = 1,

    const first = "label :: ([](ENABLED ((CASE x < 0 -> <<TRUE>>)[1])))";
    const second = "label :: ([](ENABLED ((CASE x < 1 -> <<TRUE>>)[1])))";
};

fn check_initial(comptime c: Initial) !void {
    assert(c.generated >= c.distinct);
    assert(c.distinct > 0);
    const tla = head ++ "Init == " ++ c.init ++ "\nNext == " ++ c.next ++
        "\nSpec == Init /\\ [][Next]_x\nInv == " ++ (c.inv orelse "TRUE") ++
        "\nP == <<1>>[x] = 1\nProp == " ++ c.prop ++ "\n====\n";
    const config = if (c.inv == null) cfg else cfg ++ "INVARIANT Inv\n";
    for ([_]u32{ 1, 4 }) |workers| {
        var r = check_text(tla, config, .{ .workers = workers, .check_deadlock = false });
        defer r.deinit(testing.allocator);
        try testing.expectEqual(types.EvalPhase.init_tableau, r.fault.phase);
        try testing.expectEqual(c.exit, r.exit_code());
        try testing.expectEqual(c.generated, r.generated);
        try testing.expectEqual(c.distinct, r.distinct);
        try testing.expectEqual(c.distinct, r.queue);
        if (comptime std.mem.startsWith(u8, c.prop, "label")) {
            try testing.expect(std.mem.indexOf(u8, r.message.?, "CASE") != null);
        }
    }
}

test "recovery: initial tableau skips seen keys, forces predicates and resumes enumeration" {
    try check_initial(.{});
    try check_initial(.{ .init = "x \\in 0..1", .exit = 75, .generated = 2, .distinct = 2 });
    try check_initial(.{ .init = "(x = 0) \\/ (x = 0)", .generated = 2 });
    try check_initial(.{
        .init = "x \\in 0..1",
        .prop = Initial.second,
        .generated = 2,
        .distinct = 2,
    });
    try check_initial(.{
        .init = "x \\in 0..2",
        .prop = Initial.second,
        .exit = 75,
        .generated = 3,
        .distinct = 3,
    });
    try check_initial(.{ .inv = "x = 1" });
    try check_initial(.{ .inv = "(x = 1) \\/ (<<1>>[2] = 0)", .exit = 75 });
    try check_initial(.{ .inv = "(x = 1) \\/ (Head(<<>>) = 0)", .exit = 75 });
}

test "recovery: unseen initial state throws during eventuality or safety monitoring" {
    const Case = struct { prop: []const u8, inv: ?[]const u8 = null };
    inline for ([_]Case{
        .{ .prop = "<>(<<1>>[x + 2] = 1)" },
        .{ .prop = "<>(CASE x > 5 -> TRUE)" },
        .{ .prop = "[][](<<1>>[x + 2] = 1)" },
        .{ .prop = "<>(<<1>>[x + 2] = 1)", .inv = "x < 2" },
    }) |c| {
        try check_initial(.{
            .init = "x \\in {0, 1}",
            .next = "(x < 2 /\\ x' = x + 1) \\/ UNCHANGED x",
            .prop = c.prop,
            .inv = c.inv,
            .exit = 75,
            .generated = 2,
            .distinct = 2,
        });
    }
    inline for ([_]Case{
        .{ .prop = "<>(P ~> FALSE)", .inv = "x # 1" },
        .{ .prop = "(P ~> FALSE) ~> FALSE", .inv = "x # 1" },
        .{ .prop = "<>FALSE ~> []P", .inv = "x # 1" },
        .{ .prop = "<>(P ~> FALSE)", .inv = "TRUE" },
        .{ .prop = "<>FALSE ~> []P", .inv = "TRUE" },
        .{ .prop = "<>P", .inv = "x # 1" },
    }) |c| {
        try check_initial(.{
            .init = "x \\in {0, 10}",
            .next = "x < 3 /\\ x' = x + 1",
            .prop = c.prop,
            .inv = c.inv,
            .exit = 75,
            .generated = 2,
            .distinct = 2,
        });
    }
}

test "recovery: initial replay never repeats PrintT or TLCSet" {
    const gpa = testing.allocator;
    const tla =
        \\---- MODULE Effects ----
        \\EXTENDS TLC, Integers
        \\VARIABLE x
        \\Init == x = 0 /\ PrintT("once") /\ TLCSet(1, x)
        \\Next == UNCHANGED x
        \\Spec == Init /\ [][Next]_x
        \\Prop == <>(<<1>>[x] = 1)
        \\====
    ;
    var model: @import("gpu_ir.zig").LoadedEnv = undefined;
    try model.load_buffers(gpa, testing.io, tla, cfg);
    defer model.deinit(gpa);
    model.env.ctx.echo = false;
    var enabled = @import("pipeline_live_lower.zig").EnabledMap.empty;
    defer enabled.deinit(gpa);
    var out = try @import("pipeline_search.zig").search(.{
        .gpa = gpa,
        .io = testing.io,
        .env = &model.env,
        .enabled = &enabled,
        .opts = .{ .workers = 1, .tier_mode = .force_general, .record_graph = true },
    });
    defer out.result.deinit(gpa);
    try testing.expectEqual(types.Recovery.unavailable, out.result.fault.recovery);
    const log = model.env.ctx.print_log.items;
    try testing.expectEqual(@as(usize, 1), std.mem.count(u8, log, "once"));
}

test "recovery: Next distinguishes direct and fingerprinted module calls" {
    inline for (.{ "Head(<<>>)", "[i \\in {1} |-> Head(<<>>)]", "<<1>>[x]" }, 0..) |rhs, i| {
        const tla = head ++ "Init == x = 0\nNext == x' = " ++ rhs ++ "\n====\n";
        var r = check_text(tla, "INIT Init\nNEXT Next\n", .{ .workers = 1 });
        defer r.deinit(testing.allocator);
        try testing.expectEqual(types.EvalPhase.next_eval, r.fault.phase);
        try testing.expectEqual(@as(u8, if (i == 0) 255 else 75), r.exit_code());
        if (i < 2) try testing.expectEqual(types.ModuleOp.head, r.fault.operator.?);
        if (i == 1) try testing.expectEqual(types.Recovery.fingerprint, r.fault.recovery);
    }
}

test "recovery: a second graph exception changes only the exit of a failed Next" {
    inline for (.{ "[]<>(x = 1)", "[]<>(1 \\div x = 1)", "WF_x(TRUE)" }, 0..) |prop, i| {
        const tla = head ++ "Init == x = 0\nNext == x' = <<1, 2>>[x]\n" ++
            "Spec == Init /\\ [][Next]_x\nProp == " ++ prop ++ "\n====\n";
        var r = check_text(tla, cfg, .{ .workers = 1, .check_deadlock = false });
        defer r.deinit(testing.allocator);
        try testing.expectEqual(@as(u8, if (i == 0) 75 else 255), r.exit_code());
        try testing.expect(std.mem.indexOf(u8, r.message.?, "tuple") != null);
    }
}

test "recovery: formatting a lazy nonenumerable UNION does not force it twice" {
    const tla = head ++ "Init == x = UNION {STRING}\nNext == UNCHANGED x\n====\n";
    var r = check_text(tla, "INIT Init\nNEXT Next\n", .{ .workers = 1 });
    defer r.deinit(testing.allocator);
    try testing.expectEqual(types.Recovery.format, r.fault.recovery);
    try testing.expectEqual(@as(u8, 255), r.exit_code());
    try testing.expect(r.trace_text == null);
}

test "recovery: later module failure preserves the primary invariant and its trace" {
    const tla = head ++ "Init == x = 0\nNext == x' = 1 \\/ x' = Head(<<>>)\n" ++
        "Inv == IF x = 0 THEN TRUE ELSE CHOOSE b \\in {} : TRUE\n====\n";
    var r = check_text(tla, "INIT Init\nNEXT Next\nINVARIANT Inv\n", .{ .workers = 1 });
    defer r.deinit(testing.allocator);
    try testing.expectEqual(types.eval_code_invariant, r.eval_code);
    try testing.expectEqual(types.Recovery.module, r.fault.recovery);
    try testing.expectEqual(@as(u8, 255), r.exit_code());
    try testing.expect(std.mem.indexOf(u8, r.message.?, "CHOOSE") != null);
    try testing.expect(std.mem.indexOf(u8, r.trace_text.?, "State 2") != null);
}

test "recovery: temporal translation, successor monitor and final graph preserve their phase" {
    const Case = struct { prop: []const u8, phase: types.EvalPhase };
    const prefix = head ++ "Init == x = 0\nNext == x < 3 /\\ x' = x + 1\n" ++
        "Spec == Init /\\ [][Next]_x\nInv == x < 2\nProp == ";
    inline for ([_]Case{
        .{ .prop = "<>(Head(<<>>) = 1)", .phase = .temporal_lower },
        .{ .prop = "(x = 0) ~> (<<1>>[x + 1] = 2)", .phase = .succ_monitor },
        .{ .prop = "WF_x(x' = <<>>[x + 1])", .phase = .final_liveness },
    }) |c| {
        const config = if (c.phase == .succ_monitor) cfg ++ "INVARIANT Inv\n" else cfg;
        var r = check_text(prefix ++ c.prop ++ "\n====\n", config, .{
            .workers = 1,
            .check_deadlock = false,
        });
        defer r.deinit(testing.allocator);
        try testing.expectEqual(c.phase, r.fault.phase);
        try testing.expectEqual(@as(u8, 255), r.exit_code());
        if (c.phase == .temporal_lower) {
            try testing.expectEqual(types.ModuleOp.head, r.fault.operator.?);
            try testing.expectEqual(@as(u16, 0), r.eval_code);
        }
    }
}

test "recovery: formatting only repeats a lazy filter directly assigned to a variable" {
    inline for (.{
        "= UNION {i \\in {{1}}",
        "= UNION {i \\in SUBSET {1}",
        "\\in UNION {i \\in SUBSET {1}",
    }, 0..) |rhs, i| {
        const tla = head ++ "Init == x " ++ rhs ++ ": <<>>[1] = 2}\nNext == UNCHANGED x\n====\n";
        var r = check_text(tla, "INIT Init\nNEXT Next\n", .{ .workers = 1 });
        defer r.deinit(testing.allocator);
        try testing.expectEqual(types.EvalPhase.init_enum, r.fault.phase);
        try testing.expectEqual(@as(u8, if (i == 1) 255 else 75), r.exit_code());
    }
}

test "recovery: a second tableau insertion must reach a previously unmet pair" {
    const prefix = head ++ "Init == x = 0\nNext == x' = CHOOSE k \\in {1}: FALSE\n" ++
        "Spec == Init /\\ [][Next]_x\nb == x = 1\nProp == ";
    inline for (.{
        "[](((b ~> FALSE) ~> b) ~> FALSE)",
        "<>((FALSE ~> FALSE) ~> FALSE)",
    }, 0..) |prop, i| {
        var r = check_text(prefix ++ prop ++ "\n====\n", cfg, .{ .workers = 1 });
        defer r.deinit(testing.allocator);
        try testing.expectEqual(types.EvalPhase.next_eval, r.fault.phase);
        try testing.expectEqual(@as(u8, if (i == 0) 255 else 75), r.exit_code());
    }
}
