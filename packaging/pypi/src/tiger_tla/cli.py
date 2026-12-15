"""Fail-closed SHA-256 verified launcher for the official `ttla` binary."""

from __future__ import annotations

import hashlib
import json
import os
import platform
import shutil
import stat
import subprocess
import sys
import tarfile
import tempfile
import urllib.error
import urllib.request
import zipfile
from importlib import resources
from pathlib import Path


def _load_manifest() -> dict:
    raw = resources.files("tiger_tla").joinpath("checksums.json").read_text(encoding="utf-8")
    return json.loads(raw)


def _resolve_asset(repo: str) -> tuple[str, str, bool]:
    sys_name = platform.system().lower()
    mach = platform.machine().lower()
    is_arm64 = mach in ("arm64", "aarch64")
    is_x64 = mach in ("x86_64", "amd64", "x64")

    if sys_name == "darwin" and is_arm64:
        return ("tiger-tla-aarch64-macos.tar.gz", "ttla", False)
    if sys_name == "darwin" and is_x64:
        return ("tiger-tla-x86_64-macos.tar.gz", "ttla", False)
    if sys_name == "linux" and is_x64:
        return ("tiger-tla-x86_64-linux-musl.tar.gz", "ttla", False)
    if sys_name == "linux" and is_arm64:
        return ("tiger-tla-aarch64-linux-musl.tar.gz", "ttla", False)
    if sys_name == "windows" and is_x64:
        return ("tiger-tla-x86_64-windows.zip", "ttla.exe", True)

    print(
        f"tiger-tla: unsupported platform {sys_name}/{mach}. "
        f"Build from source: https://github.com/{repo}",
        file=sys.stderr,
    )
    raise SystemExit(2)


def _cache_dir(tag: str) -> Path:
    override = os.environ.get("TTLA_CACHE_DIR") or os.environ.get("XDG_CACHE_HOME")
    if override:
        base = Path(override)
    elif platform.system().lower() == "windows":
        base = Path(os.environ.get("LOCALAPPDATA") or (Path.home() / "AppData" / "Local"))
    else:
        base = Path.home() / ".cache"
    return base / "ttla" / "pypi" / tag


def _ensure_binary() -> Path:
    manifest = _load_manifest()
    tag = manifest["tag"]
    repo = manifest["repo"]
    asset, binary_name, is_zip = _resolve_asset(repo)

    cache_dir = _cache_dir(tag)
    bin_path = cache_dir / binary_name
    if bin_path.is_file():
        return bin_path

    expected = manifest.get("sha256", {}).get(asset, "")
    if len(expected) != 64 or any(c not in "0123456789abcdef" for c in expected):
        print(f"tiger-tla: missing pinned SHA-256 for {asset} ({tag}).", file=sys.stderr)
        raise SystemExit(2)

    url = f"https://github.com/{repo}/releases/download/{tag}/{asset}"
    try:
        req = urllib.request.Request(url, headers={"User-Agent": f"tiger-tla-pypi/{tag}"})
        with urllib.request.urlopen(req, timeout=120) as resp:
            data = resp.read()
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        print(f"tiger-tla: failed to download {url}: {exc}", file=sys.stderr)
        raise SystemExit(2) from exc

    actual = hashlib.sha256(data).hexdigest()
    if actual != expected:
        print(
            f"tiger-tla: SHA-256 mismatch for {asset} (expected {expected}, got {actual}).",
            file=sys.stderr,
        )
        raise SystemExit(2)

    cache_dir.mkdir(parents=True, exist_ok=True)
    stem = asset.removesuffix(".tar.gz").removesuffix(".zip")
    member_rel = f"{stem}/{binary_name}"
    tmp_dir = Path(tempfile.mkdtemp(prefix=".extract-", dir=cache_dir))
    try:
        archive_path = tmp_dir / asset
        archive_path.write_bytes(data)
        extracted = tmp_dir / binary_name
        if is_zip:
            with zipfile.ZipFile(archive_path) as zf:
                if member_rel not in zf.namelist():
                    print(f"tiger-tla: archive did not contain {member_rel}.", file=sys.stderr)
                    raise SystemExit(2)
                extracted.write_bytes(zf.read(member_rel))
        else:
            with tarfile.open(archive_path, mode="r:gz") as tf:
                try:
                    info = tf.getmember(member_rel)
                except KeyError as exc:
                    print(f"tiger-tla: archive did not contain {member_rel}.", file=sys.stderr)
                    raise SystemExit(2) from exc
                src = tf.extractfile(info)
                if src is None:
                    print(f"tiger-tla: archive member {member_rel} is not a file.", file=sys.stderr)
                    raise SystemExit(2)
                with src:
                    extracted.write_bytes(src.read())

        staging = cache_dir / f".{binary_name}.{os.getpid()}"
        shutil.copyfile(extracted, staging)
        if not is_zip:
            staging.chmod(staging.stat().st_mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)
        os.replace(staging, bin_path)
        return bin_path
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


def main() -> int:
    bin_path = _ensure_binary()
    if platform.system().lower() != "windows":
        os.execv(str(bin_path), [str(bin_path), *sys.argv[1:]])
    proc = subprocess.run([str(bin_path), *sys.argv[1:]], check=False)
    raise SystemExit(proc.returncode)


if __name__ == "__main__":
    raise SystemExit(main())
