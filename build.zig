const std = @import("std");

const SdkProfile = enum { portable, native };
const pkg_version: []const u8 = @import("build.zig.zon").version;

pub fn build(b: *std.Build) void {
    const target = b.standardTargetOptions(.{});
    const optimize = b.option(
        std.lang.Optimize,
        "optimize",
        "Prioritize performance, safety, or binary size (default: safe)",
    ) orelse .safe;
    const strip = b.option(
        bool,
        "strip",
        "Strip debug info from artifacts (keeps ReleaseSafe checks; default: non-Debug)",
    ) orelse (optimize != .debug);
    const enable_metal = b.option(
        bool,
        "metal",
        "Link Apple Silicon Metal.framework runtime bridge into CLI on macOS",
    ) orelse (target.result.os.tag == .macos and
        target.result.cpu.arch == .aarch64 and
        b.graph.host.result.os.tag == .macos);
    const sdk_profile = b.option(
        SdkProfile,
        "sdk-profile",
        "SDK capability profile: portable (default, no threads/JIT/Metal) or native",
    ) orelse .portable;
    const sdk_threads = b.option(
        bool,
        "sdk-threads",
        "Enable worker threads and bitpack tier in tiger_tla SDK",
    ) orelse (sdk_profile == .native);
    const sdk_jit = b.option(
        bool,
        "sdk-jit",
        "Enable native executable-memory JIT in tiger_tla SDK",
    ) orelse (sdk_profile == .native);
    const sdk_metal = b.option(
        bool,
        "sdk-metal",
        "Link Metal.framework into tiger_tla SDK (macOS only; default false)",
    ) orelse false;
    const wasm_optimize = b.option(
        std.lang.Optimize,
        "wasm-optimize",
        "Optimization mode for WASM artifacts (default: small)",
    ) orelse .small;

    if (sdk_metal and target.result.os.tag != .macos) {
        std.debug.panic("-Dsdk-metal=true is only supported for macOS targets", .{});
    }
    const cli_metal = enable_metal and target.result.os.tag == .macos;
    const is_free = target.result.cpu.arch == .wasm32 or target.result.os.tag == .freestanding;
    if (is_free and (sdk_threads or sdk_jit)) {
        std.debug.panic("-Dsdk-threads and -Dsdk-jit are unsupported on freestanding/WASM", .{});
    }

    const sdk_engine_mod = make_engine_mod(
        b,
        target,
        optimize,
        sdk_metal,
        sdk_threads and !is_free,
        sdk_jit and !is_free,
    );
    const pub_mod = b.addModule("tiger_tla", .{
        .root_source_file = b.path("src/root.zig"),
        .target = target,
        .optimize = optimize,
        .imports = &.{
            .{ .name = "tiger_tla_internal", .module = sdk_engine_mod },
        },
    });

    const cli_engine_mod = make_engine_mod(
        b,
        target,
        optimize,
        cli_metal,
        !is_free,
        !is_free,
    );
    const cli_pub_mod = b.createModule(.{
        .root_source_file = b.path("src/root.zig"),
        .target = target,
        .optimize = optimize,
        .imports = &.{
            .{ .name = "tiger_tla_internal", .module = cli_engine_mod },
        },
    });

    const exe = b.addExecutable(.{
        .name = "ttla",
        .root_module = b.createModule(.{
            .root_source_file = b.path("src/main.zig"),
            .target = target,
            .optimize = optimize,
            .strip = strip,
            .imports = &.{
                .{ .name = "tiger_tla", .module = cli_pub_mod },
                .{ .name = "tiger_tla_internal", .module = cli_engine_mod },
            },
        }),
    });
    attach_cli_skill_imports(b, exe.root_module);
    const install_exe = b.addInstallArtifact(exe, .{});
    b.getInstallStep().dependOn(&install_exe.step);

    const c_lib = b.addLibrary(.{
        .name = "tiger_tla",
        .linkage = .static,
        .root_module = b.createModule(.{
            .root_source_file = b.path("src/c_api.zig"),
            .target = target,
            .optimize = optimize,
            .strip = strip,
            .link_libc = true,
            .imports = &.{
                .{ .name = "tiger_tla", .module = pub_mod },
                .{ .name = "tiger_tla_internal", .module = sdk_engine_mod },
            },
        }),
    });
    c_lib.bundle_compiler_rt = true;
    c_lib.installHeader(b.path("include/tiger_tla.h"), "tiger_tla.h");
    c_lib.installHeader(b.path("include/tiger_tla.hpp"), "tiger_tla.hpp");
    const install_sdk = b.addInstallArtifact(c_lib, .{});
    const install_pc = add_pkgconfig_install(b, target, sdk_threads, sdk_metal);

    const sdk_step = b.step(
        "sdk",
        "Build and install libtiger_tla.a, tiger_tla.h, and tiger_tla.pc",
    );
    sdk_step.dependOn(&install_sdk.step);
    sdk_step.dependOn(&install_pc.step);

    const c_shared = b.addLibrary(.{
        .name = "tiger_tla",
        .linkage = .dynamic,
        .version = .{ .major = 1, .minor = 0, .patch = 0 },
        .root_module = b.createModule(.{
            .root_source_file = b.path("src/c_api.zig"),
            .target = target,
            .optimize = optimize,
            .strip = strip,
            .link_libc = true,
            .imports = &.{
                .{ .name = "tiger_tla", .module = pub_mod },
                .{ .name = "tiger_tla_internal", .module = sdk_engine_mod },
            },
        }),
    });
    c_shared.installHeader(b.path("include/tiger_tla.h"), "tiger_tla.h");
    c_shared.installHeader(b.path("include/tiger_tla.hpp"), "tiger_tla.hpp");
    const install_shared = b.addInstallArtifact(c_shared, .{});
    const sdk_shared_step = b.step(
        "sdk-shared",
        "Build and install shared libtiger_tla, tiger_tla.h, and tiger_tla.pc",
    );
    sdk_shared_step.dependOn(&install_shared.step);
    sdk_shared_step.dependOn(&install_pc.step);

    const dist_step = b.step("dist", "Build and install ttla CLI and C SDK");
    dist_step.dependOn(&install_exe.step);
    dist_step.dependOn(&install_sdk.step);
    dist_step.dependOn(&install_pc.step);

    const run_cmd = b.addRunArtifact(exe);
    run_cmd.step.dependOn(&install_exe.step);
    run_cmd.addPassthruArgs();
    const run_step = b.step("run", "Run ttla (tiger-tla)");
    run_step.dependOn(&run_cmd.step);

    add_tests(b, target, optimize, cli_engine_mod, cli_pub_mod, sdk_engine_mod, pub_mod, c_lib);
    add_embed_targets(b, target, optimize, pub_mod, c_lib, c_shared);
    add_wasm_targets(b, wasm_optimize);
    add_style_check(b);
}

