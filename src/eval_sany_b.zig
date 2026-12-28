//! SANY-style static semantics (bounds), then VARIABLE declaration setup.
//! Part of `ModelEnv` (`eval.zig`), bound back as methods. No function in this file calls
//! itself, directly or through another.
const std = @import("std");
const assert = std.debug.assert;
const ast = @import("ast.zig");
const community = @import("community.zig");
const ev_core = @import("eval.zig");
const eval_levels = @import("eval_levels.zig");
const intern = @import("intern.zig");
const m_sany_a = @import("eval_sany_a.zig");
const m_setup = @import("eval_setup.zig");
const m_setup_syms = @import("eval_setup_syms.zig");
const stdlib = @import("stdlib.zig");
const value = @import("value.zig");
const Error = value.Error;
const SetupError = ev_core.SetupError;
const StrId = intern.StrId;
const NodeId = ast.NodeId;
const ModuleId = ast.ModuleId;
const RangeSlice = ast.RangeSlice;
const AstStore = ast.AstStore;
const invalid = intern.invalid_id;
const ModelEnv = ev_core.ModelEnv;
const LvlBind = eval_levels.LvlBind;
const lvl_lookup = eval_levels.lvl_lookup;
const builtin_index = eval_levels.builtin_index;
const shadowable_op_name = m_setup.shadowable_op_name;
const op_required_std_mask = m_setup.op_required_std_mask;
const loc_pos = m_setup_syms.loc_pos;
const SemItem = m_sany_a.SemItem;

pub fn sem_push_bounds(
    self: *ModelEnv,
    m: ModuleId,
    it: SemItem,
    bounds: RangeSlice,
    body: NodeId,
    rec_name: StrId,
    binds: *std.ArrayList(LvlBind),
    work: *std.ArrayList(SemItem),
) SetupError!void {
    assert(body != invalid);
    assert(m < self.mod_syms.items.len);
    var lb = it.lbind;
    if (rec_name != invalid) {
        lb = try self.lvl_push_bind(binds, .{ .kind = .bound, .name = rec_name, .next = lb });
    }
    for (AstStore.get_slice(ast.Bound, &self.store.bounds, bounds)) |b| {
        lb = try self.sem_bind_names(m, it, b, lb, binds, work);
    }
    try work.append(self.gpa, .{ .node = body, .lbind = lb, .std_mask = it.std_mask });
    assert(work.items.len > 0);
}

pub fn sem_push_bound1(
    self: *ModelEnv,
    m: ModuleId,
    it: SemItem,
    b: ast.Bound,
    body: NodeId,
    binds: *std.ArrayList(LvlBind),
    work: *std.ArrayList(SemItem),
) SetupError!void {
    assert(body != invalid);
    assert(m < self.mod_syms.items.len);
    const lb = try self.sem_bind_names(m, it, b, it.lbind, binds, work);
    assert(b.names.len > 0);
    try work.append(self.gpa, .{ .node = body, .lbind = lb, .std_mask = it.std_mask });
}

/// Queues bound `b`'s domain set (scoped outside the new binders), then pushes one
/// binder per bound name onto `lb_in`, rejecting names that shadow a binder or a
/// declared variable. Returns the extended binder chain.
pub fn sem_bind_names(
    self: *ModelEnv,
    m: ModuleId,
    it: SemItem,
    b: ast.Bound,
    lb_in: u32,
    binds: *std.ArrayList(LvlBind),
    work: *std.ArrayList(SemItem),
) SetupError!u32 {
    assert(m < self.mod_syms.items.len);
    assert(lb_in == invalid or lb_in < binds.items.len);
    if (b.set_node != invalid) {
        try work.append(self.gpa, .{
            .node = b.set_node,
            .lbind = it.lbind,
            .std_mask = it.std_mask,
        });
    }
    var lb = lb_in;
    for (self.str_ids(b.names)) |nm| {
        if (lvl_lookup(binds.items, lb, nm) != null) return self.parse_fail(
            "Bound variable {s} shadows an existing symbol in scope.",
            .{self.name_text(nm)},
        );
        if (self.var_in_scope_at(m, nm, loc_pos(self.store.loc_of(it.node)))) {
            return self.parse_fail(
                "Bound variable {s} shadows declared variable.",
                .{self.name_text(nm)},
            );
        }
        lb = try self.lvl_push_bind(binds, .{ .kind = .bound, .name = nm, .next = lb });
    }
    return lb;
}

