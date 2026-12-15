#!/usr/bin/env node
/**
 * Zero-dependency, zero-postinstall launcher for the official `ttla` release binary.
 * Downloads the platform archive once on first run, verifies its pinned SHA-256 digest
 * from `checksums.json`, caches the binary under `$XDG_CACHE_HOME/ttla` (or `~/.cache/ttla`),
 * and forwards stdin/stdout/stderr and exit codes directly.
 */

import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const manifest = JSON.parse(fs.readFileSync(path.join(here, "..", "checksums.json"), "utf8"));

function resolveAsset() {
  const plat = process.platform;
  const arch = process.arch;
  if (plat === "darwin" && arch === "arm64") return { asset: "tiger-tla-aarch64-macos.tar.gz", bin: "ttla", zip: false };
  if (plat === "darwin" && arch === "x64") return { asset: "tiger-tla-x86_64-macos.tar.gz", bin: "ttla", zip: false };
  if (plat === "linux" && arch === "x64") return { asset: "tiger-tla-x86_64-linux-musl.tar.gz", bin: "ttla", zip: false };
  if (plat === "linux" && arch === "arm64") return { asset: "tiger-tla-aarch64-linux-musl.tar.gz", bin: "ttla", zip: false };
  if (plat === "win32" && arch === "x64") return { asset: "tiger-tla-x86_64-windows.zip", bin: "ttla.exe", zip: true };
  console.error(`tiger-tla: unsupported platform ${plat}/${arch}. Build from source: https://github.com/${manifest.repo}`);
  process.exit(2);
}

function cacheDir(tag) {
  const base = process.env.TTLA_CACHE_DIR
    || process.env.XDG_CACHE_HOME
    || (process.platform === "win32"
      ? (process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"))
      : path.join(os.homedir(), ".cache"));
  return path.join(base, "ttla", "npm", tag);
}

async function ensureBinary() {
  const { asset, bin, zip } = resolveAsset();
  const dir = cacheDir(manifest.tag);
  const binPath = path.join(dir, bin);
  if (fs.existsSync(binPath)) return binPath;

  const expected = manifest.sha256[asset];
  if (!expected || !/^[0-9a-f]{64}$/.test(expected)) {
    console.error(`tiger-tla: missing pinned SHA-256 for ${asset} (${manifest.tag}).`);
    process.exit(2);
  }

  const url = `https://github.com/${manifest.repo}/releases/download/${manifest.tag}/${asset}`;
  const resp = await fetch(url, { redirect: "follow" });
  if (!resp.ok) {
    console.error(`tiger-tla: failed to download ${url} (HTTP ${resp.status}).`);
    process.exit(2);
  }
  const bytes = Buffer.from(await resp.arrayBuffer());
  const actual = crypto.createHash("sha256").update(bytes).digest("hex");
  if (actual !== expected) {
    console.error(`tiger-tla: SHA-256 mismatch for ${asset} (expected ${expected}, got ${actual}).`);
    process.exit(2);
  }

  fs.mkdirSync(dir, { recursive: true });
  const tmpDir = fs.mkdtempSync(path.join(dir, ".extract-"));
  const archivePath = path.join(tmpDir, asset);
  try {
    fs.writeFileSync(archivePath, bytes);
    const stem = asset.replace(/\.(tar\.gz|zip)$/, "");
    let res;
    if (zip) {
      res = spawnSync("powershell", [
        "-NoProfile",
        "-Command",
        `Expand-Archive -Force -LiteralPath '${archivePath.replace(/'/g, "''")}' -DestinationPath '${tmpDir.replace(/'/g, "''")}'`,
      ], { stdio: "inherit" });
    } else {
      res = spawnSync("tar", ["-xzf", archivePath, "-C", tmpDir], { stdio: "inherit" });
    }
    if (res.status !== 0) {
      console.error(`tiger-tla: failed to extract ${asset}.`);
      process.exit(2);
    }
    const extracted = path.join(tmpDir, stem, bin);
    if (!fs.existsSync(extracted)) {
      console.error(`tiger-tla: archive did not contain ${stem}/${bin}.`);
      process.exit(2);
    }
    const staging = path.join(dir, `.${bin}.${process.pid}`);
    fs.copyFileSync(extracted, staging);
    if (!zip) fs.chmodSync(staging, 0o755);
    fs.renameSync(staging, binPath);
    return binPath;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

const binPath = await ensureBinary();
const child = spawnSync(binPath, process.argv.slice(2), { stdio: "inherit" });
if (child.error) {
  console.error(`tiger-tla: failed to run ${binPath}: ${child.error.message}`);
  process.exit(2);
}
if (child.signal) {
  process.kill(process.pid, child.signal);
}
process.exit(child.status ?? 1);