fn make_engine_mod(
    b: *std.Build,
    target: std.Build.ResolvedTarget,
    optimize: std.lang.Optimize,
    enable_metal: bool,
    enable_threads: bool,
    enable_jit: bool,
) *std.Build.Module {
    std.debug.assert(b.graph.host.result.os.tag != .freestanding);
    const opts = b.addOptions();
    opts.addOption([]const u8, "version", pkg_version);
    opts.addOption(bool, "enable_metal", enable_metal);
    opts.addOption(bool, "enable_threads", enable_threads);
    opts.addOption(bool, "enable_jit", enable_jit);
    const mod = b.createModule(.{
        .root_source_file = b.path("src/internal.zig"),
        .target = target,
        .optimize = optimize,
    });
    mod.addOptions("build_options", opts);
    if (enable_metal) attach_metal_bridge(b, mod, target);
    return mod;
}

fn add_pkgconfig_install(
    b: *std.Build,
    target: std.Build.ResolvedTarget,
    sdk_threads: bool,
    sdk_metal: bool,
) *std.Build.Step.InstallFile {
    std.debug.assert(pkg_version.len > 0);
    const libs_priv: []const u8 = switch (target.result.os.tag) {
        .macos => if (sdk_metal)
            "-lc -framework Metal -framework Foundation"
        else
            "-lc",
        .windows => "-lkernel32 -lntdll",
        else => if (sdk_threads) "-lc -lm -lpthread" else "-lc -lm",
    };
    const pc_text = b.fmt(
        \\prefix=${{pcfiledir}}/../..
        \\exec_prefix=${{prefix}}
        \\libdir=${{exec_prefix}}/lib
        \\includedir=${{prefix}}/include
        \\
        \\Name: tiger_tla
        \\Description: Embeddable TLA+ model checker and trace validator
        \\Version: {s}
        \\Libs: -L${{libdir}} -ltiger_tla
        \\Libs.private: {s}
        \\Cflags: -I${{includedir}}
        \\
    , .{ pkg_version, libs_priv });
    const wf = b.addWriteFiles();
    const pc_file = wf.add("tiger_tla.pc", pc_text);
    return b.addInstallFileWithDir(pc_file, .lib, "pkgconfig/tiger_tla.pc");
}