pub fn is_module_builtin(self: *const ModelEnv, m: ModuleId, name: StrId) bool {
    assert(m < self.mod_std_mask.items.len);
    assert(name != invalid);
    const bi = self.builtin_names.get(name) orelse builtin_index(self.name_text(name)) orelse
        return self.is_module_community_op(m, name);
    const req = stdlib.builtin_std_mask(bi);
    return req == 0 or (self.mod_std_mask.items[m] & req) == req;
}

pub fn is_module_community_op(self: *const ModelEnv, m: ModuleId, name: StrId) bool {
    assert(m < self.store.modules.items.len);
    assert(name != invalid);
    const op_text = self.name_text(name);
    const mod = self.store.modules.items[m];
    for (self.str_ids(mod.extends)) |ext| {
        const ename = self.strings.get(ext);
        if (community.native(ename, op_text) != null) return true;
        if (stdlib.is_community_module(ename) and self.module_by_name(ext) == null) return true;
    }
    return false;
}

// Lexical binders (including recursive function names) are resolved before this check.
// EXTENDS and INSTANCE exports have their own source coordinate systems.
fn check_def_visibility(self: *ModelEnv, m: ModuleId, use: NodeId, d: ast.DefId) SetupError!void {
    assert(m < self.mod_syms.items.len);
    assert(d < self.def_module.items.len);
    if (self.def_module.items[d] != m) return;
    // Elaborated modules carry algorithm locations, not TLA+ declaration positions.
    if (self.store.modules.items[m].start_pos == 0) return;
    const def = self.def_of(d);
    const pos = loc_pos(self.store.loc_of(use));
    const end = (@as(u64, def.loc.line_end) << 32) | def.loc.col_end;
    if (pos == 0 or end == 0 or pos > end) return;
    if (def.is_recursive and def.recursive_pos < pos) return;
    return self.parse_fail("Unknown operator {s}.", .{self.name_text(def.name)});
}

pub fn validate_alias_use(
    self: *ModelEnv,
    name: StrId,
    alias: StrId,
    it: SemItem,
    m: ModuleId,
    binds: *const std.ArrayList(LvlBind),
) SetupError!void {
    assert(alias != invalid);
    assert(m < self.mod_syms.items.len);
    const text = self.name_text(alias);
    const head_txt = if (std.mem.indexOfScalar(u8, text, '!')) |i| text[0..i] else text;
    const hid = self.strings.lookup(head_txt) orelse return self.parse_fail(
        "Unknown operator or module alias {s}.",
        .{head_txt},
    );
    if (lvl_lookup(binds.items, it.lbind, hid) != null) return;
    if (self.lookup_sym_with_parent(m, hid)) |sym| {
        if (sym.kind == .def) try check_def_visibility(self, m, it.node, sym.id);
        if (self.alias_module(alias, m)) |tmod| {
            if (self.module_sym(tmod, name)) |ts| {
                if (!ts.hidden and !ts.local) return;
            }
            const tn = self.mod_name(tmod);
            if (stdlib.is_std_module(tn) or stdlib.is_community_module(tn)) return;
            if (self.is_module_builtin(tmod, name)) return;
            return self.parse_fail(
                "Unknown operator {s}!{s}.",
                .{ text, self.name_text(name) },
            );
        }
        return;
    }
    if (stdlib.is_std_module(head_txt) or stdlib.is_community_module(head_txt)) return;
    return self.parse_fail("Unknown module or instance alias {s}.", .{head_txt});
}

