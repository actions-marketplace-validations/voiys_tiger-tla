#!/usr/bin/env python3
"""Verify that every versioned manifest and action in the repo stays in sync with src/main.zig.

Single source of truth: `pub const version = "X.Y.Z";` in src/main.zig.
Run in CI and before cutting any release so version/MCP/Action drift fails loudly.
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def read_canonical_version() -> str:
    main_zig = (ROOT / "src" / "main.zig").read_text(encoding="utf-8")
    m = re.search(r'pub const version(?:\s*:\s*[^=]+)?\s*=\s*"([^"]+)";', main_zig)
    if not m:
        raise RuntimeError("Could not find `pub const version = \"...\";` in src/main.zig")
    return m.group(1)


def check_regex(rel: str, pattern: str, expected: str, errors: list[str]) -> None:
    path = ROOT / rel
    if not path.exists():
        errors.append(f"{rel}: missing file")
        return
    text = path.read_text(encoding="utf-8")
    m = re.search(pattern, text, re.MULTILINE)
    if not m:
        errors.append(f"{rel}: pattern {pattern!r} not found")
        return
    got = m.group(1)
    if got != expected:
        errors.append(f"{rel}: expected {expected!r}, got {got!r}")


def main() -> int:
    ver = read_canonical_version()
    tag = f"v{ver}"
    errors: list[str] = []

    check_regex("build.zig.zon", r'\.version\s*=\s*"([^"]+)"', ver, errors)
    check_regex("build.zig", r'const pkg_version\s*=\s*"([^"]+)"', ver, errors)
    check_regex("src/pipeline.zig", r'const cache_build_version\s*=\s*"([^"]+)";', ver, errors)
    check_regex("src/skill.zig", r'pub const skill_version\s*=\s*"([^"]+)";', ver, errors)
    check_regex("src/skill.zig", r'\\\\version:\s*([0-9]+\.[0-9]+\.[0-9]+[^\s]*)', ver, errors)
    check_regex("skills/tiger-tla/SKILL.md", r'^version:\s*([^\s]+)\s*$', ver, errors)
    check_regex("site/src/facts/identity.ts", r'export const VERSION\s*=\s*"([^"]+)"', ver, errors)
    check_regex("packaging/pypi/pyproject.toml", r'^version\s*=\s*"([^"]+)"', ver, errors)
    check_regex("packaging/pypi/src/tiger_tla/__init__.py", r'^__version__\s*=\s*"([^"]+)"', ver, errors)

    # action.yml must auto-resolve from github.action_ref, never hardcode a stale v0.x default.
    action_yml = (ROOT / "action.yml").read_text(encoding="utf-8")
    if re.search(r"default:\s*['\"]?v[0-9]+\.[0-9]+", action_yml):
        errors.append("action.yml: hardcoded vX.Y default found; must auto-resolve from github.action_ref")
    if "github.action_ref" not in action_yml:
        errors.append("action.yml: must reference github.action_ref for automatic tag matching")

    # npm manifests + MCP server.json consistency.
    server_json_path = ROOT / "server.json"
    server = json.loads(server_json_path.read_text(encoding="utf-8"))
    if server.get("version") != ver:
        errors.append(f"server.json: expected version {ver!r}, got {server.get('version')!r}")
    mcp_name = server.get("name")
    if not mcp_name:
        errors.append("server.json: missing top-level 'name'")

    pkg_by_id: dict[str, dict] = {}
    for rel in (
        "packaging/npm/package.json",
        "packaging/npm-ttla/package.json",
        "sdk/js/package.json",
    ):
        p = ROOT / rel
        if not p.exists():
            errors.append(f"{rel}: missing file")
            continue
        data = json.loads(p.read_text(encoding="utf-8"))
        if data.get("version") != ver:
            errors.append(f"{rel}: expected version {ver!r}, got {data.get('version')!r}")
        if rel.startswith("packaging/npm"):
            if data.get("mcpName") != mcp_name:
                errors.append(
                    f"{rel}: expected mcpName {mcp_name!r}, got {data.get('mcpName')!r}"
                )
            for bname, bpath in (data.get("bin") or {}).items():
                if bpath.startswith("./"):
                    errors.append(f"{rel}: bin[{bname!r}] has leading './' ({bpath!r})")
        pkg_by_id[data["name"]] = data

    for entry in server.get("packages", []):
        if entry.get("version") != ver:
            errors.append(
                f"server.json: package {entry.get('identifier')!r} version "
                f"{entry.get('version')!r} != {ver!r}"
            )
        if entry.get("registryType") == "npm":
            ident = entry.get("identifier")
            if ident not in pkg_by_id:
                errors.append(f"server.json: npm identifier {ident!r} not found in repo manifests")

    # Checksums files must stay consistent with each other when present.
    checksum_paths = [
        "packaging/npm/checksums.json",
        "packaging/npm-ttla/checksums.json",
        "packaging/pypi/src/tiger_tla/checksums.json",
    ]
    baseline_checksums = None
    for rel in checksum_paths:
        p = ROOT / rel
        if not p.exists():
            errors.append(f"{rel}: missing file")
            continue
        data = json.loads(p.read_text(encoding="utf-8"))
        if baseline_checksums is None:
            baseline_checksums = (rel, data)
        elif data != baseline_checksums[1]:
            errors.append(f"{rel}: checksums.json differs from {baseline_checksums[0]}")

    # Ensure packaging/npm and packaging/npm-ttla share identical launcher code.
    bin_a = (ROOT / "packaging" / "npm" / "bin" / "ttla.mjs").read_text(encoding="utf-8")
    bin_b_path = ROOT / "packaging" / "npm-ttla" / "bin" / "ttla.mjs"
    if not bin_b_path.exists():
        errors.append("packaging/npm-ttla/bin/ttla.mjs: missing file")
    elif bin_b_path.read_text(encoding="utf-8") != bin_a:
        errors.append("packaging/npm-ttla/bin/ttla.mjs: drifted from packaging/npm/bin/ttla.mjs")

    if errors:
        print(f"version-sync FAILED (canonical src/main.zig = {ver}, tag = {tag}):", file=sys.stderr)
        for err in errors:
            print(f"  - {err}", file=sys.stderr)
        return 1

    print(f"version-sync OK: all manifests, skills, MCP server.json, and action.yml match {ver}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