fn add_tests(
    b: *std.Build,
    target: std.Build.ResolvedTarget,
    optimize: std.lang.Optimize,
    cli_engine_mod: *std.Build.Module,
    cli_pub_mod: *std.Build.Module,
    sdk_engine_mod: *std.Build.Module,
    pub_mod: *std.Build.Module,
    c_lib: *std.Build.Step.Compile,
) void {
    std.debug.assert(b.graph.host.result.os.tag != .freestanding);
    const lib_tests = b.addTest(.{ .root_module = cli_engine_mod });
    const run_lib_tests = b.addRunArtifact(lib_tests);

    const exe_tests = b.addTest(.{
        .root_module = b.createModule(.{
            .root_source_file = b.path("src/main.zig"),
            .target = target,
            .optimize = optimize,
            .imports = &.{
                .{ .name = "tiger_tla", .module = cli_pub_mod },
                .{ .name = "tiger_tla_internal", .module = cli_engine_mod },
            },
        }),
    });
    attach_cli_skill_imports(b, exe_tests.root_module);
    const run_exe_tests = b.addRunArtifact(exe_tests);

    const c_tests = b.addTest(.{ .root_module = c_lib.root_module });
    const run_c_tests = b.addRunArtifact(c_tests);

    const fuzz_exe = b.addExecutable(.{
        .name = "fuzzer",
        .root_module = b.createModule(.{
            .root_source_file = b.path("src/fuzzer.zig"),
            .target = target,
            .optimize = optimize,
            .imports = &.{
                .{ .name = "tiger_tla", .module = cli_pub_mod },
                .{ .name = "tiger_tla_internal", .module = cli_engine_mod },
            },
        }),
    });
    const run_fuzz = b.addRunArtifact(fuzz_exe);
    run_fuzz.addPassthruArgs();
    const fuzz_step = b.step(
        "fuzz",
        "Run the differential fuzzer (-- --seed N --iters M --tlc /abs/path/to/tlc)",
    );
    fuzz_step.dependOn(&run_fuzz.step);

    const fuzz_tests = b.addTest(.{ .root_module = fuzz_exe.root_module });
    const run_fuzz_tests = b.addRunArtifact(fuzz_tests);

    const wasm_host_tests = b.addTest(.{
        .root_module = b.createModule(.{
            .root_source_file = b.path("src/wasm.zig"),
            .target = target,
            .optimize = optimize,
            .imports = &.{
                .{ .name = "tiger_tla", .module = pub_mod },
                .{ .name = "tiger_tla_internal", .module = sdk_engine_mod },
            },
        }),
    });
    const run_wasm_tests = b.addRunArtifact(wasm_host_tests);

    const wasm_core_tests = b.addTest(.{
        .root_module = b.createModule(.{
            .root_source_file = b.path("src/wasm_core.zig"),
            .target = target,
            .optimize = optimize,
            .imports = &.{
                .{ .name = "tiger_tla", .module = pub_mod },
            },
        }),
    });
    const run_wasm_core_tests = b.addRunArtifact(wasm_core_tests);

    const test_step = b.step("test", "Run all unit tests");
    test_step.dependOn(&run_lib_tests.step);
    test_step.dependOn(&run_exe_tests.step);
    test_step.dependOn(&run_c_tests.step);
    test_step.dependOn(&run_fuzz_tests.step);
    test_step.dependOn(&run_wasm_tests.step);
    test_step.dependOn(&run_wasm_core_tests.step);
}

