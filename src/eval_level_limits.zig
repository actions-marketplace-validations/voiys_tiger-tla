//! SANY weights and argument ceilings derived from the standard TLA+ definitions.
const assert = @import("std").debug.assert;
const setup = @import("eval_setup.zig");
const levels = @import("eval_levels.zig");
const stdlib = @import("stdlib.zig");

const Limit = enum { inherit, action, ignored };

pub fn symbol(self: anytype, it: anytype, bindings: []const levels.LvlBind) Limit {
    assert(it.node < self.store.nodes.items.len);
    assert(it.mod < self.mod_syms.items.len);
    const e = self.node(it.node);
    if (e != .op) return .inherit;
    const kind = e.op.kind;
    if (kind == .eq or kind == .ne) return .action;
    if (setup.op_required_std_mask(kind) == 0) return .inherit;
    if (self.strings.lookup(setup.shadowable_op_name(kind))) |id| {
        if (levels.lvl_lookup(bindings, it.lbind, id) != null) return .inherit;
        if (self.lookup_sym_with_parent(it.mod, id) != null) return .inherit;
    }
    // In Naturals, a*b == TRUE. Neither operand contributes to its static level.
    return if (kind == .mul) .ignored else .action;
}

pub fn builtin(id: stdlib.Fn) bool {
    const registry = @import("op_registry.zig");
    const spec = registry.spec_of(id);
    assert(registry.effective_fn(spec) == id);
    assert(spec.name.len > 0);
    return switch (id) {
        .seq,
        .len,
        .append,
        .head,
        .tail,
        .sub_seq,
        .is_finite_set,
        .cardinality,
        .permutations,
        .random_element,
        .to_string,
        => true,
        else => false,
    };
}
