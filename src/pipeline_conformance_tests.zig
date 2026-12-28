//! Differential controls for property preparation, SANY and temporal graph insertion.
const std = @import("std");
const testing = std.testing;
const core = @import("pipeline_core_tests.zig");

const header =
    \\---- MODULE Probe ----
    \\EXTENDS Integers, Sequences
    \\VARIABLE x
    \\
;
const cfg = "SPECIFICATION Spec\nPROPERTY Prop\nCHECK_DEADLOCK FALSE\n";
const next = "(x < 3 /\\ x' = x + 1) \\/ UNCHANGED x";
const prop = "label :: ([](ENABLED ((CASE x < 1 -> <<FALSE>>)[1])))";
const spec = "\nSpec == Init /\\ [][Next]_x";
const Probe = struct {
    init: []const u8 = "x = 0",
    action: []const u8 = next,
    property: []const u8 = prop,
    extra: []const u8 = "",
    config: []const u8 = cfg,
    code: u8,
    counts: [3]u64,
};

fn check_sources(comptime cases: []const Probe) !void {
    std.debug.assert(cases.len > 0);
    inline for (cases) |c| {
        std.debug.assert(c.counts[0] >= c.counts[1]);
        const text = header ++ "Init == " ++ c.init ++ "\nNext == " ++ c.action ++ spec ++
            "\nProp == " ++ c.property ++ "\n" ++ c.extra ++ "\n====\n";
        for ([_]u32{ 1, 4 }) |workers| {
            var r = core.check_text(text, c.config, .{ .workers = workers });
            defer r.deinit(testing.allocator);
            errdefer std.debug.print("{s}\n{s}\n", .{ text, r.message orelse "" });
            try testing.expectEqual(c.code, r.exit_code());
            try testing.expectEqual(c.counts, [3]u64{ r.generated, r.distinct, r.queue });
        }
    }
}

test "temporal source completion checks the whole successor set before a witness" {
    const counts = [3]u64{ 3, 2, 1 };
    try check_sources(&.{
        .{ .code = 255, .counts = counts },
        .{
            .property = "[](ENABLED ((CASE x < 1 -> <<FALSE>>)[1]))",
            .code = 12,
            .counts = .{ 1, 1, 1 },
        },
        .{
            .property = "label :: ([](ENABLED ((CASE x < 1 -> <<FALSE>> " ++
                "[] OTHER -> <<TRUE>>)[1])))",
            .code = 12,
            .counts = counts,
        },
        .{
            .property = "label :: ([](ENABLED ((CASE x < 2 -> <<FALSE>>)[1])))",
            .code = 12,
            .counts = counts,
        },
        .{
            .property = "label :: ([](ENABLED ((CASE x < 1 -> <<TRUE>>)[1])))",
            .code = 255,
            .counts = counts,
        },
        .{
            .property = "label :: ([](ENABLED ((CASE x < 0 -> <<FALSE>>)[1])))",
            .code = 255,
            .counts = .{ 1, 1, 1 },
        },
        .{ .property = "label :: ([](x > 0))", .code = 12, .counts = counts },
    });
}

test "temporal source completion includes stutter and preserves ordinary checks" {
    try check_sources(&.{
        .{ .action = "(FALSE /\\ x' = 1) \\/ UNCHANGED x", .code = 12, .counts = .{ 2, 1, 0 } },
        .{ .action = "FALSE /\\ x' = 1", .code = 12, .counts = .{ 1, 1, 0 } },
        .{ .action = "x' = 1 \\/ x' = 1 \\/ x' = 0", .code = 255, .counts = .{ 4, 2, 1 } },
        .{ .init = "x \\in {0, 1}", .code = 255, .counts = .{ 2, 2, 2 } },
        .{
            .init = "x \\in {0, 1}",
            .property = "label :: ([](x > 0))",
            .code = 12,
            .counts = .{ 4, 2, 1 },
        },
        .{
            .action = "x' = 1 - x",
            .property = "label :: ([](x = 0))",
            .code = 12,
            .counts = .{ 3, 2, 0 },
        },
        .{
            .extra = "Inv == x = 0",
            .config = cfg ++ "INVARIANT Inv\n",
            .code = 12,
            .counts = .{ 2, 2, 0 },
        },
        .{
            .extra = "Also == tag :: ([](x > 0))",
            .config = cfg ++ "PROPERTY Also\n",
            .code = 255,
            .counts = .{ 3, 2, 1 },
        },
    });
}

test "bounded property domains distinguish module exceptions from state fallback" {
    const Row = struct { []const u8, u8, u8 };
    inline for ([_]Row{
        .{ "Head(<<>>)", 255, 255 },
        .{ "{<<1>>[2]}", 75, 0 },
        .{ "{}", 0, 0 },
        .{ "{x}", 0, 0 },
        .{ "{x, Head(<<>>)}", 75, 0 },
        .{ "{Head(<<>>), x}", 255, 255 },
        .{ "{1 \\div 0}", 255, 255 },
    }) |row| {
        inline for (.{ "x = 0", "x \\in {}" }, 1..) |init, i| {
            const text = header ++ "Init == " ++ init ++ "\nNext == UNCHANGED x" ++ spec ++
                "\nProp == \\A q \\in " ++ row[0] ++ " : q = 0\n====\n";
            try core.expect_text_exit(text, cfg, .{}, null, row[i]);
        }
    }
    const base = header ++ "Init == x = 0\nNext == UNCHANGED x" ++ spec;
    try core.expect_text_exit(
        base ++ "\nInv == x = 1\nProp == \\A q \\in Head(<<>>) : q = 0\n====\n",
        cfg ++ "INVARIANT Inv\n",
        .{},
        .runtime_error,
        255,
    );
    try core.expect_text_exit(
        base ++ "\nProp == \\A q \\in {Head(<<>>)} : x = q\n====\n",
        cfg,
        .{},
        .runtime_error,
        255,
    );
}