pub fn validate_ident_use(
    self: *ModelEnv,
    name: StrId,
    alias: StrId,
    args: []const NodeId,
    it: SemItem,
    m: ModuleId,
    binds: *const std.ArrayList(LvlBind),
) SetupError!void {
    assert(name != invalid);
    assert(m < self.mod_syms.items.len);
    if (alias != invalid) return self.validate_alias_use(name, alias, it, m, binds);
    if (lvl_lookup(binds.items, it.lbind, name) != null) return;
    if (self.lookup_sym_with_parent(m, name)) |s| {
        if (s.kind == .def) try check_def_visibility(self, m, it.node, s.id);
        const is_inst_sym = s.kind == .inst or
            (s.kind == .def and self.def_of(s.id).inst_id != invalid);
        if (is_inst_sym) {
            return self.parse_fail(
                "Module instance {s} cannot be used as an expression.",
                .{self.name_text(name)},
            );
        }
        if (args.len > 0 and s.kind == .def) {
            const def = self.def_of(s.id);
            if (def.inst_id == invalid and self.def_params(s.id).len != args.len) {
                return self.parse_fail(
                    "Operator {s} requires {d} arguments, got {d}.",
                    .{ self.name_text(name), self.def_params(s.id).len, args.len },
                );
            }
        }
        return;
    }
    const bi = self.builtin_names.get(name) orelse
        builtin_index(self.name_text(name)) orelse {
        if (self.is_module_community_op(m, name)) return;
        return self.parse_fail("Unknown operator {s}.", .{self.name_text(name)});
    };
    const req = stdlib.builtin_std_mask(bi);
    if (req != 0 and (it.std_mask & req) != req and
        !(req == stdlib.std_mask_community_only and self.is_module_community_op(m, name)))
    {
        return self.parse_fail(
            "Operator {s} is not defined (missing EXTENDS).",
            .{self.name_text(name)},
        );
    }
    if (args.len > 0 and stdlib.table[bi].info.arity != args.len) {
        return self.parse_fail(
            "Operator {s} requires {d} arguments, got {d}.",
            .{ self.name_text(name), stdlib.table[bi].info.arity, args.len },
        );
    }
}

pub fn substitution_target(
    self: *ModelEnv,
    module: ModuleId,
    subs: []const ast.Subst,
    index: usize,
) SetupError!ev_core.Sym {
    assert(module < self.mod_syms.items.len);
    assert(index < subs.len);
    const target = subs[index].target;
    for (subs[0..index]) |previous| {
        if (previous.target == target) return self.parse_fail(
            "Multiple substitutions for {s}.",
            .{self.name_text(target)},
        );
    }
    if (self.module_sym(module, target)) |sym| {
        if (sym.kind == .constant or sym.kind == .variable) return sym;
    }
    return self.parse_fail(
        "Illegal substitution target {s}. Expected a declared CONSTANT or VARIABLE.",
        .{self.name_text(target)},
    );
}

fn has_variables(self: *const ModelEnv, m: ModuleId) bool {
    assert(m < self.mod_syms.items.len);
    assert(self.mod_ready.items[m]);
    var symbols = self.mod_syms.items[m].valueIterator();
    while (symbols.next()) |sym| if (sym.kind == .variable) return true;
    return false;
}