fn add_embed_targets(
    b: *std.Build,
    target: std.Build.ResolvedTarget,
    optimize: std.lang.Optimize,
    pub_mod: *std.Build.Module,
    c_lib: *std.Build.Step.Compile,
    c_shared: *std.Build.Step.Compile,
) void {
    std.debug.assert(b.graph.host.result.os.tag != .freestanding);
    const zig_smoke = b.addExecutable(.{
        .name = "embed_zig_smoke",
        .root_module = b.createModule(.{
            .root_source_file = b.path("tools/embed_zig_smoke.zig"),
            .target = target,
            .optimize = optimize,
            .imports = &.{
                .{ .name = "tiger_tla", .module = pub_mod },
            },
        }),
    });
    const run_zig_smoke = b.addRunArtifact(zig_smoke);

    const c_static_mod = b.createModule(.{
        .target = target,
        .optimize = optimize,
        .link_libc = true,
    });
    c_static_mod.addIncludePath(b.path("include"));
    c_static_mod.addCSourceFile(.{
        .file = b.path("tools/embed_c_smoke.c"),
        .flags = &.{ "-std=c11", "-Wall", "-Wextra", "-Werror" },
    });
    const c_static_smoke = b.addExecutable(.{
        .name = "embed_c_static_smoke",
        .root_module = c_static_mod,
    });
    c_static_smoke.root_module.linkLibrary(c_lib);
    const run_c_static = b.addRunArtifact(c_static_smoke);

    const c_shared_mod = b.createModule(.{
        .target = target,
        .optimize = optimize,
        .link_libc = true,
    });
    c_shared_mod.addIncludePath(b.path("include"));
    c_shared_mod.addCSourceFile(.{
        .file = b.path("tools/embed_c_smoke.c"),
        .flags = &.{ "-std=c11", "-Wall", "-Wextra", "-Werror", "-DTIGER_TLA_SHARED" },
    });
    const c_shared_smoke = b.addExecutable(.{
        .name = "embed_c_shared_smoke",
        .root_module = c_shared_mod,
    });
    c_shared_smoke.root_module.linkLibrary(c_shared);
    const run_c_shared = b.addRunArtifact(c_shared_smoke);

    const cpp_mod = b.createModule(.{
        .target = target,
        .optimize = optimize,
        .link_libc = true,
        .link_libcpp = true,
    });
    cpp_mod.addIncludePath(b.path("include"));
    cpp_mod.addCSourceFile(.{
        .file = b.path("tools/embed_cpp_smoke.cpp"),
        .flags = &.{ "-std=c++17", "-Wall", "-Wextra", "-Werror" },
    });
    const cpp_smoke = b.addExecutable(.{
        .name = "embed_cpp_smoke",
        .root_module = cpp_mod,
    });
    cpp_smoke.root_module.linkLibrary(c_lib);
    const run_cpp_smoke = b.addRunArtifact(cpp_smoke);

    const embed_step = b.step(
        "test-embed",
        "Run downstream Zig, C11 static/shared, C++17, and host-safety embedding tests",
    );
    embed_step.dependOn(&run_zig_smoke.step);
    embed_step.dependOn(&run_c_static.step);
    embed_step.dependOn(&run_c_shared.step);
    embed_step.dependOn(&run_cpp_smoke.step);

    if (target.result.os.tag != .windows) {
        const host_mod = b.createModule(.{
            .target = target,
            .optimize = optimize,
            .link_libc = true,
        });
        host_mod.addIncludePath(b.path("include"));
        host_mod.addCSourceFile(.{
            .file = b.path("tools/embed_host_safety.c"),
            .flags = &.{ "-std=c11", "-Wall", "-Wextra", "-Werror", "-DTIGER_TLA_SHARED" },
        });
        const host_smoke = b.addExecutable(.{
            .name = "embed_host_safety",
            .root_module = host_mod,
        });
        host_smoke.root_module.linkLibrary(c_shared);
        const run_host_smoke = b.addRunArtifact(host_smoke);
        embed_step.dependOn(&run_host_smoke.step);
    }

    const bench_exe = b.addExecutable(.{
        .name = "bench_embed_traces",
        .root_module = b.createModule(.{
            .root_source_file = b.path("tools/bench_embed_traces.zig"),
            .target = target,
            .optimize = optimize,
            .imports = &.{
                .{ .name = "tiger_tla", .module = pub_mod },
            },
        }),
    });
    const install_bench = b.addInstallArtifact(bench_exe, .{});
    const run_bench = b.addRunArtifact(bench_exe);
    run_bench.step.dependOn(&install_bench.step);
    run_bench.addPassthruArgs();
    const bench_step = b.step(
        "bench-embed",
        "Run the 10,000-trace embedding benchmark (-- --ttla /path/to/ttla)",
    );
    bench_step.dependOn(&run_bench.step);

    const dst_exe = b.addExecutable(.{
        .name = "dst_sim_demo",
        .root_module = b.createModule(.{
            .root_source_file = b.path("tools/dst_sim_demo.zig"),
            .target = target,
            .optimize = optimize,
            .imports = &.{
                .{ .name = "tiger_tla", .module = pub_mod },
            },
        }),
    });
    const run_dst_smoke = b.addRunArtifact(dst_exe);
    run_dst_smoke.addArgs(&.{ "--seeds", "25", "--steps", "8" });
    embed_step.dependOn(&run_dst_smoke.step);

    const install_dst = b.addInstallArtifact(dst_exe, .{});
    const run_dst = b.addRunArtifact(dst_exe);
    run_dst.step.dependOn(&install_dst.step);
    run_dst.addPassthruArgs();
    const dst_step = b.step(
        "dst-demo",
        "Run the live online TraceSession DST simulator demo (-- --seeds N --steps K)",
    );
    dst_step.dependOn(&run_dst.step);
}