test "nonconstant IF translates both branches while a constant guard prunes" {
    const Row = struct { []const u8, u8 };
    inline for ([_]Row{
        .{ "x > 5", 255 },
        .{ "FALSE", 0 },
        .{ "x = 0", 255 },
        .{ "FALSE /\\ x = 0", 0 },
        .{ "TRUE", 255 },
    }) |r| {
        const text = header ++ "Init == x = 0\nNext == " ++ next ++ spec ++
            " /\\ WF_x(Next)\nProp == <>(IF " ++ r[0] ++ " THEN Head(<<>>) = 1 ELSE x = 3)\n====\n";
        try core.expect_text_exit(text, cfg, .{}, null, r[1]);
    }
}

const init_next = "INIT Init\nNEXT Next\nCHECK_DEADLOCK FALSE\n";
const tail = "\nInit == x = 0\nNext == UNCHANGED x\n====\n";

test "SANY checks resolved action level limits on imported operators" {
    inline for (.{ "%", "+", "-", "^", "<", "..", "\\div", "\\o" }) |op| {
        const text = header ++ "K == (<>TRUE) " ++ op ++ " 1" ++ tail;
        try core.expect_text_exit(text, init_next, .{}, .parse_error, 150);
    }
    inline for (.{ "x % 1", "x' % 1", "1 % 1", "(<>TRUE) * 1" }) |exp| {
        try core.expect_text_exit(header ++ "K == " ++ exp ++ tail, init_next, .{}, .ok, 0);
    }
    inline for (.{
        "Op(t) == t % 1\nK == Op(<>TRUE)",
        "K == LET A == <>TRUE IN A % 1",
        "K == LET A(t) == t % 1 IN A(<>TRUE)",
        "K == Head(<>TRUE)",
        "K == Len(<>TRUE)",
        "K == Append(<>TRUE, 1)",
        "K == Tail(<>TRUE)",
    }) |defs| {
        try core.expect_text_exit(header ++ defs ++ tail, init_next, .{}, .parse_error, 150);
    }
    inline for (.{ "((<>TRUE) * 1) = TRUE", "LET A(t) == 1 IN A(<>TRUE) % 1" }) |exp| {
        try core.expect_text_exit(header ++ "K == " ++ exp ++ tail, init_next, .{}, .ok, 0);
    }
    const bad = header ++ "Init == x = ((<>TRUE) % 1)\nNext == UNCHANGED x\n====\n";
    try core.expect_text_exit(bad, init_next, .{}, .parse_error, 150);
    try core.expect_text_exit(header ++ "K == 1 % (<>TRUE)" ++ tail, init_next, .{}, null, 150);
}

test "SANY resolves operator declarations at the use site" {
    inline for (.{
        "Sorted(s) == Len(s) <= 1 \\/ (s[1] <= s[2] /\\ Sorted(Tail(s)))",
        "Op(a) == Later(a)\nLater(a) == a",
        "F(a) == Op(a)\nRECURSIVE Op(_)\nOp(a) == a",
        "Op == Op",
    }) |defs| {
        try core.expect_text_exit(header ++ defs ++ tail, init_next, .{}, .parse_error, 150);
    }
    inline for (.{
        "RECURSIVE Op(_, _)\nOp(a,b) == IF a = 0 THEN b ELSE Op(a-1,b)",
        "RECURSIVE A(_), B(_)\nA(a) == B(a)\nB(a) == A(a)",
        "Op(a) == LET RECURSIVE F(_) F(i) == IF i = 0 THEN a ELSE F(i-1) IN F(0)",
        "f[i \\in 0..3] == IF i = 0 THEN 1 ELSE f[i-1]",
        "Op(a) == LET Later == a IN Later\nLater == 1",
        "LOCAL Inner == 1\nOuter == Inner",
        "---- MODULE M ----\nK == 1\n====\nI == INSTANCE M\nK2 == I!K",
    }) |defs| {
        try core.expect_text_exit(header ++ defs ++ tail, init_next, .{}, .ok, 0);
    }
}

test "bound analysis visits nested builtin actuals once per lexical context" {
    const nested = "Head(<<Head(<<Head(<<Head(<<Head(<<";
    const end = ">>)>>)>>)>>)>>)";
    const text = header ++ "Init == x \\in {}\nNext == UNCHANGED x\nInv == LET Ignored == " ++
        nested ++ nested ++ nested ++ nested ++ "x" ++ end ++ end ++ end ++ end ++
        " IN FALSE\n====\n";
    try core.expect_text_exit(text, init_next ++ "INVARIANT Inv\n", .{}, .ok, 0);
}