pub fn validate_inst_call_levels(
    self: *ModelEnv,
    name: StrId,
    alias: StrId,
    args: []const NodeId,
    m: ModuleId,
    params: []const ast.Param,
) SetupError!void {
    assert(name != invalid);
    assert(m < self.mod_syms.items.len);
    if (alias == invalid or args.len == 0) return;
    var module = m;
    var offset: usize = 0;
    var parts = std.mem.splitScalar(u8, self.name_text(alias), '!');
    while (parts.next()) |part| {
        const id = self.strings.lookup(part) orelse return;
        const sym = self.lookup_sym_with_parent(module, id) orelse return;
        const inst = self.sym_inst(sym) orelse return;
        const in = self.store.insts.items[inst];
        const target = self.module_by_name(in.module_name) orelse return;
        const formals = AstStore.get_slice(ast.Param, &self.store.params, in.params);
        if (offset + formals.len > args.len) return;
        const actuals = args[offset..][0..formals.len];
        offset += formals.len;
        module = target;
        if (formals.len == 0) continue;
        const export_mod = self.alias_module(alias, m) orelse return;
        const selected = self.module_sym(export_mod, name) orelse return;
        if (selected.kind != .def) return;
        for (AstStore.get_slice(ast.Subst, &self.store.substs, in.substs)) |sub| {
            const decl = self.module_sym(target, sub.target) orelse continue;
            const cap: u8 = switch (decl.kind) {
                .variable => 1,
                .constant => if (has_variables(self, target)) 0 else continue,
                else => continue,
            };
            for (formals, actuals, 0..) |formal, actual, k| {
                if (!try self.expr_uses_name(sub.expr, formal.name)) continue;
                const level = (try self.eval_level(actual, invalid, m, params)).level;
                if (level <= cap) continue;
                if (!try eval_levels.uses_declaration(self, selected.id, export_mod, sub.target)) {
                    continue;
                }
                return self.parse_fail(
                    "Level error: argument {d} of {s}!{s} exceeds level {d} for {s}.",
                    .{
                        offset - formals.len + k + 1,
                        self.name_text(alias),
                        self.name_text(name),
                        cap,
                        self.name_text(sub.target),
                    },
                );
            }
        }
    }
}

pub fn expr_uses_name(self: *ModelEnv, root: NodeId, name: StrId) Error!bool {
    assert(root != invalid);
    assert(name != invalid);
    var stack: std.ArrayList(NodeId) = .empty;
    defer stack.deinit(self.gpa);
    try stack.append(self.gpa, root);
    var visits: u32 = 0;
    while (stack.pop()) |n| : (visits += 1) {
        if (visits > 1 << 20) return self.pool.fail("Substitution too large.", .{});
        if (self.node(n) == .ident and self.node(n).ident.module_alias == invalid and
            self.node(n).ident.name == name) return true;
        try self.node_children(n, &stack);
    }
    return false;
}

pub fn validate_op_node(
    self: *ModelEnv,
    kind: ast.OpKind,
    args: []const NodeId,
    it: SemItem,
    m: ModuleId,
    params: []const ast.Param,
    binds: *const std.ArrayList(LvlBind),
) SetupError!void {
    assert(m < self.mod_syms.items.len);
    const req = op_required_std_mask(kind);
    if (req != 0 and (it.std_mask & req) != req) {
        const op_nm = shadowable_op_name(kind);
        const sid = self.strings.lookup(op_nm);
        const shadowed = if (sid) |id|
            (lvl_lookup(binds.items, it.lbind, id) != null or
                self.lookup_sym_with_parent(m, id) != null)
        else
            false;
        if (!shadowed) return self.parse_fail(
            "Operator {s} is not defined (missing EXTENDS).",
            .{op_nm},
        );
    }
    assert(args.len <= std.math.maxInt(u32));
    switch (kind) {
        .prime => {
            const l = (try self.eval_level(args[0], invalid, m, params)).level;
            if (l >= 2) return self.parse_fail(
                "Level error: priming an action or temporal formula.",
                .{},
            );
        },
        .always => try self.check_box_diamond_arg(args[0], .box_act, "[]", m, params),
        .eventually => try self.check_box_diamond_arg(args[0], .angle_act, "<>", m, params),
        .leads_to, .guarantee => {
            const l0 = (try self.eval_level(args[0], invalid, m, params)).level;
            const l1 = (try self.eval_level(args[1], invalid, m, params)).level;
            if (l0 == 2 or l1 == 2) return self.parse_fail(
                "Level error: temporal operator applied to action formula.",
                .{},
            );
        },
        else => {},
    }
}