fn add_wasm_targets(b: *std.Build, wasm_optimize: std.lang.Optimize) void {
    std.debug.assert(b.graph.host.result.os.tag != .freestanding);
    const wasm_target = b.resolveTargetQuery(.{
        .cpu_arch = .wasm32,
        .os_tag = .freestanding,
    });
    const wasm_engine_mod = make_engine_mod(b, wasm_target, wasm_optimize, false, false, false);
    const wasm_pub_mod = b.createModule(.{
        .root_source_file = b.path("src/root.zig"),
        .target = wasm_target,
        .optimize = wasm_optimize,
        .imports = &.{
            .{ .name = "tiger_tla_internal", .module = wasm_engine_mod },
        },
    });

    const wasm_exe = b.addExecutable(.{
        .name = "tiger-tla",
        .root_module = b.createModule(.{
            .root_source_file = b.path("src/wasm.zig"),
            .target = wasm_target,
            .optimize = wasm_optimize,
            .strip = wasm_optimize != .debug,
            .imports = &.{
                .{ .name = "tiger_tla", .module = wasm_pub_mod },
                .{ .name = "tiger_tla_internal", .module = wasm_engine_mod },
            },
        }),
    });
    wasm_exe.entry = .disabled;
    wasm_exe.rdynamic = true;
    const install_wasm = b.addInstallArtifact(wasm_exe, .{});
    const wasm_step = b.step("wasm", "Build wasm32-freestanding playground tiger-tla.wasm");
    wasm_step.dependOn(&install_wasm.step);

    const wasm_core_exe = b.addExecutable(.{
        .name = "tiger-tla-core",
        .root_module = b.createModule(.{
            .root_source_file = b.path("src/wasm_core.zig"),
            .target = wasm_target,
            .optimize = wasm_optimize,
            .strip = wasm_optimize != .debug,
            .imports = &.{
                .{ .name = "tiger_tla", .module = wasm_pub_mod },
            },
        }),
    });
    wasm_core_exe.entry = .disabled;
    wasm_core_exe.rdynamic = true;
    const install_wasm_core = b.addInstallArtifact(wasm_core_exe, .{});
    const install_js_mjs = b.addInstallFileWithDir(
        b.path("sdk/js/tiger-tla-core.mjs"),
        .bin,
        "tiger-tla-core.mjs",
    );
    const install_js_dts = b.addInstallFileWithDir(
        b.path("sdk/js/tiger-tla-core.d.ts"),
        .bin,
        "tiger-tla-core.d.ts",
    );
    const wasm_core_step = b.step(
        "wasm-core",
        "Build minimal zero-import checker tiger-tla-core.wasm + JS/TS wrapper",
    );
    wasm_core_step.dependOn(&install_wasm_core.step);
    wasm_core_step.dependOn(&install_js_mjs.step);
    wasm_core_step.dependOn(&install_js_dts.step);
}

