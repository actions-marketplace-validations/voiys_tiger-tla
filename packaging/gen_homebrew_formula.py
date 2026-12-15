#!/usr/bin/env python3
"""Update Formula/tiger-tla.rb, flake.nix, and npm manifests from a release SHA256SUMS.txt."""

import base64
import json
import re
import sys
import urllib.request
from pathlib import Path


def hex_to_sri(hex_digest: str) -> str:
    raw = bytes.fromhex(hex_digest)
    return "sha256-" + base64.b64encode(raw).decode("ascii")


def main() -> int:
    if len(sys.argv) < 2:
        print("usage: gen_homebrew_formula.py <version-tag, e.g. v0.5.0> [SHA256SUMS.txt]", file=sys.stderr)
        return 2

    tag = sys.argv[1]
    ver = tag.lstrip("v")
    if len(sys.argv) >= 3:
        text = Path(sys.argv[2]).read_text(encoding="utf-8")
    else:
        url = f"https://github.com/voiys/tiger-tla/releases/download/{tag}/SHA256SUMS.txt"
        with urllib.request.urlopen(url) as resp:
            text = resp.read().decode("utf-8")

    sums: dict[str, str] = {}
    for line in text.splitlines():
        parts = line.strip().split()
        if len(parts) == 2:
            sums[parts[1]] = parts[0]

    required = [
        "tiger-tla-aarch64-macos.tar.gz",
        "tiger-tla-x86_64-macos.tar.gz",
        "tiger-tla-aarch64-linux-musl.tar.gz",
        "tiger-tla-x86_64-linux-musl.tar.gz",
        "tiger-tla-x86_64-windows.zip",
    ]
    for name in required:
        if name not in sums:
            print(f"error: missing {name} in SHA256SUMS.txt", file=sys.stderr)
            return 1

    root = Path(__file__).resolve().parent.parent
    formula = f'''class TigerTla < Formula
  desc "TLA+ and PlusCal model checker, compatible with TLC"
  homepage "https://github.com/voiys/tiger-tla"
  version "{ver}"
  license "MIT"

  on_macos do
    if Hardware::CPU.arm?
      url "https://github.com/voiys/tiger-tla/releases/download/{tag}/tiger-tla-aarch64-macos.tar.gz"
      sha256 "{sums["tiger-tla-aarch64-macos.tar.gz"]}"
    else
      url "https://github.com/voiys/tiger-tla/releases/download/{tag}/tiger-tla-x86_64-macos.tar.gz"
      sha256 "{sums["tiger-tla-x86_64-macos.tar.gz"]}"
    end
  end

  on_linux do
    if Hardware::CPU.arm?
      url "https://github.com/voiys/tiger-tla/releases/download/{tag}/tiger-tla-aarch64-linux-musl.tar.gz"
      sha256 "{sums["tiger-tla-aarch64-linux-musl.tar.gz"]}"
    else
      url "https://github.com/voiys/tiger-tla/releases/download/{tag}/tiger-tla-x86_64-linux-musl.tar.gz"
      sha256 "{sums["tiger-tla-x86_64-linux-musl.tar.gz"]}"
    end
  end

  def install
    if File.exist?("ttla")
      bin.install "ttla"
    else
      bin.install "tiger-tla" => "ttla"
    end
    bin.install_symlink "ttla" => "tiger-tla"
    lib.install "lib/libtiger_tla.a" if File.exist?("lib/libtiger_tla.a")
    lib.install Dir["lib/libtiger_tla*.dylib", "lib/libtiger_tla*.so*"]
    (lib/"pkgconfig").install "lib/pkgconfig/tiger_tla.pc" if File.exist?("lib/pkgconfig/tiger_tla.pc")
    include.install "include/tiger_tla.h" if File.exist?("include/tiger_tla.h")
    include.install "include/tiger_tla.hpp" if File.exist?("include/tiger_tla.hpp")
  end

  test do
    assert_match "tiger-tla", shell_output("#{{bin}}/ttla --version")
    assert_match "tiger-tla", shell_output("#{{bin}}/tiger-tla --version")
    (testpath/"Smoke.tla").write <<~TLA
      ---- MODULE Smoke ----
      EXTENDS Naturals
      VARIABLE x
      Init == x = 0
      Next == x < 3 /\\\\ x' = x + 1
      Inv == x <= 3
      ====
    TLA
    (testpath/"Smoke.cfg").write <<~CFG
      INIT Init
      NEXT Next
      INVARIANT Inv
      CHECK_DEADLOCK FALSE
    CFG
    assert_match "4 distinct states", shell_output("#{{bin}}/ttla -workers 1 #{{testpath}}/Smoke.tla")
  end
end
'''
    formula_path = root / "Formula" / "tiger-tla.rb"
    formula_path.parent.mkdir(parents=True, exist_ok=True)
    formula_path.write_text(formula, encoding="utf-8")

    flake_path = root / "flake.nix"
    if flake_path.exists():
        flake = flake_path.read_text(encoding="utf-8")
        flake = re.sub(r'version = "[^"]+";', f'version = "{ver}";', flake, count=1)
        mapping = [
            ("tiger-tla-aarch64-macos", sums["tiger-tla-aarch64-macos.tar.gz"]),
            ("tiger-tla-x86_64-macos", sums["tiger-tla-x86_64-macos.tar.gz"]),
            ("tiger-tla-x86_64-linux-musl", sums["tiger-tla-x86_64-linux-musl.tar.gz"]),
            ("tiger-tla-aarch64-linux-musl", sums["tiger-tla-aarch64-linux-musl.tar.gz"]),
        ]
        for asset, hex_sum in mapping:
            sri = hex_to_sri(hex_sum)
            flake = re.sub(
                rf'(asset = "{re.escape(asset)}";\s*sha256 = )"[^"]+";',
                rf'\1"{sri}";',
                flake,
            )
        flake_path.write_text(flake, encoding="utf-8")

    checksum_payload = (
        json.dumps(
            {
                "tag": tag,
                "repo": "voiys/tiger-tla",
                "sha256": {name: sums[name] for name in required},
            },
            indent=2,
        )
        + "\n"
    )
    for checksum_path in (
        root / "packaging" / "npm" / "checksums.json",
        root / "packaging" / "npm-ttla" / "checksums.json",
        root / "packaging" / "pypi" / "src" / "tiger_tla" / "checksums.json",
    ):
        if checksum_path.parent.exists():
            checksum_path.write_text(checksum_payload, encoding="utf-8")

    for pkg_json in (
        root / "packaging" / "npm" / "package.json",
        root / "packaging" / "npm-ttla" / "package.json",
        root / "sdk" / "js" / "package.json",
    ):
        if pkg_json.exists():
            pkg = json.loads(pkg_json.read_text(encoding="utf-8"))
            pkg["version"] = ver
            pkg_json.write_text(json.dumps(pkg, indent=2) + "\n", encoding="utf-8")

    server_json = root / "server.json"
    if server_json.exists():
        srv = json.loads(server_json.read_text(encoding="utf-8"))
        srv["version"] = ver
        for entry in srv.get("packages", []):
            entry["version"] = ver
        server_json.write_text(json.dumps(srv, indent=2) + "\n", encoding="utf-8")

    pyproject = root / "packaging" / "pypi" / "pyproject.toml"
    if pyproject.exists():
        py_text = pyproject.read_text(encoding="utf-8")
        py_text = re.sub(r'^version\s*=\s*"[^"]+"', f'version = "{ver}"', py_text, count=1, flags=re.MULTILINE)
        pyproject.write_text(py_text, encoding="utf-8")

    pypi_init = root / "packaging" / "pypi" / "src" / "tiger_tla" / "__init__.py"
    if pypi_init.exists():
        init_text = pypi_init.read_text(encoding="utf-8")
        init_text = re.sub(
            r'^__version__\s*=\s*"[^"]+"', f'__version__ = "{ver}"', init_text, count=1, flags=re.MULTILINE
        )
        pypi_init.write_text(init_text, encoding="utf-8")

    skill_md = root / "skills" / "tiger-tla" / "SKILL.md"
    if skill_md.exists():
        skill_text = skill_md.read_text(encoding="utf-8")
        skill_text = re.sub(r"^version:\s*[^\s]+", f"version: {ver}", skill_text, count=1, flags=re.MULTILINE)
        skill_md.write_text(skill_text, encoding="utf-8")

    contracts_ts = root / "site" / "src" / "contracts.ts"
    if contracts_ts.exists():
        cts = contracts_ts.read_text(encoding="utf-8")
        cts = re.sub(
            r'export const SITE_VERSION\s*=\s*"[^"]+"',
            f'export const SITE_VERSION = "{ver}"',
            cts,
            count=1,
        )
        contracts_ts.write_text(cts, encoding="utf-8")

    print(f"Updated Formula/tiger-tla.rb, flake.nix, npm/pypi/MCP manifests, and skills for {tag}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