pub fn check_box_diamond_arg(
    self: *ModelEnv,
    arg: NodeId,
    allow_kind: ast.OpKind,
    label: []const u8,
    m: ModuleId,
    params: []const ast.Param,
) SetupError!void {
    assert(arg != invalid);
    assert(m < self.mod_syms.items.len);
    const a = self.node(arg);
    if (a == .op and a.op.kind == allow_kind) return;
    const l = (try self.eval_level(arg, invalid, m, params)).level;
    if (l == 2) return self.parse_fail(
        "Level error: {s} applied to action formula.",
        .{label},
    );
}

// ---------------------------------------------------------------- variables

fn java_hash(s: []const u8) i64 {
    assert(s.len <= std.math.maxInt(u32));
    var h: i32 = 0;
    for (s) |c| h = h *% 31 +% @as(i32, c);
    const r: i64 = @intCast(h & 0x7fff_ffff);
    assert(r >= 0);
    return r;
}

/// TLC's variable order: SANY's symbol table hashes names into a table sized from the number
/// of symbols in the root module, and TLC numbers variables in bucket order.
pub fn setup_vars(self: *ModelEnv) SetupError!void {
    assert(self.cells.items.len >= self.cells_frozen);
    const table = &self.mod_syms.items[self.root_module];
    var count: u64 = 72 + table.count();
    for (self.std_used.items) |sname| count += stdlib.std_symbol_count(
        self.strings.get(sname),
    ) orelse 0;
    var cap: u64 = 11;
    while (count > cap * 3 / 4) cap = cap * 2 + 1;
    var decl: std.ArrayList(StrId) = .empty;
    defer decl.deinit(self.gpa);
    try self.declared_vars(&decl);
    var keys: std.ArrayList(i64) = .empty;
    defer keys.deinit(self.gpa);
    for (decl.items) |v| try keys.append(
        self.gpa,
        @mod(java_hash(self.strings.get(v)), @as(i64, @intCast(cap))),
    );
    var order: std.ArrayList(u32) = .empty;
    defer order.deinit(self.gpa);
    var k: u32 = 0;
    while (k < decl.items.len) : (k += 1) try order.append(self.gpa, k);
    var i: usize = 1;
    while (i < order.items.len) : (i += 1) {
        const x = order.items[i];
        var j = i;
        while (j > 0 and keys.items[order.items[j - 1]] > keys.items[x]) : (j -= 1) {
            order.items[j] = order.items[j - 1];
        }
        order.items[j] = x;
    }
    for (order.items, 0..) |o, idx| {
        try self.vars.append(self.gpa, decl.items[o]);
        try self.var_index.put(self.gpa, decl.items[o], @intCast(idx));
    }
    assert(self.vars.items.len == decl.items.len);
}

pub fn declared_vars(self: *ModelEnv, out: *std.ArrayList(StrId)) SetupError!void {
    assert(self.root_module < self.store.modules.items.len);
    assert(out.items.len == 0);
    var work: std.ArrayList(ModuleId) = .empty;
    defer work.deinit(self.gpa);
    try work.append(self.gpa, self.root_module);
    var k: usize = 0;
    while (k < work.items.len) : (k += 1) {
        const mod = self.store.modules.items[work.items[k]];
        for (self.str_ids(mod.variables)) |v| {
            if (std.mem.indexOfScalar(StrId, out.items, v) == null) try out.append(self.gpa, v);
        }
        for (self.str_ids(mod.extends)) |ext| {
            const em = self.module_by_name(ext) orelse continue;
            if (std.mem.indexOfScalar(
                ModuleId,
                work.items,
                em,
            ) == null) try work.append(self.gpa, em);
        }
    }
    assert(out.items.len <= std.math.maxInt(u16));
}