fn add_style_check(b: *std.Build) void {
    std.debug.assert(b.graph.host.result.os.tag != .freestanding);
    const style_exe = b.addExecutable(.{
        .name = "style_check",
        .root_module = b.createModule(.{
            .root_source_file = b.path("tools/style_check.zig"),
            .target = b.graph.host,
            .optimize = .debug,
        }),
    });
    const run_style = b.addRunArtifact(style_exe);
    const fmt_check = b.addSystemCommand(&.{ "zig", "fmt", "--check", "src", "tools", "build.zig" });
    const style_step = b.step(
        "style-check",
        "Enforce TigerStyle formatting, line, fn, and assert rules",
    );
    style_step.dependOn(&fmt_check.step);
    style_step.dependOn(&run_style.step);
}

fn attach_metal_bridge(
    b: *std.Build,
    mod: *std.Build.Module,
    target: std.Build.ResolvedTarget,
) void {
    std.debug.assert(mod.resolved_target == null or mod.resolved_target.?.result.os.tag == .macos);
    std.debug.assert(b.graph.host.result.os.tag != .freestanding);
    mod.link_libc = true;
    if (!target.query.isNative() and b.graph.host.result.os.tag == .macos) {
        const sdk = std.mem.trim(u8, b.run(&.{ "xcrun", "--show-sdk-path" }), " \r\n\t");
        if (sdk.len > 0) {
            mod.addSystemFrameworkPath(.{
                .cwd_relative = b.pathJoin(&.{ sdk, "System/Library/Frameworks" }),
            });
            mod.addSystemIncludePath(.{ .cwd_relative = b.pathJoin(&.{ sdk, "usr/include" }) });
            mod.addLibraryPath(.{ .cwd_relative = b.pathJoin(&.{ sdk, "usr/lib" }) });
        }
    }
    mod.addIncludePath(b.path("include"));
    mod.addCSourceFile(.{
        .file = b.path("src/metal_host.m"),
        .flags = &.{ "-fobjc-arc", "-Wall", "-Wextra" },
    });
    mod.linkFramework("Metal", .{});
    mod.linkFramework("Foundation", .{});
}

fn attach_cli_skill_imports(b: *std.Build, mod: *std.Build.Module) void {
    std.debug.assert(pkg_version.len > 0);
    std.debug.assert(b.graph.host.result.os.tag != .freestanding);
    const opts = b.addOptions();
    opts.addOption([]const u8, "version", pkg_version);
    mod.addOptions("build_options", opts);
    mod.addAnonymousImport("skill_root", .{
        .root_source_file = b.path("skills/tiger-tla/SKILL.md"),
    });
    const guides = [_]struct { name: []const u8, path: []const u8 }{
        .{ .name = "skill_guide_model", .path = "skills/tiger-tla/references/model.md" },
        .{ .name = "skill_guide_evidence", .path = "skills/tiger-tla/references/evidence.md" },
        .{ .name = "skill_guide_diagnose", .path = "skills/tiger-tla/references/diagnose.md" },
        .{ .name = "skill_guide_rewrite", .path = "skills/tiger-tla/references/rewrite.md" },
        .{ .name = "skill_guide_reduce", .path = "skills/tiger-tla/references/reduce.md" },
        .{ .name = "skill_guide_prove", .path = "skills/tiger-tla/references/prove.md" },
        .{ .name = "skill_guide_progress", .path = "skills/tiger-tla/references/progress.md" },
        .{ .name = "skill_guide_trace", .path = "skills/tiger-tla/references/trace.md" },
    };
    for (guides) |g| {
        mod.addAnonymousImport(g.name, .{ .root_source_file = b.path(g.path) });
    }
}
